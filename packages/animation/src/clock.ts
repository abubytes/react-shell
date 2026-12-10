export type FrameCallback = (timeMs: number) => void;

/**
 * Where animation frames come from. The engine asks for one frame at a time and
 * asks for none while nothing animates, so an idle clock costs nothing.
 */
export interface FrameClock {
  /** Calls `callback` once, asynchronously, on the next frame. Returns an id for `cancelFrame`. */
  requestFrame(callback: FrameCallback): number;
  cancelFrame(id: number): void;
  /** Current time on the timeline passed to callbacks. Omit it if that can't be read between frames. */
  now?(): number;
}

/** A clock that only moves when told to. */
export class ManualFrameClock implements FrameClock {
  private time = 0;
  private nextId = 1;
  private pending = new Map<number, FrameCallback>();

  requestFrame(callback: FrameCallback): number {
    const id = this.nextId++;
    this.pending.set(id, callback);
    return id;
  }

  cancelFrame(id: number): void {
    this.pending.delete(id);
  }

  now(): number {
    return this.time;
  }

  /** Requested frames that have not run. 0 means idle. */
  get activeCount(): number {
    return this.pending.size;
  }

  /** Runs one frame, `dtMs` after the previous one. */
  tick(dtMs = 1000 / 60): void {
    this.time += dtMs;
    const callbacks = [...this.pending.values()];
    this.pending.clear();
    for (const callback of callbacks) callback(this.time);
  }

  /** Runs frames at `hz` until `durationMs` has passed. */
  advance(durationMs: number, hz = 60): void {
    const end = this.time + durationMs;
    const step = 1000 / hz;
    while (end - this.time > 1e-6) this.tick(Math.min(step, end - this.time));
  }

  /** Runs frames at `hz` until the clock is idle and returns the time taken. Throws after `maxMs`. */
  runUntilIdle(hz = 60, maxMs = 60_000): number {
    const start = this.time;
    while (this.pending.size > 0) {
      if (this.time - start > maxMs) throw new Error(`Still animating after ${maxMs}ms`);
      this.tick(1000 / hz);
    }
    return this.time - start;
  }
}

/** `new FrameClock()` is a manual clock; the benchmarks construct it under this name. */
export const FrameClock = ManualFrameClock;

export function createRafClock(): FrameClock {
  return {
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    now: () => performance.now(),
  };
}

export function createTimeoutClock(hz = 60): FrameClock {
  const interval = 1000 / hz;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let nextId = 1;
  let due = 0;
  return {
    requestFrame(callback) {
      const id = nextId++;
      const now = performance.now();
      // Stay on the cadence while frames are on time; start a new one after idling.
      due = due + interval > now ? due + interval : now + interval;
      const delay = Math.min(due - now, interval);
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          callback(performance.now());
        }, delay),
      );
      return id;
    },
    cancelFrame(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      due = 0;
    },
    now: () => performance.now(),
  };
}

// ---------------------------------------------------------------- frame loop

export interface FrameTask {
  /** @internal */
  _frame(dtMs: number): void;
}

/** A stalled process resumes its animations instead of jumping to the end. */
const MAX_STEP_MS = 100;
const NOMINAL_STEP_MS = 1000 / 60;

/** @internal Steps the running animations of one clock, then flushes the styles they changed. */
export class FrameLoop {
  private animations = new Set<FrameTask>();
  private dirty = new Set<FrameTask>();
  private frame: number | null = null;
  private last: number | null = null;
  private ticking = false;

  constructor(private clock: FrameClock) {}

  getClock(): FrameClock {
    return this.clock;
  }

  setClock(clock: FrameClock): void {
    if (clock === this.clock) return;
    this.sleep();
    this.clock = clock;
    this.schedule();
  }

  addAnimation(task: FrameTask): void {
    this.animations.add(task);
    this.schedule();
  }

  removeAnimation(task: FrameTask): void {
    this.animations.delete(task);
    this.schedule();
  }

  addDirty(task: FrameTask): void {
    this.dirty.add(task);
    this.schedule();
  }

  removeDirty(task: FrameTask): void {
    this.dirty.delete(task);
    this.schedule();
  }

  private sleep(): void {
    if (this.frame !== null) this.clock.cancelFrame(this.frame);
    this.frame = null;
    this.last = null;
  }

  /** Requests a frame when there is work and cancels it when there is none. */
  private schedule(): void {
    if (this.ticking) return;
    if (this.animations.size === 0 && this.dirty.size === 0) return this.sleep();
    if (this.frame !== null) return;
    this.last ??= this.clock.now?.() ?? null;
    this.frame = this.clock.requestFrame((time) => this.tick(time));
  }

  private tick(time: number): void {
    const elapsed = this.last === null ? NOMINAL_STEP_MS : time - this.last;
    const dt = Math.min(Math.max(elapsed, 0), MAX_STEP_MS);
    this.frame = null;
    this.last = time;
    this.ticking = true;

    const errors: unknown[] = [];
    const run = (task: FrameTask) => {
      try {
        task._frame(dt);
      } catch (error) {
        errors.push(error);
      }
    };
    for (const task of [...this.animations]) if (this.animations.has(task)) run(task);
    const dirty = [...this.dirty];
    this.dirty.clear();
    for (const task of dirty) run(task);

    this.ticking = false;
    this.schedule();
    // Rethrow only now, so that one failing callback can't freeze the other animations.
    if (errors.length > 0) throw errors[0];
  }
}

let defaultLoop: FrameLoop | null = null;
const loops = new WeakMap<FrameClock, FrameLoop>();

/** @internal */
export function getFrameLoop(clock?: FrameClock): FrameLoop {
  if (!clock) {
    defaultLoop ??= new FrameLoop(
      typeof globalThis.requestAnimationFrame === 'function' ? createRafClock() : createTimeoutClock(),
    );
    return defaultLoop;
  }
  let loop = loops.get(clock);
  if (!loop) loops.set(clock, (loop = new FrameLoop(clock)));
  return loop;
}

/** Replaces the default clock. Running animations continue on the new one. */
export function setFrameClock(clock: FrameClock): void {
  getFrameLoop().setClock(clock);
}

export function getFrameClock(): FrameClock {
  return getFrameLoop().getClock();
}
