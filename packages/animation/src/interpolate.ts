import { parseColor, rgbaToCss, type RGBA } from '@react-shell/style';

/** Outside the input range: continue the slope, hold the end value, or return the input itself. */
export type Extrapolation = 'extend' | 'clamp' | 'identity';
export type ExtrapolationConfig = Extrapolation | { left?: Extrapolation; right?: Extrapolation };

/** Colors are parsed once, since animations pass the same strings on every frame. */
const parsed = new Map<string, RGBA>();

function toRgba(color: string | RGBA): RGBA {
  if (typeof color !== 'string') return color;
  let rgba = parsed.get(color);
  if (!rgba) {
    const result = parseColor(color);
    if (!result) throw new Error(`Cannot interpolate "${color}": not a color`);
    if (parsed.size >= 512) parsed.clear();
    parsed.set(color, (rgba = result));
  }
  return rgba;
}

/**
 * Mixes two colors, with `t` clamped to 0..1. Two RGBA objects give an RGBA; anything else gives
 * a CSS string. Alpha is premultiplied, so fading from `transparent` does not pass through gray.
 */
export function interpolateColor(t: number, from: RGBA, to: RGBA): RGBA;
export function interpolateColor(t: number, from: string | RGBA, to: string | RGBA): string;
export function interpolateColor(t: number, from: string | RGBA, to: string | RGBA): string | RGBA {
  const p = t > 0 ? Math.min(t, 1) : 0;
  const a = toRgba(from);
  const b = toRgba(to);
  const alpha = a.a + (b.a - a.a) * p;
  const mix = (x: number, y: number) => (alpha > 0 ? (x * a.a * (1 - p) + y * b.a * p) / alpha : y);
  const out: RGBA = { r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b), a: alpha };
  return typeof from === 'string' || typeof to === 'string' ? rgbaToCss(out) : out;
}

/**
 * Maps `value` from `input` to `output`. `input` must be ascending; two equal entries make a step.
 * Numbers extend past the ends by default. Colors always clamp and give a CSS string.
 */
export function interpolate(
  value: number,
  input: readonly number[],
  output: readonly number[],
  extrapolation?: ExtrapolationConfig,
): number;
export function interpolate(value: number, input: readonly number[], output: readonly string[]): string;
export function interpolate(
  value: number,
  input: readonly number[],
  output: readonly number[] | readonly string[],
  extrapolation: ExtrapolationConfig = 'extend',
): number | string {
  const last = input.length - 1;
  if (last < 1 || output.length !== input.length) {
    throw new RangeError('interpolate: ranges must have the same length, of at least 2');
  }
  for (let i = 1; i <= last; i++) {
    if (!(input[i]! >= input[i - 1]!)) throw new RangeError('interpolate: the input range must be ascending');
  }
  if (Number.isNaN(value)) value = input[0]!;

  let i = 1;
  while (i < last && value > input[i]!) i++;
  const x0 = input[i - 1]!;
  const x1 = input[i]!;
  const t = x1 === x0 ? (value > x0 ? 1 : 0) : (value - x0) / (x1 - x0);

  const y0 = output[i - 1]!;
  const y1 = output[i]!;
  if (typeof y0 === 'string' || typeof y1 === 'string') {
    return interpolateColor(t, y0 as string, y1 as string);
  }

  if (value < input[0]! || value > input[last]!) {
    const left = value < input[0]!;
    const mode =
      typeof extrapolation === 'string' ? extrapolation : ((left ? extrapolation.left : extrapolation.right) ?? 'extend');
    if (mode === 'clamp') return left ? y0 : y1;
    if (mode === 'identity') return value;
  }
  // Land on the endpoint exactly rather than within rounding.
  return t === 1 ? y1 : y0 + (y1 - y0) * t;
}
