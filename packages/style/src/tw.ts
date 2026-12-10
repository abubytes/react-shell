import { parseColor } from './colors.ts';
import { resolveVariants, type VariantState } from './variants.ts';
import type { BoxShadow, DimensionValue, RGBA, ShellStyle, TransformStyle } from './types.ts';

/** State for utilities that only make sense once the whole class string is read. */
interface Context {
  style: ShellStyle;
  transform: TransformStyle;
  flexDisplay: boolean;
  /** `flex-none` / `flex-auto`; explicit grow, shrink and basis classes beat it. */
  flexPreset?: 'none' | 'auto' | undefined;
  gradient: { angle?: number; from?: RGBA; via?: RGBA; to?: RGBA };
  /** Line height implied by `text-<size>`; any `leading-*` beats it. */
  sizeLineHeight?: number;
  leading?: { value: number; relative: boolean };
  /** `tracking-*` in em, resolved against the final font size. */
  trackingEm?: number | undefined;
  shadowColor?: RGBA;
}

type Handler = (ctx: Context, value: string, negative: boolean) => boolean;

const DEFAULT_FONT_SIZE = 16;
const MAX_CACHE_SIZE = 4096;

const FONT_SANS = 'IBM Plex Sans, Noto Sans, Ubuntu Sans, sans-serif';
const FONT_MONO = 'Ubuntu Mono, DejaVu Sans Mono, monospace';

// ---------------------------------------------------------------- value parsing

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const isNumeric = (s: string) => /^(\d+(\.\d+)?|\.\d+)$/.test(s);

/** Contents of `[...]` with `_` turned into spaces, or null. */
function arbitrary(value: string): string | null {
  if (value.length < 3 || !value.startsWith('[') || !value.endsWith(']')) return null;
  return value.slice(1, -1).replace(/_/g, ' ');
}

/** `12px`, `1.5rem` or a bare number. */
function cssLength(raw: string): number | null {
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem)?$/.exec(raw);
  if (!match) return null;
  return parseFloat(match[1]!) * (match[2] === 'rem' ? 16 : 1);
}

/** Pixel length from the spacing scale (1 = 4px), `px`, or `[..]`. */
function spacing(value: string, negative = false): number | null {
  const inner = arbitrary(value);
  let n: number | null;
  if (inner !== null) n = cssLength(inner);
  else if (value === 'px') n = 1;
  else n = isNumeric(value) ? parseFloat(value) * 4 : null;
  if (n === null) return null;
  return negative && n !== 0 ? -n : n;
}

/** Anything `spacing` takes, plus `full`, `auto`, fractions and `[50%]`. */
function dimension(value: string, negative = false): DimensionValue | null {
  const sign = negative ? -1 : 1;
  if (value === 'auto') return negative ? null : 'auto';
  if (value === 'full') return `${sign * 100}%`;
  const fraction = /^(\d+)\/(\d+)$/.exec(value);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator === 0 ? null : `${round((sign * 100 * Number(fraction[1])) / denominator)}%`;
  }
  const percent = /^(-?\d+(?:\.\d+)?)%$/.exec(arbitrary(value) ?? '');
  if (percent) return `${sign * Number(percent[1])}%`;
  return spacing(value, negative);
}

/** Unitless number: bare (`50`) or bracketed (`[1.5]`). */
function scalar(value: string, divisor = 1): number | null {
  const inner = arbitrary(value);
  if (inner !== null) return /^-?(\d+(\.\d+)?|\.\d+)$/.test(inner) ? Number(inner) : null;
  return isNumeric(value) ? Number(value) / divisor : null;
}

// ---------------------------------------------------------------- static utilities

const STATIC = new Map<string, ShellStyle>();

function define(prefix: string, key: keyof ShellStyle, values: Record<string, unknown>) {
  for (const [suffix, v] of Object.entries(values)) {
    const name = suffix === '' ? prefix : prefix === '' ? suffix : `${prefix}-${suffix}`;
    STATIC.set(name, { ...STATIC.get(name), [key]: v });
  }
}

