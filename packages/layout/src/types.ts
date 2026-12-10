export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
  localX: number;
  localY: number;
}

export type TextMeasureFn = (
  width: number,
  widthMode: 'undefined' | 'exactly' | 'at-most',
  height: number,
  heightMode: 'undefined' | 'exactly' | 'at-most',
) => { width: number; height: number };

export type LayoutLength = number | `${number}%`;
export type LayoutDimension = number | `${number}%` | 'auto';

/**
 * Self-contained Flexbox layout input interface structurally compatible with ShellStyle.
 */
export interface LayoutStyleInput {
  display?: 'flex' | 'none' | 'contents';
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
  justifyContent?:
    | 'flex-start'
    | 'center'
    | 'flex-end'
    | 'space-between'
    | 'space-around'
    | 'space-evenly';
  alignItems?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline';
  alignSelf?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline';
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
  flex?: number;
  flexGrow?: number;
  flexShrink?: number;
  flexBasis?: LayoutDimension;
  gap?: LayoutLength;
  rowGap?: LayoutLength;
  columnGap?: LayoutLength;
  width?: LayoutDimension;
  height?: LayoutDimension;
  minWidth?: LayoutDimension;
  minHeight?: LayoutDimension;
  maxWidth?: LayoutDimension;
  maxHeight?: LayoutDimension;
  padding?: LayoutLength;
  paddingTop?: LayoutLength;
  paddingRight?: LayoutLength;
  paddingBottom?: LayoutLength;
  paddingLeft?: LayoutLength;
  paddingHorizontal?: LayoutLength;
  paddingVertical?: LayoutLength;
  margin?: LayoutDimension;
  marginTop?: LayoutDimension;
  marginRight?: LayoutDimension;
  marginBottom?: LayoutDimension;
  marginLeft?: LayoutDimension;
  marginHorizontal?: LayoutDimension;
  marginVertical?: LayoutDimension;
  borderWidth?: number;
  borderTopWidth?: number;
  borderRightWidth?: number;
  borderBottomWidth?: number;
  borderLeftWidth?: number;
  position?: 'relative' | 'absolute' | 'static';
  top?: LayoutDimension;
  right?: LayoutDimension;
  bottom?: LayoutDimension;
  left?: LayoutDimension;
  overflow?: 'visible' | 'hidden' | 'scroll';
  aspectRatio?: number;
  zIndex?: number;
}
