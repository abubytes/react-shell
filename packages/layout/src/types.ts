export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
  localX: number;
  localY: number;
  /** The unrounded box, as offsets from x/y and its size (Yoga before pixel snapping). */
  exactDx: number;
  exactDy: number;
  exactWidth: number;
  exactHeight: number;
  /**
   * Where Qt would put the box, as offsets from x/y (REACT_SHELL_LAYOUT_CENTER=qt): a centred
   * child at qRound(hcenter(parent) - hcenter(child)) from its parent, any other at its
   * fractional offset. Text is drawn there.
   */
  qtDx: number;
  qtDy: number;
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
  display?: 'flex' | 'none' | 'contents' | undefined;
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse' | undefined;
  justifyContent?:
    | 'flex-start'
    | 'center'
    | 'flex-end'
    | 'space-between'
    | 'space-around'
    | 'space-evenly';
  alignItems?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline' | undefined;
  alignSelf?: 'auto' | 'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline' | undefined;
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse' | undefined;
  flex?: number | undefined;
  flexGrow?: number | undefined;
  flexShrink?: number | undefined;
  flexBasis?: LayoutDimension | undefined;
  gap?: LayoutLength | undefined;
  rowGap?: LayoutLength | undefined;
  columnGap?: LayoutLength | undefined;
  width?: LayoutDimension | undefined;
  height?: LayoutDimension | undefined;
  minWidth?: LayoutDimension | undefined;
  minHeight?: LayoutDimension | undefined;
  maxWidth?: LayoutDimension | undefined;
  maxHeight?: LayoutDimension | undefined;
  padding?: LayoutLength | undefined;
  paddingTop?: LayoutLength | undefined;
  paddingRight?: LayoutLength | undefined;
  paddingBottom?: LayoutLength | undefined;
  paddingLeft?: LayoutLength | undefined;
  paddingHorizontal?: LayoutLength | undefined;
  paddingVertical?: LayoutLength | undefined;
  margin?: LayoutDimension | undefined;
  marginTop?: LayoutDimension | undefined;
  marginRight?: LayoutDimension | undefined;
  marginBottom?: LayoutDimension | undefined;
  marginLeft?: LayoutDimension | undefined;
  marginHorizontal?: LayoutDimension | undefined;
  marginVertical?: LayoutDimension | undefined;
  borderWidth?: number | undefined;
  borderTopWidth?: number | undefined;
  borderRightWidth?: number | undefined;
  borderBottomWidth?: number | undefined;
  borderLeftWidth?: number | undefined;
  position?: 'relative' | 'absolute' | 'static' | undefined;
  top?: LayoutDimension | undefined;
  right?: LayoutDimension | undefined;
  bottom?: LayoutDimension | undefined;
  left?: LayoutDimension | undefined;
  overflow?: 'visible' | 'hidden' | 'scroll' | undefined;
  aspectRatio?: number | undefined;
  zIndex?: number | undefined;
}
