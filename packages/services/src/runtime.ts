import type { ServiceMode } from './types.ts';

// The only gateway to the OS. Nothing here is imported statically from Bun or
// Node, so the whole package can be bundled for the browser unchanged.

type Bun_ = typeof import('bun');

const globals = globalThis as unknown as {
  Bun?: Bun_;
  process?: {
    platform?: string;
    env?: Record<string, string | undefined>;
    getuid?(): number;
    on?(event: string, listener: () => void): unknown;
    getBuiltinModule?(id: string): unknown;
  };
};

export const bun: Bun_ | undefined = globals.Bun;

const fs = () => globals.process?.getBuiltinModule?.('node:fs') as typeof import('node:fs') | undefined;

/** OS access used by the services. Injectable so tests can fake a desktop. */
export interface SystemIO {
  env(name: string): string | undefined;
  uid(): number;
  which(command: string): boolean;
  /** Resolve with stdout, or null on any failure. Never rejects. */
  exec(command: readonly string[]): Promise<string | null>;
  /** Stream stdout lines. `onExit` fires once unless stopped first. Returns stop. */
  lines(command: readonly string[], onLine: (line: string) => void, onExit: () => void): () => void;
  /** Start a process that outlives the shell. */
  detach(command: readonly string[]): void;
  /** Trimmed file content, or null. */
  read(path: string): string | null;
  /** Directory entries, or null when unreadable. */
  list(path: string): string[] | null;
  /** Watch a directory. Returns stop. */
  watch(path: string, onChange: () => void): () => void;
}

const EXEC_TIMEOUT_MS = 3000;
const childEnv = () => ({ ...globals.process?.env, LC_ALL: 'C.UTF-8' });

const liveChildren = new Set<{ kill(): void }>();
let exitHookInstalled = false;

function trackChild(child: { kill(): void }): void {
  liveChildren.add(child);
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  globals.process?.on?.('exit', () => {
    for (const live of liveChildren) live.kill();
  });
}

