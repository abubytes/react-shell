import { flushCompletions, isAnimation, type Animation, type Runner } from './animations.ts';
import { getFrameLoop, type FrameClock, type FrameLoop } from './clock.ts';

/** @internal Something recomputed when the values it read change. */
export interface Dependent {
  _invalidate(loop: FrameLoop): void;
}

let reads: Set<AnimatedValue> | null = null;

/** @internal Runs `fn` and collects every AnimatedValue whose `.value` it read. */
export function trackReads<T>(fn: () => T): [result: T, reads: Set<AnimatedValue>] {
  const outer = reads;
  const own = new Set<AnimatedValue>();
  reads = own;
  try {
    return [fn(), own];
  } finally {
    reads = outer;
  }
}

/** A number that changes over time without rendering React. */
export class AnimatedValue {
  private current: number;
  private runner: Runner | null = null;
  private readonly loop: FrameLoop;
  private listeners = new Set<(value: number) => void>();
  /** @internal */
  readonly _dependents = new Set<Dependent>();

  /** `clock` defaults to the one given to `setFrameClock`. */
  constructor(initial: number, clock?: FrameClock) {
    this.current = initial;
    this.loop = getFrameLoop(clock);
  }

  get value(): number {
    reads?.add(this);
    return this.current;
  }

  /** A number jumps there. An animation starts from the current value and velocity. */
  set value(next: number | Animation) {
    if (isAnimation(next)) this.animate(next);
    else {
      this.stop();
      this.update(next);
    }
  }

  /** Units per second; 0 unless animating. */
  get velocity(): number {
    return this.runner?.velocity ?? 0;
  }

  get isAnimating(): boolean {
    return this.runner !== null;
  }

  animate(animation: Animation): void {
    const previous = this.runner;
    this.runner = animation._run(this.current, this.velocity);
    this.loop.addAnimation(this);
    previous?.cancel();
    flushCompletions();
  }

  /** Stops at the current value. */
  stop(): void {
    const runner = this.runner;
    if (!runner) return;
    this.runner = null;
    this.loop.removeAnimation(this);
    runner.cancel();
    flushCompletions();
  }

  /** Calls `listener` on every change, but not right away. */
  subscribe(listener: (value: number) => void): () => void {
    // Wrapped so that subscribing one function twice gives two subscriptions.
    const entry = (value: number) => listener(value);
    this.listeners.add(entry);
    return () => void this.listeners.delete(entry);
  }

  private update(next: number): void {
    if (Object.is(next, this.current)) return;
    this.current = next;
    for (const dependent of this._dependents) dependent._invalidate(this.loop);
    for (const listener of [...this.listeners]) listener(next);
  }

  /** @internal */
  _frame(dtMs: number): void {
    const runner = this.runner;
    if (!runner) return;
    const done = runner.step(dtMs) !== null || !Number.isFinite(runner.value);
    if (done) {
      this.runner = null;
      this.loop.removeAnimation(this);
    }
    try {
      // A NaN target must not reach the renderer or animate forever.
      if (Number.isFinite(runner.value)) this.update(runner.value);
    } finally {
      flushCompletions();
    }
  }
}

export function createAnimatedValue(initial: number, clock?: FrameClock): AnimatedValue {
  return new AnimatedValue(initial, clock);
}

/** Stops the value where it is. */
export function cancelAnimation(value: AnimatedValue): void {
  value.stop();
}