define('', 'display', { hidden: 'none' });
define('', 'position', { relative: 'relative', absolute: 'absolute' });
define('flex', 'flexDirection', {
  row: 'row',
  col: 'column',
  'row-reverse': 'row-reverse',
  'col-reverse': 'column-reverse',
});
define('flex', 'flexWrap', { wrap: 'wrap', nowrap: 'nowrap', 'wrap-reverse': 'wrap-reverse' });
define('items', 'alignItems', {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
  baseline: 'baseline',
});
define('justify', 'justifyContent', {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
});
define('self', 'alignSelf', {
  auto: 'auto',
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
});
define('grow', 'flexGrow', { '': 1, '0': 0 });
define('flex-grow', 'flexGrow', { '': 1, '0': 0 });
define('shrink', 'flexShrink', { '': 1, '0': 0 });
define('flex-shrink', 'flexShrink', { '': 1, '0': 0 });
for (const prefix of ['overflow', 'overflow-x', 'overflow-y']) {
  define(prefix, 'overflow', {
    visible: 'visible',
    hidden: 'hidden',
    scroll: 'scroll',
    auto: 'scroll',
  });
}
define('text', 'textAlign', { left: 'left', center: 'center', right: 'right' });
define('font', 'fontWeight', {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 'normal',
  medium: 'medium',
  semibold: 'semibold',
  bold: 'bold',
  extrabold: 800,
  black: 900,
});
define('font', 'fontFamily', { sans: FONT_SANS, mono: FONT_MONO });
define('cursor', 'cursor', { default: 'default', pointer: 'pointer', text: 'text' });
define('aspect', 'aspectRatio', { square: 1, video: 16 / 9 });
define('rounded', 'borderRadius', { full: 9999 });

STATIC.set('truncate', { numberOfLines: 1, ellipsize: true, overflow: 'hidden' });
STATIC.set('line-clamp-none', { numberOfLines: 0, ellipsize: false, overflow: 'visible' });

// ---------------------------------------------------------------- scales

const RADIUS = new Map<string, number>([
  ['none', 0], ['sm', 2], ['', 4], ['md', 6], ['lg', 8],
  ['xl', 12], ['2xl', 16], ['3xl', 24], ['full', 9999],
]);

const BLUR = new Map<string, number>([
  ['none', 0], ['sm', 4], ['', 8], ['md', 12], ['lg', 16],
  ['xl', 24], ['2xl', 40], ['3xl', 64],
]);

/** [offsetY, blur, spread, alpha]: the dominant layer of each Tailwind shadow. */
const SHADOWS = new Map<string, [number, number, number, number]>([
  ['none', [0, 0, 0, 0]],
  ['sm', [1, 2, 0, 0.05]],
  ['', [1, 3, 0, 0.1]],
  ['md', [4, 6, -1, 0.1]],
  ['lg', [10, 15, -3, 0.1]],
  ['xl', [20, 25, -5, 0.1]],
  ['2xl', [25, 50, -12, 0.25]],
]);

/** [fontSize, lineHeight] */
const TEXT_SIZES = new Map<string, [number, number]>([
  ['xs', [12, 16]], ['sm', [14, 20]], ['base', [16, 24]], ['lg', [18, 28]],
  ['xl', [20, 28]], ['2xl', [24, 32]], ['3xl', [30, 36]], ['4xl', [36, 40]],
  ['5xl', [48, 48]], ['6xl', [60, 60]],
]);

const LEADING = new Map<string, number>([
  ['none', 1], ['tight', 1.25], ['snug', 1.375], ['normal', 1.5], ['relaxed', 1.625], ['loose', 2],
]);

const TRACKING = new Map<string, number>([
  ['tighter', -0.05], ['tight', -0.025], ['normal', 0],
  ['wide', 0.025], ['wider', 0.05], ['widest', 0.1],
]);

const MAX_WIDTHS = new Map<string, number>([
  ['xs', 320], ['sm', 384], ['md', 448], ['lg', 512], ['xl', 576], ['2xl', 672],
  ['3xl', 768], ['4xl', 896], ['5xl', 1024], ['6xl', 1152], ['7xl', 1280],
]);

const GRADIENT_ANGLES: Record<string, number> = {
  t: 0, tr: 45, r: 90, br: 135, b: 180, bl: 225, l: 270, tl: 315,
};

// ---------------------------------------------------------------- prefix utilities

const HANDLERS = new Map<string, Handler>();

/** A utility that writes one parsed value to one or more style keys. */
function utility(
  prefix: string,
  keys: Array<keyof ShellStyle>,
  parse: (value: string, negative: boolean) => unknown,
) {
  HANDLERS.set(prefix, (ctx, value, negative) => {
    const parsed = parse(value, negative);
    if (parsed === null) return false;
    for (const key of keys) (ctx.style as Record<string, unknown>)[key] = parsed;
    return true;
  });
}

const positive = (parse: (value: string) => unknown) => (value: string, negative: boolean) =>
  negative ? null : parse(value);