export const nativeIO: SystemIO = {
  env: (name) => globals.process?.env?.[name] || undefined,
  uid: () => globals.process?.getuid?.() ?? 0,
  which: (command) => Boolean(bun?.which(command)),

  async exec(command) {
    if (!bun) return null;
    try {
      const child = bun.spawn([...command], {
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'ignore',
        env: childEnv(),
        timeout: EXEC_TIMEOUT_MS,
      });
      const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
      return code === 0 ? stdout : null;
    } catch {
      return null;
    }
  },

  lines(command, onLine, onExit) {
    let stopped = false;
    const exit = () => {
      if (stopped) return;
      stopped = true;
      onExit();
    };
    if (!bun) {
      queueMicrotask(exit);
      return () => void (stopped = true);
    }
    try {
      const child = bun.spawn([...command], { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore', env: childEnv() });
      trackChild(child);
      void (async () => {
        const feed = createLineSplitter((line) => {
          if (!stopped) onLine(line);
        });
        try {
          const reader = child.stdout.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            feed(value);
          }
          await child.exited;
        } finally {
          child.kill();
          liveChildren.delete(child);
          exit();
        }
      })();
      return () => {
        stopped = true;
        child.kill();
      };
    } catch {
      queueMicrotask(exit);
      return () => void (stopped = true);
    }
  },

  detach(command) {
    try {
      bun?.spawn(['setsid', '-f', ...command], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' }).unref();
    } catch (error) {
      console.error('[services] failed to launch', command.join(' '), error);
    }
  },

  read(path) {
    try {
      return fs()?.readFileSync(path, 'utf8').trim() ?? null;
    } catch {
      return null;
    }
  },

  list(path) {
    try {
      return fs()?.readdirSync(path) ?? null;
    } catch {
      return null;
    }
  },

  watch(path, onChange) {
    try {
      const watcher = fs()?.watch(path, { persistent: false }, onChange);
      watcher?.on('error', () => watcher.close());
      return () => watcher?.close();
    } catch {
      return () => {};
    }
  },
};

/** Native on Linux under Bun, mock anywhere else. `REACT_SHELL_MODE=mock` forces mock. */
export function detectServiceMode(): ServiceMode {
  if (nativeIO.env('REACT_SHELL_MODE') === 'mock') return 'mock';
  return bun && globals.process?.platform === 'linux' ? 'native' : 'mock';
}

// ── Small async helpers shared by the services ──────────────────────────────

/** Turn arbitrary byte chunks into complete lines, safe across UTF-8 boundaries. */
export function createLineSplitter(onLine: (line: string) => void): (chunk: Uint8Array) => void {
  const decoder = new TextDecoder();
  let buffer = '';
  return (chunk) => {
    const parts = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
    buffer = parts.pop() ?? '';
    for (const line of parts) if (line) onLine(line);
  };
}

/** `setTimeout` that never keeps the process alive. Returns cancel. */
export function delay(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  (timer as { unref?(): void }).unref?.();
  return () => clearTimeout(timer);
}

/** `setInterval` that never keeps the process alive. Returns cancel. */
export function every(fn: () => void, ms: number): () => void {
  const timer = setInterval(fn, ms);
  (timer as { unref?(): void }).unref?.();
  return () => clearInterval(timer);
}

interface WallClockTask {
  fn: () => void;
  intervalMs: number;
  due: number;
  /** monotonic deadline: a QML Timer runs on the monotonic clock, so a wall clock that
   * stalls (or is pinned, as in the headless harness) must not stop the task. */
  monoDue: number;
}

const wallClockTasks = new Set<WallClockTask>();
let cancelWallClock: (() => void) | null = null;

const nextBoundary = (now: number, intervalMs: number) => now + intervalMs - (now % intervalMs);

function armWallClock(): void {
  cancelWallClock?.();
  cancelWallClock = null;
  if (wallClockTasks.size === 0) return;
  const now = Date.now();
  const mono = performance.now();
  let next = Infinity;
  for (const task of wallClockTasks) {
    // The clock was set back.
    if (task.due > now + task.intervalMs) task.due = nextBoundary(now, task.intervalMs);
    next = Math.min(next, task.due - now, task.monoDue - mono);
  }
  cancelWallClock = delay(runWallClock, Math.max(0, next));
}

function runWallClock(): void {
  const now = Date.now();
  const mono = performance.now();
  for (const task of [...wallClockTasks]) {
    // Timers may fire a hair early; what isn't due yet waits out the rest.
    if ((task.due > now && task.monoDue > mono) || !wallClockTasks.has(task)) continue;
    // due by the wall clock: the next boundary; due only by the monotonic one (the wall
    // clock lags or stands still): this boundary counts as done, a full interval on.
    task.due = task.due <= now ? nextBoundary(now, task.intervalMs) : task.due + task.intervalMs;
    task.monoDue = mono + Math.max(task.due - now, task.intervalMs);
    try {
      task.fn();
    } catch (error) {
      console.error('[services] timer threw:', error);
    }
  }
  armWallClock();
}

/**
 * Runs `fn` on every wall-clock multiple of `intervalMs`. Everything due at the same moment
 * runs in one go, so that it wakes the process and repaints the screen only once.
 * Never keeps the process alive. Returns cancel.
 */
export function onWallClock(fn: () => void, intervalMs: number): () => void {
  const now = Date.now();
  const task = { fn, intervalMs, due: nextBoundary(now, intervalMs), monoDue: performance.now() + (nextBoundary(now, intervalMs) - now) };
  wallClockTasks.add(task);
  armWallClock();
  return () => {
    if (wallClockTasks.delete(task)) armWallClock();
  };
}

export interface BackoffOptions {
  minMs: number;
  maxMs: number;
}

export function createBackoff({ minMs, maxMs }: BackoffOptions) {
  let next = minMs;
  return {
    next(): number {
      const current = next;
      next = Math.min(next * 2, maxMs);
      return current;
    },
    reset(): void {
      next = minMs;
    },
  };
}

/** Collapse bursts of triggers into single runs; a trigger during a run reruns it. */
export function coalesce(run: () => Promise<void>, delayMs = 20): { trigger(): void; cancel(): void } {
  let cancelTimer: (() => void) | null = null;
  let running = false;
  let dirty = false;
  const fire = async () => {
    cancelTimer = null;
    running = true;
    try {
      await run();
    } finally {
      running = false;
      if (dirty) {
        dirty = false;
        trigger();
      }
    }
  };
  function trigger(): void {
    if (running) dirty = true;
    else cancelTimer ??= delay(() => void fire(), delayMs);
  }
  return {
    trigger,
    cancel() {
      dirty = false;
      cancelTimer?.();
      cancelTimer = null;
    },
  };
}

/** Keep a line-streaming command alive, restarting it with backoff. Returns stop. */
export function superviseLines(
  io: SystemIO,
  command: readonly string[],
  onStart: () => void,
  onLine: (line: string) => void,
  backoffOptions: BackoffOptions = { minMs: 500, maxMs: 30_000 },
): () => void {
  const backoff = createBackoff(backoffOptions);
  let stopped = false;
  let stopChild = () => {};
  let cancelRetry = () => {};
  const run = () => {
    const startedAt = Date.now();
    stopChild = io.lines(command, onLine, () => {
      if (stopped) return;
      if (Date.now() - startedAt > 5000) backoff.reset();
      cancelRetry = delay(run, backoff.next());
    });
    onStart();
  };
  run();
  return () => {
    stopped = true;
    cancelRetry();
    stopChild();
  };
}

export const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

