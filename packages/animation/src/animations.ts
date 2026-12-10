import { Easing, type EasingFunction } from './easing.ts';

/** Called with `true` when the animation ran to its end, `false` when it was interrupted. */
export type CompletionCallback = (finished: boolean) => void;

/** @internal One run of an animation. Velocities are in units per second. */
export interface Runner {
  value: number;
  velocity: number;
  /** Advances by `dtMs`. Returns null while running, or the unused milliseconds once done. */
  step(dtMs: number): number | null;
  cancel(): void;
}

/** Describes an animation. Assign it to `AnimatedValue.value` or pass it to `animate()` to run it. */
export interface Animation {
  readonly __isAnimation: true;
  /** @internal `toOverride` replaces the target; reversed repeats use it. */
  _run(from: number, velocity: number, toOverride?: number): Runner;
}

export interface SpringConfig {
  /** Default 320. */
  stiffness?: number;
  /** Default 28. */
  damping?: number;
  /** Default 1. */
  mass?: number;
  /** Starting velocity in units/s. Default: whatever the value is already moving at. */
  velocity?: number;
  /** Stop on reaching the target instead of passing it. */
  overshootClamping?: boolean;
  /** Both rest thresholds default to a small fraction of the distance travelled. */
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
}

export interface TimingConfig {
  /** Milliseconds. Default 200. */
  duration?: number;
  easing?: EasingFunction;
}

export interface DecayConfig {
  /** Units/s. Default: whatever the value is already moving at. */
  velocity?: number;
  /** Fraction of the velocity kept per millisecond. Default 0.998. */
  deceleration?: number;
  /** Stops at these bounds. */
  clamp?: readonly [min: number, max: number];
  /** Default 1 unit/s. */
  restSpeedThreshold?: number;
}

const DEFAULT_EASING = Easing.bezier(0.22, 1, 0.36, 1);

export function isAnimation(value: unknown): value is Animation {
  return typeof value === 'object' && value !== null && (value as Animation).__isAnimation === true;
}

// Callbacks wait until the value has reached a consistent state, because they may start
// another animation on it.
let completions: Array<() => void> = [];

/** @internal */
export function flushCompletions(): void {
  while (completions.length > 0) {
    const queue = completions;
    completions = [];
    const errors: unknown[] = [];
    for (const callback of queue) {
      try {
        callback();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  }
}

function animation(run: Animation['_run'], onComplete?: CompletionCallback): Animation {
  if (!onComplete) return { __isAnimation: true, _run: run };
  return {
    __isAnimation: true,
    _run(from, velocity, toOverride) {
      const runner = run(from, velocity, toOverride);
      return {
        get value() {
          return runner.value;
        },
        get velocity() {
          return runner.velocity;
        },
        step(dt) {
          const left = runner.step(dt);
          if (left !== null) completions.push(() => onComplete(true));
          return left;
        },
        cancel() {
          runner.cancel();
          completions.push(() => onComplete(false));
        },
      };
    },
  };
}

const toAnimation = (step: number | Animation): Animation =>
  isAnimation(step) ? step : withTiming(step, { duration: 0 });

const clampTo = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Position and velocity of a damped spring around 0, solved exactly so that frame rate doesn't matter. */
function springAt(d0: number, v0: number, w0: number, zeta: number, t: number): [x: number, v: number] {
  if (Math.abs(zeta - 1) < 1e-4) {
    const decay = Math.exp(-w0 * t);
    const b = v0 + w0 * d0;
    return [decay * (d0 + b * t), decay * (v0 - w0 * b * t)];
  }
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * w0 * t);
    const cos = Math.cos(wd * t);
    const sin = Math.sin(wd * t);
    return [
      decay * (d0 * cos + ((v0 + zeta * w0 * d0) / wd) * sin),
      decay * (v0 * cos - ((zeta * w0 * v0 + w0 * w0 * d0) / wd) * sin),
    ];
  }
  const root = w0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * w0 + root;
  const r2 = -zeta * w0 - root;
  const c1 = (v0 - r2 * d0) / (r1 - r2);
  const c2 = d0 - c1;
  const e1 = c1 * Math.exp(r1 * t);
  const e2 = c2 * Math.exp(r2 * t);
  return [e1 + e2, r1 * e1 + r2 * e2];
}

export function withSpring(target: number, config: SpringConfig = {}, onComplete?: CompletionCallback): Animation {
  const { stiffness = 320, damping = 28, mass = 1, overshootClamping = false } = config;
  if (!(stiffness > 0) || !(mass > 0) || !(damping >= 0)) {
    throw new RangeError('withSpring: stiffness and mass must be positive, and damping must not be negative');
  }
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  return animation((from, inherited, toOverride) => {
    const to = toOverride ?? target;
    const d0 = from - to;
    const v0 = config.velocity ?? inherited;
    const restDistance =
      config.restDisplacementThreshold ?? clampTo(Math.max(Math.abs(d0), Math.abs(v0) / w0) * 0.001, 0.0005, 0.05);
    const restSpeed = config.restSpeedThreshold ?? restDistance * w0;
    let elapsed = 0;
    return {
      value: from,
      velocity: v0,
      step(dt) {
        elapsed += dt / 1000;
        const [x, v] = springAt(d0, v0, w0, zeta, elapsed);
        const passed = overshootClamping && x * d0 < 0;
        if (passed || (Math.abs(x) <= restDistance && Math.abs(v) <= restSpeed)) {
          this.value = to;
          this.velocity = 0;
          return 0;
        }
        this.value = to + x;
        this.velocity = v;
        return null;
      },
      cancel() {},
    };
  }, onComplete);
}

