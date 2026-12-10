import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { REPO_ROOT, type Env } from './env.ts';
import type { Hyprland, Layer } from './hyprland.ts';

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface ShellProcessOptions {
  env: Env;
  args?: string[];
  /** Flags for bun itself, e.g. `--hot`. */
  bunArgs?: string[];
  cwd?: string;
  /** `inherit` also shows output on this terminal. Default `capture`. */
  output?: 'capture' | 'inherit';
}

const live = new Set<ShellProcess>();
let hooked = false;

/** Takes every running shell down with this process. */
function hookExit(): void {
  if (hooked) return;
  hooked = true;
  process.on('exit', () => {
    for (const shell of live) shell.signal('SIGKILL');
  });
}

/** The exit code owed to a signal being handled, which outranks a command's own result. */
let signalCode: number | undefined;
export const exitCodeFor = (code: number): number => signalCode ?? code;

/** Makes Ctrl-C, `kill` and closing the terminal stop the shells this process started, then exit. */
export function exitOnSignals(): void {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) {
    process.on(signal, () => {
      signalCode ??= code;
      void Promise.all([...live].map((shell) => shell.kill())).then(() => process.exit(signalCode));
    });
  }
}

const LOG_LIMIT = 64 * 1024;

/** A shell entry running under bun, in its own process group so helpers it spawned die with it. */
export class ShellProcess {
  readonly pid: number;
  readonly exited: Promise<number | null>;
  private readonly child: ChildProcess;
  private log = '';
  private done = false;

  constructor(readonly entry: string, { env, args = [], bunArgs = [], cwd = REPO_ROOT, output = 'capture' }: ShellProcessOptions) {
    hookExit();
    this.child = spawn(process.execPath, [...bunArgs, 'run', entry, ...args], { env, cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.pid = this.child.pid ?? -1;
    live.add(this);
    for (const [stream, sink] of [[this.child.stdout, process.stdout], [this.child.stderr, process.stderr]] as const) {
      stream?.on('data', (chunk: Buffer) => {
        this.log = (this.log + chunk.toString()).slice(-LOG_LIMIT);
        if (output === 'inherit') sink.write(chunk);
      });
    }
    this.exited = new Promise((resolve) => {
      const finish = (code: number | null) => {
        this.done = true;
        resolve(code);
      };
      this.child.once('exit', finish);
      this.child.once('error', (error) => {
        this.log += `\n${error.message}`;
        finish(null);
      });
    });
  }

  get running(): boolean {
    return !this.done;
  }

  get output(): string {
    return this.log;
  }

  /** The last lines of output, for error messages. */
  tail(lines = 15): string {
    return this.log.trim().split('\n').slice(-lines).join('\n');
  }

  /** Signals the whole process group. */
  signal(signal: NodeJS.Signals): void {
    if (this.pid <= 0) return;
    try {
      process.kill(-this.pid, signal);
    } catch {
      // the group is already gone
    }
  }

  /** SIGTERM, then SIGKILL for whatever is left. Safe to call repeatedly. */
  async kill(graceMs = 2000): Promise<void> {
    if (!live.has(this)) return;
    if (this.running) {
      this.signal('SIGTERM');
      await Promise.race([this.exited, sleep(graceMs)]);
    }
    this.signal('SIGKILL'); // stragglers in the group outlive the leader
    if (this.running) await Promise.race([this.exited, sleep(1000)]);
    live.delete(this);
  }

  /** Whether `pid` is this shell or something it spawned. */
  owns(pid: number): boolean {
    if (pid === this.pid) return true;
    try {
      // Fields after the parenthesised command name: state, ppid, pgrp.
      const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop()!.split(' ');
      return Number(fields[2]) === this.pid;
    } catch {
      return false;
    }
  }
}

export class ShellExitedError extends Error {}

/** @throws ShellExitedError if the shell dies first, Error on timeout. */
export async function waitForLayers(
  hyprland: Hyprland,
  shell: ShellProcess,
  ready: (own: Layer[]) => boolean = (own) => own.length > 0,
  timeoutMs = 15_000,
): Promise<Layer[]> {
  const deadline = Date.now() + timeoutMs;
  let own: Layer[] = [];
  do {
    if (!shell.running) {
      throw new ShellExitedError(`${shell.entry} exited (code ${await shell.exited}) before its surfaces appeared\n${shell.tail()}`);
    }
    own = (await hyprland.layers()).filter((layer) => shell.owns(layer.pid));
    if (ready(own)) return own;
    await sleep(100);
  } while (Date.now() < deadline);
  const seen = own.map((l) => `${l.namespace} ${l.level} ${l.width}x${l.height}+${l.x}+${l.y}`).join(', ') || 'none';
  throw new Error(`timed out after ${timeoutMs}ms waiting for surfaces of ${shell.entry} (have: ${seen})\n${shell.tail()}`);
}

/** Saves a PNG of the headless output through scripts/capture.sh. */
export async function captureScreenshot(env: Env, path: string): Promise<void> {
  await runCapture(env, ['screenshot', path]);
}

export async function captureVideo(env: Env, path: string, seconds: number): Promise<void> {
  await runCapture(env, ['video', path, String(seconds)]);
}

async function runCapture(env: Env, args: string[]): Promise<void> {
  const proc = Bun.spawn(['bash', `${REPO_ROOT}/scripts/capture.sh`, ...args], { env, stdout: 'ignore', stderr: 'pipe' });
  const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`capture.sh ${args.join(' ')} failed (${code}): ${err.trim()}`);
}

/** Directories whose changes should reload `entry`. */
export function watchRoots(entry: string): string[] {
  return [...new Set([dirname(entry), ...new Bun.Glob('{packages,apps}/*/src').scanSync({ cwd: REPO_ROOT, onlyFiles: false, absolute: true })])];
}
