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
  translateX?: number;
  translateY?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotateDeg?: number;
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
  display?: 'flex' | 'none';
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
  justifyContent?:
    | 'flex-start'
    | 'center'
    | 'flex-end'
    | 'space-between'
    | 'space-around'
    | 'space-evenly';
  alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline';
  alignSelf?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch';
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
  flex?: number;
  flexGrow?: number;
  flexShrink?: number;
  flexBasis?: DimensionValue;
  gap?: number;
  rowGap?: number;
  columnGap?: number;
  width?: DimensionValue;
  height?: DimensionValue;
  minWidth?: DimensionValue;
  minHeight?: DimensionValue;
  maxWidth?: DimensionValue;
  maxHeight?: DimensionValue;
  padding?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  margin?: DimensionValue;
  marginTop?: DimensionValue;
  marginRight?: DimensionValue;
  marginBottom?: DimensionValue;
  marginLeft?: DimensionValue;
  marginHorizontal?: DimensionValue;
  marginVertical?: DimensionValue;
  position?: 'relative' | 'absolute';
  top?: DimensionValue;
  right?: DimensionValue;
  bottom?: DimensionValue;
  left?: DimensionValue;
  overflow?: 'visible' | 'hidden' | 'scroll';
  aspectRatio?: number;
  zIndex?: number;

  // Paint
  backgroundColor?: ColorValue;
  /** Painted over `backgroundColor`. */
  backgroundGradient?: LinearGradient;
  /** When unset, borders use the text color. */
  borderColor?: ColorValue;
  borderWidth?: number;
  borderTopWidth?: number;
  borderRightWidth?: number;
  borderBottomWidth?: number;
  borderLeftWidth?: number;
  borderRadius?: number;
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
  borderBottomRightRadius?: number;
  borderBottomLeftRadius?: number;
  opacity?: number;
  shadow?: BoxShadow;
  transform?: TransformStyle;
  /** Blur radius in pixels (CSS `blur()` argument). */
  backdropBlur?: number;

  // Typography
  color?: ColorValue;
  fontSize?: number;
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold' | number;
  /** Comma-separated family list (valid for both Pango and CSS). */
  fontFamily?: string;
  /** Pixels, not a multiplier. */
  lineHeight?: number;
  /** Pixels. */
  letterSpacing?: number;
  textAlign?: 'left' | 'center' | 'right';
  /** 0 means unlimited. */
  numberOfLines?: number;
  ellipsize?: boolean;

  // Interaction
  cursor?: 'default' | 'pointer' | 'text';
}