utility('w', ['width'], positive(dimension));
utility('h', ['height'], positive(dimension));
utility('size', ['width', 'height'], positive(dimension));
utility('min-w', ['minWidth'], positive(dimension));
utility('min-h', ['minHeight'], positive(dimension));
utility('max-w', ['maxWidth'], positive((v) => MAX_WIDTHS.get(v) ?? dimension(v)));
utility('max-h', ['maxHeight'], positive(dimension));
utility('basis', ['flexBasis'], positive(dimension));

utility('p', ['padding'], positive(spacing));
utility('px', ['paddingHorizontal'], positive(spacing));
utility('py', ['paddingVertical'], positive(spacing));
utility('pt', ['paddingTop'], positive(spacing));
utility('pr', ['paddingRight'], positive(spacing));
utility('pb', ['paddingBottom'], positive(spacing));
utility('pl', ['paddingLeft'], positive(spacing));

utility('m', ['margin'], dimension);
utility('mx', ['marginHorizontal'], dimension);
utility('my', ['marginVertical'], dimension);
utility('mt', ['marginTop'], dimension);
utility('mr', ['marginRight'], dimension);
utility('mb', ['marginBottom'], dimension);
utility('ml', ['marginLeft'], dimension);

utility('gap', ['gap'], positive(spacing));
utility('gap-x', ['columnGap'], positive(spacing));
utility('gap-y', ['rowGap'], positive(spacing));

utility('top', ['top'], dimension);
utility('right', ['right'], dimension);
utility('bottom', ['bottom'], dimension);
utility('left', ['left'], dimension);
utility('inset', ['top', 'right', 'bottom', 'left'], dimension);
utility('inset-x', ['left', 'right'], dimension);
utility('inset-y', ['top', 'bottom'], dimension);

utility('z', ['zIndex'], (v, negative) => {
  const n = scalar(v);
  return n === null ? null : negative ? -n : n;
});
utility('opacity', ['opacity'], positive((v) => {
  const n = scalar(v, 100);
  return n === null ? null : Math.min(1, Math.max(0, n));
}));
HANDLERS.set('line-clamp', (ctx, value, negative) => {
  const n = scalar(value);
  if (negative || n === null) return false;
  Object.assign(ctx.style, { numberOfLines: n, ellipsize: true, overflow: 'hidden' });
  return true;
});
utility('aspect', ['aspectRatio'], positive((v) => {
  const match = /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(arbitrary(v) ?? '');
  if (!match) return null;
  const ratio = Number(match[1]) / Number(match[2] ?? 1);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}));

HANDLERS.set('flex', (ctx, value) => {
  if (value === '') {
    ctx.style.display = 'flex';
    ctx.flexDisplay = true;
    return true;
  }
  if (value === 'none' || value === 'auto') {
    ctx.flexPreset = value;
    delete ctx.style.flex;
    return true;
  }
  const n = scalar(value);
  if (n === null) return false;
  ctx.style.flex = n;
  ctx.flexPreset = undefined;
  return true;
});

// Borders: `border`, `border-2`, `border-t`, `border-t-2`, `border-<color>`.
const BORDER_SIDES: Array<[string, Array<keyof ShellStyle>]> = [
  ['border', ['borderWidth']],
  ['border-t', ['borderTopWidth']],
  ['border-r', ['borderRightWidth']],
  ['border-b', ['borderBottomWidth']],
  ['border-l', ['borderLeftWidth']],
  ['border-x', ['borderLeftWidth', 'borderRightWidth']],
  ['border-y', ['borderTopWidth', 'borderBottomWidth']],
];
for (const [prefix, keys] of BORDER_SIDES) {
  HANDLERS.set(prefix, (ctx, value, negative) => {
    if (negative) return false;
    const inner = arbitrary(value);
    const width = value === '' ? 1 : inner !== null ? cssLength(inner) : scalar(value);
    if (width !== null) {
      for (const key of keys) (ctx.style as Record<string, unknown>)[key] = width;
      return true;
    }
    // ShellStyle has a single border color, so only the unsided form takes one.
    const c = prefix === 'border' ? parseColor(value) : null;
    if (c) ctx.style.borderColor = c;
    return c !== null;
  });
}

const CORNERS: Array<[string, Array<keyof ShellStyle>]> = [
  ['rounded', ['borderRadius']],
  ['rounded-t', ['borderTopLeftRadius', 'borderTopRightRadius']],
  ['rounded-r', ['borderTopRightRadius', 'borderBottomRightRadius']],
  ['rounded-b', ['borderBottomLeftRadius', 'borderBottomRightRadius']],
  ['rounded-l', ['borderTopLeftRadius', 'borderBottomLeftRadius']],
  ['rounded-tl', ['borderTopLeftRadius']],
  ['rounded-tr', ['borderTopRightRadius']],
  ['rounded-br', ['borderBottomRightRadius']],
  ['rounded-bl', ['borderBottomLeftRadius']],
];
for (const [prefix, keys] of CORNERS) {
  utility(prefix, keys, positive((v) => {
    const inner = arbitrary(v);
    return inner !== null ? cssLength(inner) : (RADIUS.get(v) ?? null);
  }));
}

