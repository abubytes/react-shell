// Small reactive sources, all lazy: they run only while something on screen reads them.
// They mirror the QML idioms: FileView+JsonAdapter (jsonFile), Process+Timer (pollCmd).
import { watch, readFileSync, writeFileSync, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';
import { createStore, every, onWallClock, type Store } from '@react-shell/services';
import { DRY_RUN } from './env.ts';

export interface FileState<T> {
  data: T;
  ok: boolean;
}

// One inotify watcher per directory, shared by every file in it.
const dirWatchers = new Map<string, { w: FSWatcher | null; subs: Map<string, Set<() => void>> }>();
function watchFile(path: string, fn: () => void): () => void {
  const dir = dirname(path);
  const name = basename(path);
  let entry = dirWatchers.get(dir);
  if (!entry) {
    let w: FSWatcher | null = null;
    const subs = new Map<string, Set<() => void>>();
    try {
      w = watch(dir, { persistent: false }, (_ev, file) => {
        const set = file ? subs.get(String(file)) : null;
        if (set) for (const f of set) f();
      });
    } catch {
      w = null;
    }
    entry = { w, subs };
    dirWatchers.set(dir, entry);
  }
  let set = entry.subs.get(name);
  if (!set) entry.subs.set(name, (set = new Set()));
  set.add(fn);
  const e = entry;
  return () => {
    set!.delete(fn);
    if (set!.size === 0) e.subs.delete(name);
    if (e.subs.size === 0) {
      e.w?.close();
      dirWatchers.delete(dir);
    }
  };
}

const cache = new Map<string, Store<FileState<any>>>();
/** FileView { watchChanges: true; JsonAdapter {} } */
export function jsonFile<T>(path: string, defaults: T, pollMs = 0): Store<FileState<T>> {
  const key = path;
  const hit = cache.get(key);
  if (hit) return hit as Store<FileState<T>>;
  const load = (): FileState<T> => {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      return { data: { ...defaults, ...parsed }, ok: true };
    } catch {
      return { data: defaults, ok: false };
    }
  };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const store: Store<FileState<T>> = createStore<FileState<T>>(load(), () => {
    store.set(load());
    const reload = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        store.set(load());
      }, 30);
    };
    const stopWatch = watchFile(path, reload);
    const stopPoll = pollMs ? every(reload, pollMs) : () => {};
    return () => {
      stopWatch();
      stopPoll();
    };
  }, 2000);
  cache.set(key, store);
  return store;
}

/** Run a command, resolve stdout (never rejects; '' on failure). */
export async function runCmd(argv: string[], opts: { env?: Record<string, string>; timeoutMs?: number } = {}): Promise<string> {
  return (await runCmdCode(argv, opts)).out;
}

/** runCmd plus the exit code (-1 when it could not run). */
export async function runCmdCode(argv: string[], opts: { env?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ out: string; code: number }> {
  try {
    const p = Bun.spawn(argv, {
      stdout: 'pipe',
      stderr: 'ignore',
      stdin: 'ignore',
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
    });
    const kill = setTimeout(() => p.kill(), opts.timeoutMs ?? 20_000);
    const out = await new Response(p.stdout).text();
    const code = await p.exited;
    clearTimeout(kill);
    // Like the QML Process onExited handlers, a failure only logs (to stderr).
    if (code !== 0 && process.env.RICE_PORT_DEBUG === '1') console.error(`[cmd] ${argv[0]} exit ${code}`);
    return { out, code };
  } catch (e) {
    if (process.env.RICE_PORT_DEBUG === '1') console.error(`[cmd] ${argv[0]} failed: ${e}`);
    return { out: '', code: -1 };
  }
}

/** Process + repeating Timer: run `argv` now and every `ms`, parse stdout into the store. */
export function pollCmd<T extends object>(
  initial: T,
  argv: () => string[] | null,
  parse: (stdout: string, prev: T, exitCode: number) => T,
  ms: number,
  opts: { env?: Record<string, string>; wallClock?: boolean } = {},
): Store<T> {
  let running = false;
  let tickNow: (() => Promise<void>) | null = null;
  const store: Store<T> & { refresh?: () => void } = createStore<T>(initial, () => {
    const tick = async () => {
      const cmd = argv();
      if (!cmd || running) return;
      running = true;
      const { out, code } = await runCmdCode(cmd, { env: opts.env });
      running = false;
      try {
        store.set(parse(out, store.get(), code));
      } catch {}
    };
    tickNow = tick;
    void tick();
    return opts.wallClock ? onWallClock(() => void tick(), ms) : every(() => void tick(), ms);
  }, 2000);
  /** Run the command now (the QML services' `refresh()`), if anything is watching. */
  store.refresh = () => void tickNow?.();
  return store;
}

/** A value recomputed every `ms` on the wall clock (QML Timer). */
export function ticker<T extends object>(compute: () => T, ms: number): Store<T> {
  const store: Store<T> = createStore<T>(compute(), () => {
    store.set(compute());
    return onWallClock(() => store.set(compute()), ms);
  }, 2000);
  return store;
}

/**
 * Something with an effect on the world. With RICE_PORT_DRY_RUN=1 it is only logged,
 * which is how tests click buttons that would send, delete, alarm or power off.
 */
export function act(label: string, argv: string[]): void {
  if (DRY_RUN) {
    console.log(`[dry-run] ${label}: ${argv.join(' ')}`);
    return;
  }
  try {
    Bun.spawn(argv, { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' }).unref();
  } catch (e) {
    console.error(`[action] ${label} failed`, e);
  }
}

/**
 * Change keys of a QML-owned view-state file (FileView.writeAdapter): the tab,
 * folds, grouping. These only move what the panel shows, so they are written
 * even in a dry run; the port's state dir is the sandbox copy in tests.
 */
export function patchJson(path: string, patch: Record<string, unknown>): void {
  let cur: Record<string, unknown> = {};
  try {
    cur = JSON.parse(readFileSync(path, 'utf8'));
  } catch {}
  writeFileSync(path, JSON.stringify({ ...cur, ...patch }, null, 2));
  const hit = cache.get(path);
  if (hit) hit.set({ data: { ...(hit.get() as FileState<any>).data, ...patch }, ok: true });
}
