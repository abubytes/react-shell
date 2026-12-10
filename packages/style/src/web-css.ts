import { parseColor, rgbaToCss } from './colors.ts';
import type { ColorValue, ShellStyle, TransformStyle } from './types.ts';

type Css = Record<string, string | number>;

/** Normalizes through `parseColor` so tokens like `zinc-900` work; other CSS passes through. */
function cssColor(value: ColorValue): string {
  if (typeof value !== 'string') return rgbaToCss(value);
  const parsed = parseColor(value);
  return parsed ? rgbaToCss(parsed) : value;
}

function cssTransform(t: TransformStyle | string): string {
  // Animated styles may pass a ready CSS transform string.
  if (typeof t === 'string') return t || 'none';
  const parts: string[] = [];
  if (t.translateX !== undefined || t.translateY !== undefined) {
    parts.push(`translate(${t.translateX ?? 0}px, ${t.translateY ?? 0}px)`);
  }
  if (t.rotateDeg !== undefined) parts.push(`rotate(${t.rotateDeg}deg)`);
  if (t.scale !== undefined || t.scaleX !== undefined || t.scaleY !== undefined) {
    parts.push(`scale(${t.scaleX ?? t.scale ?? 1}, ${t.scaleY ?? t.scale ?? 1})`);
  }
  return parts.join(' ') || 'none';
}

const FONT_WEIGHTS = { normal: 400, medium: 500, semibold: 600, bold: 700 } as const;

/** Properties that mean the same in `ShellStyle` and React CSS. */
const PASSTHROUGH = [
  'justifyContent', 'alignItems', 'alignSelf', 'flexWrap',
  'width', 'height', 'maxWidth', 'maxHeight',
  'top', 'right', 'bottom', 'left',
  'overflow', 'aspectRatio', 'zIndex', 'opacity',
  'fontSize', 'fontFamily', 'letterSpacing', 'textAlign', 'cursor',
] as const;

/**
 * Converts a `ShellStyle` to React inline styles that lay out like the native
 * renderer: Yoga's defaults are set explicitly, and shorthands are expanded to
 * longhands so precedence doesn't depend on CSS property order.
 */
export function styleToCss(style: ShellStyle): Record<string, string | number> {
  const css: Css = {
    display: 'flex',
    boxSizing: 'border-box',
    flexDirection: style.flexDirection ?? 'column',
    alignContent: 'flex-start',
    position: style.position ?? 'relative',
    minWidth: style.minWidth ?? 0,
    minHeight: style.minHeight ?? 0,
    borderStyle: 'solid',
  };
  const set = (key: string, value: string | number | undefined) => {
    if (value !== undefined) css[key] = value;
  };

  for (const key of PASSTHROUGH) set(key, style[key]);

  const { flex } = style;
  const grows = flex !== undefined && flex > 0;
  set('flexGrow', style.flexGrow ?? (flex === undefined ? undefined : Math.max(flex, 0)));
  css.flexShrink = style.flexShrink ?? (grows ? 1 : flex !== undefined && flex < 0 ? -flex : 0);
  set('flexBasis', style.flexBasis ?? (flex === undefined ? undefined : grows ? '0%' : 'auto'));

  set('rowGap', style.rowGap ?? style.gap);
  set('columnGap', style.columnGap ?? style.gap);

  for (const [side, axis] of [
    ['Top', 'Vertical'],
    ['Right', 'Horizontal'],
    ['Bottom', 'Vertical'],
    ['Left', 'Horizontal'],
  ] as const) {
    set(`padding${side}`, style[`padding${side}`] ?? style[`padding${axis}`] ?? style.padding);
    set(`margin${side}`, style[`margin${side}`] ?? style[`margin${axis}`] ?? style.margin);
    css[`border${side}Width`] = style[`border${side}Width`] ?? style.borderWidth ?? 0;
  }

  for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const) {
    set(`border${corner}Radius`, style[`border${corner}Radius`] ?? style.borderRadius);
  }

  if (style.backgroundColor !== undefined) css.backgroundColor = cssColor(style.backgroundColor);
  if (style.borderColor !== undefined) css.borderColor = cssColor(style.borderColor);
  if (style.color !== undefined) css.color = cssColor(style.color);

  if (style.backgroundGradient) {
    const { angleDeg, stops } = style.backgroundGradient;
    const list = stops.map((s) => `${rgbaToCss(s.color)} ${Math.round(s.offset * 10000) / 100}%`);
    css.backgroundImage = `linear-gradient(${angleDeg}deg, ${list.join(', ')})`;
  }

  if (style.shadow) {
    const { offsetX, offsetY, blur, spread, color } = style.shadow;
    css.boxShadow =
      color.a === 0 ? 'none' : `${offsetX}px ${offsetY}px ${blur}px ${spread}px ${rgbaToCss(color)}`;
  }

  if (style.transform) css.transform = cssTransform(style.transform);

  if (style.backdropBlur !== undefined) {
    const filter = style.backdropBlur > 0 ? `blur(${style.backdropBlur}px)` : 'none';
    css.backdropFilter = filter;
    css.WebkitBackdropFilter = filter;
  }

  const { fontWeight } = style;
  if (fontWeight !== undefined) {
    css.fontWeight = typeof fontWeight === 'number' ? fontWeight : FONT_WEIGHTS[fontWeight];
  }
  // React reads a numeric lineHeight as a multiplier, so the unit is required.
  if (style.lineHeight !== undefined) css.lineHeight = `${style.lineHeight}px`;

  const lines = style.numberOfLines ?? (style.ellipsize ? 1 : 0);
  if (lines === 1) {
    // `text-overflow` has no effect on a flex container's own text.
    css.display = 'block';
    css.whiteSpace = 'nowrap';
    css.overflow = 'hidden';
    css.textOverflow = style.ellipsize === false ? 'clip' : 'ellipsis';
  } else if (lines > 1) {
    css.display = '-webkit-box';
    css.WebkitBoxOrient = 'vertical';
    css.WebkitLineClamp = lines;
    css.overflow = 'hidden';
    if (style.ellipsize !== false) css.textOverflow = 'ellipsis';
  }

  if (style.display === 'none') css.display = 'none';

  return css;
}