HANDLERS.set('bg', (ctx, value) => {
  const c = parseColor(value);
  if (c) ctx.style.backgroundColor = c;
  return c !== null;
});
for (const [direction, angle] of Object.entries(GRADIENT_ANGLES)) {
  for (const prefix of ['bg-gradient-to', 'bg-linear-to']) {
    HANDLERS.set(`${prefix}-${direction}`, (ctx, value) => {
      if (value !== '') return false;
      ctx.gradient.angle = angle;
      return true;
    });
  }
}
for (const stop of ['from', 'via', 'to'] as const) {
  HANDLERS.set(stop, (ctx, value) => {
    const c = parseColor(value);
    if (c) ctx.gradient[stop] = c;
    return c !== null;
  });
}

HANDLERS.set('shadow', (ctx, value) => {
  const preset = SHADOWS.get(value);
  if (preset) {
    const [offsetY, blur, spread, a] = preset;
    ctx.style.shadow = { offsetX: 0, offsetY, blur, spread, color: { r: 0, g: 0, b: 0, a } };
    return true;
  }
  const c = parseColor(value);
  if (c) ctx.shadowColor = c;
  return c !== null;
});

utility('backdrop-blur', ['backdropBlur'], positive((v) => {
  const inner = arbitrary(v);
  return inner !== null ? cssLength(inner) : (BLUR.get(v) ?? null);
}));

for (const [prefix, key] of [['scale', 'scale'], ['scale-x', 'scaleX'], ['scale-y', 'scaleY']] as const) {
  HANDLERS.set(prefix, (ctx, value, negative) => {
    const n = scalar(value, 100);
    if (n === null) return false;
    ctx.transform[key] = negative ? -n : n;
    return true;
  });
}
for (const [prefix, key] of [['translate-x', 'translateX'], ['translate-y', 'translateY']] as const) {
  HANDLERS.set(prefix, (ctx, value, negative) => {
    const n = spacing(value, negative);
    if (n === null) return false;
    ctx.transform[key] = n;
    return true;
  });
}
HANDLERS.set('rotate', (ctx, value, negative) => {
  const inner = arbitrary(value);
  const match = inner === null ? null : /^(-?\d+(?:\.\d+)?)(deg)?$/.exec(inner);
  const n = match ? Number(match[1]) : scalar(value);
  if (n === null) return false;
  ctx.transform.rotateDeg = negative && n !== 0 ? -n : n;
  return true;
});

// `text-*` is a size (`text-sm`, `text-sm/6`, `text-[13px]`) or a color.
HANDLERS.set('text', (ctx, value) => {
  const [name = '', lineHeight] = value.split('/');
  const size = TEXT_SIZES.get(name);
  if (size) {
    ctx.style.fontSize = size[0];
    ctx.sizeLineHeight = (lineHeight === undefined ? null : spacing(lineHeight)) ?? size[1];
    return true;
  }
  const inner = arbitrary(value);
  const px = inner === null ? null : cssLength(inner);
  if (px !== null) {
    ctx.style.fontSize = px;
    return true;
  }
  const c = parseColor(value);
  if (c) ctx.style.color = c;
  return c !== null;
});

