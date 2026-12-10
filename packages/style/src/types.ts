/** Color with every channel as a float in 0..1 (what Cairo, Skia and WebGL take). */
export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type ColorValue = string | RGBA;

export interface LinearGradient {
  /** CSS convention: 0 = to top, 90 = to right, 180 = to bottom, 270 = to left. */
  angleDeg: number;
  /** Offsets are in 0..1. */
  stops: Array<{ offset: number; color: RGBA }>;
}

export interface BoxShadow {
  offsetX: number;
  offsetY: number;
  blur: number;
  spread: number;
  /** An alpha of 0 means "no shadow" (`shadow-none`). */
  color: RGBA;
}

/** Applied around the box center, in the order translate, rotate, scale. */
export interface TransformStyle {
  translateX?: number | undefined;
  translateY?: number | undefined;
  scale?: number | undefined;
  scaleX?: number | undefined;
  scaleY?: number | undefined;
  rotateDeg?: number | undefined;
}

export type DimensionValue = number | `${number}%` | 'auto';

/**
 * Renderer-neutral style. All lengths are logical pixels.
 *
 * Defaults, for renderers that want parity with `styleToCss`: flex column,
 * flexShrink 0, alignContent flex-start, position relative, border-box,
 * min size 0.
 *
 * Box edges resolve most-specific first:
 * `paddingTop ?? paddingVertical ?? padding` (same for margin),
 * `rowGap ?? gap`, `borderTopWidth ?? borderWidth`,
 * `borderTopLeftRadius ?? borderRadius`.
 *
 * `flex: n` (n > 0) means grow n, shrink 1, basis 0%. `flexGrow`,
 * `flexShrink` and `flexBasis` override the matching part of it.
 */
export interface ShellStyle {
  // Layout (Yoga)
  display?: 'flex' | 'none' | undefined;
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse' | undefined;
  justifyContent?:
    | 'flex-start'
    | 'center'
    | 'flex-end'
    | 'space-between'
    | 'space-around'
    | 'space-evenly';
  alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline' | undefined;
  alignSelf?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch' | undefined;
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse' | undefined;
  flex?: number | undefined;
  flexGrow?: number | undefined;
  flexShrink?: number | undefined;
  flexBasis?: DimensionValue | undefined;
  gap?: number | undefined;
  rowGap?: number | undefined;
  columnGap?: number | undefined;
  width?: DimensionValue | undefined;
  height?: DimensionValue | undefined;
  minWidth?: DimensionValue | undefined;
  minHeight?: DimensionValue | undefined;
  maxWidth?: DimensionValue | undefined;
  maxHeight?: DimensionValue | undefined;
  padding?: number | undefined;
  paddingTop?: number | undefined;
  paddingRight?: number | undefined;
  paddingBottom?: number | undefined;
  paddingLeft?: number | undefined;
  paddingHorizontal?: number | undefined;
  paddingVertical?: number | undefined;
  margin?: DimensionValue | undefined;
  marginTop?: DimensionValue | undefined;
  marginRight?: DimensionValue | undefined;
  marginBottom?: DimensionValue | undefined;
  marginLeft?: DimensionValue | undefined;
  marginHorizontal?: DimensionValue | undefined;
  marginVertical?: DimensionValue | undefined;
  position?: 'relative' | 'absolute' | undefined;
  top?: DimensionValue | undefined;
  right?: DimensionValue | undefined;
  bottom?: DimensionValue | undefined;
  left?: DimensionValue | undefined;
  overflow?: 'visible' | 'hidden' | 'scroll' | undefined;
  aspectRatio?: number | undefined;
  zIndex?: number | undefined;

  // Paint
  backgroundColor?: ColorValue | undefined;
  /** Painted over `backgroundColor`. */
  backgroundGradient?: LinearGradient | undefined;
  /** When unset, borders use the text color. */
  borderColor?: ColorValue | undefined;
  borderWidth?: number | undefined;
  borderTopWidth?: number | undefined;
  borderRightWidth?: number | undefined;
  borderBottomWidth?: number | undefined;
  borderLeftWidth?: number | undefined;
  borderRadius?: number | undefined;
  borderTopLeftRadius?: number | undefined;
  borderTopRightRadius?: number | undefined;
  borderBottomRightRadius?: number | undefined;
  borderBottomLeftRadius?: number | undefined;
  opacity?: number | undefined;
  shadow?: BoxShadow | undefined;
  transform?: TransformStyle | undefined;
  /** Blur radius in pixels (CSS `blur()` argument). */
  backdropBlur?: number | undefined;

  // Typography
  color?: ColorValue | undefined;
  fontSize?: number | undefined;
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold' | number | undefined;
  /** Comma-separated family list (valid for both Pango and CSS). */
  fontFamily?: string | undefined;
  /** Pixels, not a multiplier. */
  lineHeight?: number | undefined;
  /** Pixels. */
  letterSpacing?: number | undefined;
  textAlign?: 'left' | 'center' | 'right' | undefined;
  /** 0 means unlimited. */
  numberOfLines?: number | undefined;
  ellipsize?: boolean | undefined;

  // Interaction
  cursor?: 'default' | 'pointer' | 'text' | undefined;
}