export function withTiming(target: number, config: TimingConfig = {}, onComplete?: CompletionCallback): Animation {
  const { duration = 200, easing = DEFAULT_EASING } = config;
  return animation((from, velocity, toOverride) => {
    const to = toOverride ?? target;
    let elapsed = 0;
    return {
      value: from,
      velocity,
      step(dt) {
        elapsed += dt;
        // Negated so that a NaN duration ends too. The epsilon absorbs summed frame times.
        if (!(elapsed < duration - 1e-6)) {
          this.value = to;
          this.velocity = 0;
          return clampTo(elapsed - duration || 0, 0, dt);
        }
        const next = from + (to - from) * easing(elapsed / duration);
        if (dt > 0) this.velocity = ((next - this.value) / dt) * 1000;
        this.value = next;
        return null;
      },
      cancel() {},
    };
  }, onComplete);
}

/** Coasts to a stop, e.g. after a flick. */
export function withDecay(config: DecayConfig = {}, onComplete?: CompletionCallback): Animation {
  const { deceleration = 0.998, clamp, restSpeedThreshold = 1 } = config;
  if (!(deceleration > 0 && deceleration < 1)) {
    throw new RangeError('withDecay: deceleration must be between 0 and 1');
  }
  const rate = -1000 * Math.log(deceleration);
  return animation((from, inherited) => {
    const v0 = config.velocity ?? inherited;
    let elapsed = 0;
    return {
      value: from,
      velocity: v0,
      step(dt) {
        elapsed += dt / 1000;
        const kept = Math.exp(-rate * elapsed);
        const next = from + (v0 / rate) * (1 - kept);
        this.value = clamp ? clampTo(next, clamp[0], clamp[1]) : next;
        this.velocity = v0 * kept;
        if (this.value !== next || Math.abs(this.velocity) <= restSpeedThreshold) {
          this.velocity = 0;
          return 0;
        }
        return null;
      },
      cancel() {},
    };
  }, onComplete);
}

/** Runs animations one after another. A number jumps to that value. */
export function withSequence(...steps: Array<number | Animation>): Animation {
  if (steps.length === 0) throw new RangeError('withSequence: needs at least one step');
  const animations = steps.map(toAnimation);
  const lastIndex = animations.length - 1;
  return animation((from, velocity, toOverride) => {
    let index = 0;
    const start = (value: number, speed: number) =>
      animations[index]!._run(value, speed, index === lastIndex ? toOverride : undefined);
    let current = start(from, velocity);
    return {
      value: from,
      velocity,
      step(dt) {
        let budget = dt;
        for (;;) {
          const left = current.step(budget);
          this.value = current.value;
          this.velocity = current.velocity;
          if (left === null || index === lastIndex) return left;
          index++;
          current = start(current.value, current.velocity);
          budget = left;
        }
      },
      cancel: () => current.cancel(),
    };
  });
}

export function withDelay(delayMs: number, next: number | Animation): Animation {
  const inner = toAnimation(next);
  return animation((from, _velocity, toOverride) => {
    let remaining = delayMs;
    const current = inner._run(from, 0, toOverride);
    return {
      value: from,
      velocity: 0,
      step(dt) {
        remaining -= dt;
        if (remaining > 0) return null;
        const left = current.step(-remaining);
        remaining = 0;
        this.value = current.value;
        this.velocity = current.velocity;
        return left;
      },
      cancel: () => current.cancel(),
    };
  });
}

/**
 * Runs an animation `count` times; a negative count repeats until stopped. Each run restarts
 * from the initial value, or with `reverse` every other run animates back to it.
 */
export function withRepeat(
  next: Animation,
  count = -1,
  reverse = false,
  onComplete?: CompletionCallback,
): Animation {
  return animation((from, velocity, toOverride) => {
    let runs = 0;
    let current = next._run(from, velocity, toOverride);
    return {
      value: from,
      velocity,
      step(dt) {
        let budget = dt;
        for (;;) {
          const left = current.step(budget);
          this.value = current.value;
          this.velocity = current.velocity;
          if (left === null) return null;
          runs++;
          if (count >= 0 && runs >= count) return left;
          const backward = reverse && runs % 2 === 1;
          current = next._run(reverse ? current.value : from, 0, backward ? from : toOverride);
          // A run that takes no time would otherwise repeat forever within this frame.
          if (left <= 0 || left >= budget) return null;
          budget = left;
        }
      },
      cancel: () => current.cancel(),
    };
  }, onComplete);
}