HANDLERS.set('font', (ctx, value) => {
  const inner = arbitrary(value);
  if (inner === null) return false;
  if (/^\d+$/.test(inner)) ctx.style.fontWeight = Number(inner);
  else ctx.style.fontFamily = inner.replace(/["']/g, '');
  return true;
});

HANDLERS.set('leading', (ctx, value, negative) => {
  if (negative) return false;
  const named = LEADING.get(value);
  if (named !== undefined) {
    ctx.leading = { value: named, relative: true };
    return true;
  }
  const inner = arbitrary(value);
  if (inner !== null && isNumeric(inner)) {
    ctx.leading = { value: Number(inner), relative: true };
    return true;
  }
  const px = spacing(value);
  if (px === null) return false;
  ctx.leading = { value: px, relative: false };
  return true;
});

HANDLERS.set('tracking', (ctx, value, negative) => {
  const sign = negative ? -1 : 1;
  const named = TRACKING.get(value);
  if (named !== undefined) {
    ctx.trackingEm = sign * named;
    delete ctx.style.letterSpacing;
    return true;
  }
  const inner = arbitrary(value);
  if (inner === null) return false;
  const em = /^(-?(?:\d+(?:\.\d+)?|\.\d+))em$/.exec(inner);
  if (em) {
    ctx.trackingEm = sign * Number(em[1]);
    delete ctx.style.letterSpacing;
    return true;
  }
  const px = cssLength(inner);
  if (px === null) return false;
  ctx.style.letterSpacing = sign * px;
  ctx.trackingEm = undefined;
  return true;
});

// ---------------------------------------------------------------- parser

function applyToken(ctx: Context, token: string): void {
  const negative = token.startsWith('-');
  const body = negative ? token.slice(1) : token;

  if (!negative) {
    const fixed = STATIC.get(body);
    if (fixed) {
      Object.assign(ctx.style, fixed);
      return;
    }
  }

  if (HANDLERS.get(body)?.(ctx, '', negative)) return;

  // Try the longest prefix first (`gap-x-2` before `gap-…`), never splitting inside `[...]`.
  const bracket = body.indexOf('[');
  let dash = body.lastIndexOf('-', bracket === -1 ? body.length : bracket);
  while (dash > 0) {
    const handler = HANDLERS.get(body.slice(0, dash));
    if (handler?.(ctx, body.slice(dash + 1), negative)) return;
    dash = body.lastIndexOf('-', dash - 1);
  }
}

function finalize(ctx: Context): ShellStyle {
  const { style, gradient, transform } = ctx;

  // As in Tailwind, a bare `flex` lays out in a row.
  if (ctx.flexDisplay && style.flexDirection === undefined) style.flexDirection = 'row';

  if (ctx.flexPreset) {
    const factor = ctx.flexPreset === 'auto' ? 1 : 0;
    style.flexGrow ??= factor;
    style.flexShrink ??= factor;
    style.flexBasis ??= 'auto';
  }

  if (ctx.leading) {
    const { value, relative } = ctx.leading;
    style.lineHeight = relative ? round(value * (style.fontSize ?? DEFAULT_FONT_SIZE)) : value;
  } else if (ctx.sizeLineHeight !== undefined) {
    style.lineHeight = ctx.sizeLineHeight;
  }

  if (ctx.trackingEm !== undefined) {
    style.letterSpacing = round(ctx.trackingEm * (style.fontSize ?? DEFAULT_FONT_SIZE));
  }

  const { angle, from, via, to } = gradient;
  const anchor = from ?? via ?? to;
  if (angle !== undefined && anchor) {
    // A missing end fades to the same hue at zero alpha, which avoids a grey fringe.
    const start = from ?? { ...anchor, a: 0 };
    const end = to ?? { ...(via ?? anchor), a: 0 };
    style.backgroundGradient = {
      angleDeg: angle,
      stops: [
        { offset: 0, color: start },
        ...(via ? [{ offset: 0.5, color: via }] : []),
        { offset: 1, color: end },
      ],
    };
  }

  if (ctx.shadowColor) {
    const base: BoxShadow = style.shadow ?? {
      offsetX: 0,
      offsetY: 1,
      blur: 3,
      spread: 0,
      color: ctx.shadowColor,
    };
    // `shadow-none` stays invisible whatever color is given.
    if (base.color.a > 0) style.shadow = { ...base, color: ctx.shadowColor };
  }

  if (Object.keys(transform).length > 0) style.transform = transform;

  return style;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const cache = new Map<string, Readonly<ShellStyle>>();
const EMPTY: ShellStyle = Object.freeze({});
const NO_STATE: VariantState = Object.freeze({});

/**
 * Parses Tailwind-like classes into a `ShellStyle`. Unknown classes are
 * ignored. Later classes win, and those with variants (`hover:`, `disabled:`,
 * `data-[x]:`, `aria-x:`) apply last, if they hold in `state`.
 *
 * Results are cached and frozen: use `mergeStyles` to get a mutable copy.
 */
export function tw(className?: string, state: VariantState = NO_STATE): ShellStyle {
  if (!className) return EMPTY;
  className = resolveVariants(className, state);
  const hit = cache.get(className);
  if (hit) return hit;

  const ctx: Context = { style: {}, transform: {}, gradient: {}, flexDisplay: false };
  for (const token of className.split(/\s+/)) {
    if (token) applyToken(ctx, token);
  }
  const result = deepFreeze(finalize(ctx));

  // Interpolated classes (`w-[${x}px]`) must not grow the cache without bound.
  if (cache.size >= MAX_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  cache.set(className, result);
  return result;
}
