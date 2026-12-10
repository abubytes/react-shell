export type EasingFunction = (t: number) => number;

/** CSS `cubic-bezier(x1, y1, x2, y2)`. */
function bezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  if (!(x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1)) {
    throw new RangeError('bezier: x1 and x2 must be between 0 and 1');
  }
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // x(s) is monotonic, so bisection always converges.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < t) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

const cubic: EasingFunction = (t) => t * t * t;

export const Easing = {
  linear: ((t) => t) as EasingFunction,
  quad: ((t) => t * t) as EasingFunction,
  cubic,
  sin: ((t) => 1 - Math.cos((t * Math.PI) / 2)) as EasingFunction,
  exp: ((t) => (t <= 0 ? 0 : Math.pow(2, 10 * (t - 1)))) as EasingFunction,
  /** Pulls back by `overshoot` before moving forward. */
  back: (overshoot = 1.70158): EasingFunction => (t) => t * t * ((overshoot + 1) * t - overshoot),
  bezier,
  /** The CSS keywords. */
  ease: bezier(0.25, 0.1, 0.25, 1),
  easeIn: bezier(0.42, 0, 1, 1),
  easeOut: bezier(0, 0, 0.58, 1),
  easeInOut: bezier(0.42, 0, 0.58, 1),
  in: (easing: EasingFunction): EasingFunction => easing,
  out: (easing: EasingFunction): EasingFunction => (t) => 1 - easing(1 - t),
  inOut: (easing: EasingFunction): EasingFunction => (t) =>
    t < 0.5 ? easing(t * 2) / 2 : 1 - easing((1 - t) * 2) / 2,
};
