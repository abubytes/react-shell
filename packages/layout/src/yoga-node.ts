import Yoga, {
  Align,
  Direction,
  Display,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  MeasureMode,
  Overflow,
  PositionType,
  Wrap,
  type Config,
  type Node as YogaNode,
} from 'yoga-layout';
import type { LayoutDimension, LayoutRect, LayoutStyleInput, TextMeasureFn } from './types.ts';

const DISPLAY_MAP = {
  flex: Display.Flex,
  none: Display.None,
  contents: Display.Contents,
} as const;

const FLEX_DIRECTION_MAP = {
  row: FlexDirection.Row,
  column: FlexDirection.Column,
  'row-reverse': FlexDirection.RowReverse,
  'column-reverse': FlexDirection.ColumnReverse,
} as const;

const JUSTIFY_MAP = {
  'flex-start': Justify.FlexStart,
  center: Justify.Center,
  'flex-end': Justify.FlexEnd,
  'space-between': Justify.SpaceBetween,
  'space-around': Justify.SpaceAround,
  'space-evenly': Justify.SpaceEvenly,
} as const;

const ALIGN_MAP = {
  auto: Align.Auto,
  'flex-start': Align.FlexStart,
  center: Align.Center,
  'flex-end': Align.FlexEnd,
  stretch: Align.Stretch,
  baseline: Align.Baseline,
} as const;

const WRAP_MAP = {
  nowrap: Wrap.NoWrap,
  wrap: Wrap.Wrap,
  'wrap-reverse': Wrap.WrapReverse,
} as const;

const POSITION_MAP = {
  static: PositionType.Static,
  relative: PositionType.Relative,
  absolute: PositionType.Absolute,
} as const;

const OVERFLOW_MAP = {
  visible: Overflow.Visible,
  hidden: Overflow.Hidden,
  scroll: Overflow.Scroll,
} as const;

// Yoga runs unrounded; syncLayoutTree snaps to whole pixels exactly as Yoga's own
// roundLayoutResultsToPixelGrid (PixelGrid.cpp) would, and keeps the exact box too.
let exactConfig: Config | null = null;
function getExactConfig(): Config {
  if (!exactConfig) {
    exactConfig = Yoga.Config.create();
    exactConfig.setPointScaleFactor(0);
  }
  return exactConfig;
}
const inexactEquals = (a: number, b: number) => Math.abs(a - b) < 0.0001;
function roundToPixelGrid(value: number, forceCeil: boolean, forceFloor: boolean): number {
  let fractial = value % 1;
  if (fractial < 0) fractial += 1;
  if (inexactEquals(fractial, 0)) return Math.fround(value - fractial);
  if (inexactEquals(fractial, 1)) return Math.fround(value - fractial + 1);
  if (forceCeil) return Math.fround(value - fractial + 1);
  if (forceFloor) return Math.fround(value - fractial);
  return Math.fround(value - fractial + (fractial > 0.5 || inexactEquals(fractial, 0.5) ? 1 : 0));
}

// Shared default Yoga node used to reset style fields without touching parent/children/measureFunc.
let defaultYogaNode: YogaNode | null = null;
function getDefaultYogaNode(): YogaNode {
  if (!defaultYogaNode) {
    defaultYogaNode = Yoga.Node.create();
  }
  return defaultYogaNode;
}

function mapMeasureMode(mode: MeasureMode): 'undefined' | 'exactly' | 'at-most' {
  switch (mode) {
    case MeasureMode.Exactly:
      return 'exactly';
    case MeasureMode.AtMost:
      return 'at-most';
    case MeasureMode.Undefined:
    default:
      return 'undefined';
  }
}

function sanitizeNumber(value: number): number {
  return Number.isNaN(value) ? 0 : value;
}

function isPointOrPercent(value: LayoutDimension | undefined): value is number | `${number}%` {
  return value !== undefined && value !== 'auto';
}

function applyPosition(yn: YogaNode, edge: Edge, value: LayoutDimension | undefined): void {
  if (value === undefined) return;
  if (value === 'auto') {
    yn.setPositionAuto(edge);
  } else {
    yn.setPosition(edge, value);
  }
}

function isBoldWeight(fontWeight?: string | number): boolean {
  if (typeof fontWeight === 'number') {
    return fontWeight >= 600;
  }
  if (typeof fontWeight === 'string') {
    const normalized = fontWeight.trim().toLowerCase();
    if (normalized === 'bold' || normalized === 'bolder') {
      return true;
    }
    const parsed = Number(normalized);
    return !Number.isNaN(parsed) && parsed >= 600;
  }
  return false;
}

/**
 * Deterministic fallback text measurement for unit tests and non-Pango environments.
 * Respects explicit newlines and word wrapping at `maxWidth`.
 */
export function defaultTextMeasure(
  text: string,
  fontSize: number,
  maxWidth: number,
  lineHeight?: number,
  fontWeight?: string | number,
): { width: number; height: number } {
  if (!text || fontSize <= 0) {
    return { width: 0, height: 0 };
  }

  const effectiveLineHeight =
    lineHeight !== undefined && Number.isFinite(lineHeight) && lineHeight > 0
      ? lineHeight
      : Math.ceil(fontSize * 1.25);
  const charWidth = fontSize * (isBoldWeight(fontWeight) ? 0.6 : 0.55);
  const hasMaxWidth = Number.isFinite(maxWidth) && maxWidth >= 0;

  const paragraphs = text.split('\n');
  let maxLineWidth = 0;
  let totalLines = 0;

  if (!hasMaxWidth) {
    for (let i = 0; i < paragraphs.length; i++) {
      const lineWidth = paragraphs[i]!.length * charWidth;
      if (lineWidth > maxLineWidth) {
        maxLineWidth = lineWidth;
      }
      totalLines++;
    }
    return {
      width: Math.ceil(maxLineWidth),
      height: Math.ceil(totalLines * effectiveLineHeight),
    };
  }

  const charsPerLine = Math.max(1, Math.floor(maxWidth / charWidth));

  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p]!;
    if (para.length === 0) {
      totalLines++;
      continue;
    }

    const words = para.split(' ');
    let currentWidth = 0;

    for (let w = 0; w < words.length; w++) {
      const word = words[w]!;
      const wordWidth = word.length * charWidth;

      if (currentWidth === 0) {
        if (wordWidth <= maxWidth) {
          currentWidth = wordWidth;
        } else {
          // Break oversized word across lines.
          const chunks = Math.ceil(word.length / charsPerLine);
          for (let c = 0; c < chunks - 1; c++) {
            const chunkWidth = charsPerLine * charWidth;
            if (chunkWidth > maxLineWidth) maxLineWidth = chunkWidth;
            totalLines++;
          }
          const remainder = word.length % charsPerLine || charsPerLine;
          currentWidth = remainder * charWidth;
        }
      } else {
        const candidateWidth = currentWidth + charWidth + wordWidth;
        if (candidateWidth <= maxWidth) {
          currentWidth = candidateWidth;
        } else {
          if (currentWidth > maxLineWidth) maxLineWidth = currentWidth;
          totalLines++;

          if (wordWidth <= maxWidth) {
            currentWidth = wordWidth;
          } else {
            const chunks = Math.ceil(word.length / charsPerLine);
            for (let c = 0; c < chunks - 1; c++) {
              const chunkWidth = charsPerLine * charWidth;
              if (chunkWidth > maxLineWidth) maxLineWidth = chunkWidth;
              totalLines++;
            }
            const remainder = word.length % charsPerLine || charsPerLine;
            currentWidth = remainder * charWidth;
          }
        }
      }
    }

    if (currentWidth > maxLineWidth) maxLineWidth = currentWidth;
    totalLines++;
  }

  return {
    width: Math.ceil(maxLineWidth),
    height: Math.ceil(totalLines * effectiveLineHeight),
  };
}

/**
 * REACT_SHELL_LAYOUT_CENTER=qt: a centred child sits where Qt's anchors.centerIn puts it,
 * qRound(hcenter(parent) - hcenter(child)), an odd size keeping its centre on a pixel
 * (alignWhenCentered). Yoga rounds the half pixel the other way (up, or down for text).
 */
let textRoundAxes: string | undefined;
const textRound = () => (textRoundAxes ??= process.env.REACT_SHELL_TEXT_ROUND ?? '');
let qtCenteringOn: boolean | undefined;
const qtCentering = () => (qtCenteringOn ??= process.env.REACT_SHELL_LAYOUT_CENTER === 'qt');
const qtHalf = (v: number) => (Math.trunc(v) % 2 ? (v + 1) / 2 : v / 2);
const qRound = (v: number) => (v >= 0 ? Math.trunc(v + 0.5) : Math.trunc(v - 0.5));

function qtCentredAxes(parent: YogaNode, child: YogaNode): [x: boolean, y: boolean] {
  if (child.getPositionType() === PositionType.Absolute) return [false, false];
  const dir = parent.getFlexDirection();
  const row = dir === FlexDirection.Row || dir === FlexDirection.RowReverse;
  const self = child.getAlignSelf();
  const cross = (self === Align.Auto ? parent.getAlignItems() : self) === Align.Center;
  let main = false;
  if (parent.getJustifyContent() === Justify.Center) {
    let inFlow = 0;
    for (let i = 0; i < parent.getChildCount(); i++) {
      const c = parent.getChild(i);
      if (c.getPositionType() !== PositionType.Absolute && c.getDisplay() !== Display.None) inFlow++;
    }
    main = inFlow === 1;
  }
  const [x, y] = row ? [main, cross] : [cross, main];
  const free = (a: Edge, b: Edge) => child.getComputedMargin(a) === 0 && child.getComputedMargin(b) === 0;
  return [x && free(Edge.Left, Edge.Right), y && free(Edge.Top, Edge.Bottom)];
}

function qtCentre(parent: YogaNode, start: Edge, end: Edge, parentSize: number, size: number, yoga: number, exact = false): number {
  const lead = parent.getComputedPadding(start) + parent.getComputedBorder(start);
  const inner = parentSize - lead - parent.getComputedPadding(end) - parent.getComputedBorder(end);
  const qt = lead + qRound(qtHalf(inner) - qtHalf(size));
  return Math.abs(qt - yoga) <= (exact ? 1.5 : 1) ? qt : yoga;
}

export class LayoutNode<TData = unknown> {
  readonly id: string;
  data: TData;
  parent: LayoutNode<TData> | null = null;
  children: LayoutNode<TData>[] = [];
  layout: LayoutRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    localX: 0,
    localY: 0,
    exactDx: 0,
    exactDy: 0,
    exactWidth: 0,
    exactHeight: 0,
    qtDx: 0,
    qtDy: 0,
  };
  zIndex = 0;
  overflowHidden = false;
  isVisible = true;

  private readonly yogaNode: YogaNode;
  private hasAppliedStyle = false;
  /** Yoga treats a node with a measure function as text when snapping it to pixels. */
  private measured = false;
  private disposed = false;

  constructor(id = '', data: TData = undefined as TData, config?: Config) {
    this.id = id;
    this.data = data;
    this.yogaNode = Yoga.Node.createWithConfig(config ?? getExactConfig());
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  applyStyle(style: LayoutStyleInput): void {
    if (this.disposed) return;

    if (this.hasAppliedStyle) {
      this.yogaNode.copyStyle(getDefaultYogaNode());
    }
    this.hasAppliedStyle = true;

    const yn = this.yogaNode;

    this.zIndex = style.zIndex ?? 0;
    this.overflowHidden = style.overflow === 'hidden' || style.overflow === 'scroll';
    this.isVisible = style.display !== 'none';

    if (style.display !== undefined) yn.setDisplay(DISPLAY_MAP[style.display]);
    if (style.flexDirection !== undefined) {
      yn.setFlexDirection(FLEX_DIRECTION_MAP[style.flexDirection]);
    }
    if (style.justifyContent !== undefined) {
      yn.setJustifyContent(JUSTIFY_MAP[style.justifyContent]);
    }
    if (style.alignItems !== undefined) yn.setAlignItems(ALIGN_MAP[style.alignItems]);
    if (style.alignSelf !== undefined) yn.setAlignSelf(ALIGN_MAP[style.alignSelf]);
    if (style.flexWrap !== undefined) yn.setFlexWrap(WRAP_MAP[style.flexWrap]);

    if (style.flex !== undefined) yn.setFlex(style.flex);
    if (style.flexGrow !== undefined) yn.setFlexGrow(style.flexGrow);
    if (style.flexShrink !== undefined) yn.setFlexShrink(style.flexShrink);
    if (style.flexBasis !== undefined) yn.setFlexBasis(style.flexBasis);

    if (style.gap !== undefined) yn.setGap(Gutter.All, style.gap);
    if (style.rowGap !== undefined) yn.setGap(Gutter.Row, style.rowGap);
    if (style.columnGap !== undefined) yn.setGap(Gutter.Column, style.columnGap);

    if (style.width !== undefined) yn.setWidth(style.width);
    if (style.height !== undefined) yn.setHeight(style.height);
    if (isPointOrPercent(style.minWidth)) yn.setMinWidth(style.minWidth);
    if (isPointOrPercent(style.minHeight)) yn.setMinHeight(style.minHeight);
    if (isPointOrPercent(style.maxWidth)) yn.setMaxWidth(style.maxWidth);
    if (isPointOrPercent(style.maxHeight)) yn.setMaxHeight(style.maxHeight);

    if (style.padding !== undefined) yn.setPadding(Edge.All, style.padding);
    if (style.paddingHorizontal !== undefined) {
      yn.setPadding(Edge.Horizontal, style.paddingHorizontal);
    }
    if (style.paddingVertical !== undefined) {
      yn.setPadding(Edge.Vertical, style.paddingVertical);
    }
    if (style.paddingTop !== undefined) yn.setPadding(Edge.Top, style.paddingTop);
    if (style.paddingRight !== undefined) yn.setPadding(Edge.Right, style.paddingRight);
    if (style.paddingBottom !== undefined) yn.setPadding(Edge.Bottom, style.paddingBottom);
    if (style.paddingLeft !== undefined) yn.setPadding(Edge.Left, style.paddingLeft);

    if (style.margin !== undefined) yn.setMargin(Edge.All, style.margin);
    if (style.marginHorizontal !== undefined) {
      yn.setMargin(Edge.Horizontal, style.marginHorizontal);
    }
    if (style.marginVertical !== undefined) {
      yn.setMargin(Edge.Vertical, style.marginVertical);
    }
    if (style.marginTop !== undefined) yn.setMargin(Edge.Top, style.marginTop);
    if (style.marginRight !== undefined) yn.setMargin(Edge.Right, style.marginRight);
    if (style.marginBottom !== undefined) yn.setMargin(Edge.Bottom, style.marginBottom);
    if (style.marginLeft !== undefined) yn.setMargin(Edge.Left, style.marginLeft);

    if (style.borderWidth !== undefined) yn.setBorder(Edge.All, style.borderWidth);
    if (style.borderTopWidth !== undefined) yn.setBorder(Edge.Top, style.borderTopWidth);
    if (style.borderRightWidth !== undefined) yn.setBorder(Edge.Right, style.borderRightWidth);
    if (style.borderBottomWidth !== undefined) yn.setBorder(Edge.Bottom, style.borderBottomWidth);
    if (style.borderLeftWidth !== undefined) yn.setBorder(Edge.Left, style.borderLeftWidth);

    if (style.position !== undefined) yn.setPositionType(POSITION_MAP[style.position]);
    applyPosition(yn, Edge.Top, style.top);
    applyPosition(yn, Edge.Right, style.right);
    applyPosition(yn, Edge.Bottom, style.bottom);
    applyPosition(yn, Edge.Left, style.left);

    if (style.overflow !== undefined) yn.setOverflow(OVERFLOW_MAP[style.overflow]);
    if (style.aspectRatio !== undefined) yn.setAspectRatio(style.aspectRatio);
  }

  setMeasureFunc(fn: TextMeasureFn | null): void {
    if (this.disposed) return;

    this.measured = !!fn;
    if (!fn) {
      this.yogaNode.setMeasureFunc(null);
      return;
    }

    this.yogaNode.setMeasureFunc((width, widthMode, height, heightMode) =>
      fn(width, mapMeasureMode(widthMode), height, mapMeasureMode(heightMode)),
    );
  }

  markDirty(): void {
    if (this.disposed) return;
    this.yogaNode.markDirty();
  }

  appendChild(child: LayoutNode<TData>): void {
    if (this.disposed || child.disposed) return;

    if (child.parent) {
      child.parent.removeChild(child);
    }

    const index = this.children.length;
    this.children.push(child);
    child.parent = this;
    this.yogaNode.insertChild(child.yogaNode, index);
  }

  insertBefore(child: LayoutNode<TData>, before: LayoutNode<TData>): void {
    if (this.disposed || child.disposed || child === before) return;

    if (child.parent) {
      child.parent.removeChild(child);
    }

    const index = this.children.indexOf(before);
    if (index === -1) {
      throw new Error(
        `Cannot insertBefore: reference node "${before.id}" is not a child of "${this.id}"`,
      );
    }

    this.children.splice(index, 0, child);
    child.parent = this;
    this.yogaNode.insertChild(child.yogaNode, index);
  }

  removeChild(child: LayoutNode<TData>): void {
    const index = this.children.indexOf(child);
    if (index === -1) return;

    this.children.splice(index, 1);
    child.parent = null;

    if (!this.disposed && !child.disposed) {
      this.yogaNode.removeChild(child.yogaNode);
    }
  }

  computeLayout(availableWidth: number, availableHeight: number): void {
    if (this.disposed) return;

    const widthArg = Number.isFinite(availableWidth) ? availableWidth : undefined;
    const heightArg = Number.isFinite(availableHeight) ? availableHeight : undefined;
    this.yogaNode.calculateLayout(widthArg, heightArg, Direction.LTR);

    const p = this.parent?.layout;
    const baseX = p ? p.x : 0;
    const baseY = p ? p.y : 0;
    this.syncLayoutTree(baseX, baseY, 0, 0, baseX, baseY, p ? p.x + p.qtDx : 0, p ? p.y + p.qtDy : 0);
  }

  /**
   * parentAbs*: where the parent's snapped box is; exactParent*: where Yoga put it
   * unrounded, absolute from the root of the pass (what Yoga snaps against).
   */
  private syncLayoutTree(
    parentAbsX: number,
    parentAbsY: number,
    exactParentX: number,
    exactParentY: number,
    exactBaseX: number,
    exactBaseY: number,
    qtParentX: number,
    qtParentY: number,
  ): void {
    const yn = this.yogaNode;
    const left = sanitizeNumber(yn.getComputedLeft());
    const top = sanitizeNumber(yn.getComputedTop());
    const exactWidth = sanitizeNumber(yn.getComputedWidth());
    const exactHeight = sanitizeNumber(yn.getComputedHeight());
    const absLeft = exactParentX + left;
    const absTop = exactParentY + top;
    const text = this.measured;
    const fracW = !inexactEquals(Math.round(exactWidth), exactWidth);
    const fracH = !inexactEquals(Math.round(exactHeight), exactHeight);
    // Yoga floors a measured box; REACT_SHELL_TEXT_ROUND rounds it (x, y or xy), as Qt's
    // layouts snap their items to the nearest pixel.
    let localX = roundToPixelGrid(left, false, text && !textRound().includes('x'));
    let localY = roundToPixelGrid(top, false, text && !textRound().includes('y'));
    const width =
      roundToPixelGrid(absLeft + exactWidth, text && fracW, text && !fracW) - roundToPixelGrid(absLeft, false, text);
    const height =
      roundToPixelGrid(absTop + exactHeight, text && fracH, text && !fracH) - roundToPixelGrid(absTop, false, text);
    let qtLocalX = left;
    let qtLocalY = top;
    if (qtCentering() && this.parent) {
      const p = this.parent;
      const [cx, cy] = qtCentredAxes(p.yogaNode, yn);
      if (cx) {
        localX = qtCentre(p.yogaNode, Edge.Left, Edge.Right, p.layout.width, width, localX);
        qtLocalX = qtCentre(p.yogaNode, Edge.Left, Edge.Right, p.layout.exactWidth, exactWidth, left, true);
      }
      if (cy) {
        localY = qtCentre(p.yogaNode, Edge.Top, Edge.Bottom, p.layout.height, height, localY);
        qtLocalY = qtCentre(p.yogaNode, Edge.Top, Edge.Bottom, p.layout.exactHeight, exactHeight, top, true);
      }
    }
    const x = parentAbsX + localX;
    const y = parentAbsY + localY;

    this.layout.x = x;
    this.layout.y = y;
    this.layout.width = width;
    this.layout.height = height;
    this.layout.localX = localX;
    this.layout.localY = localY;
    // exactBase: the root's snapped origin, so the exact box sits in the same space as x/y.
    this.layout.exactDx = exactBaseX + absLeft - x;
    this.layout.exactDy = exactBaseY + absTop - y;
    this.layout.exactWidth = exactWidth;
    this.layout.exactHeight = exactHeight;
    const qtX = qtParentX + qtLocalX;
    const qtY = qtParentY + qtLocalY;
    this.layout.qtDx = qtX - x;
    this.layout.qtDy = qtY - y;

    for (let i = 0; i < this.children.length; i++) {
      this.children[i]!.syncLayoutTree(x, y, absLeft, absTop, exactBaseX, exactBaseY, qtX, qtY);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.parent) {
      const parent = this.parent;
      const idx = parent.children.indexOf(this);
      if (idx !== -1) {
        parent.children.splice(idx, 1);
      }
      this.parent = null;
      if (!parent.disposed) {
        parent.yogaNode.removeChild(this.yogaNode);
      }
    }

    // Detach any remaining children so they don't keep stale owner/parent pointers.
    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i]!;
      child.parent = null;
      if (!child.disposed) {
        this.yogaNode.removeChild(child.yogaNode);
      }
    }
    this.children.length = 0;

    this.yogaNode.unsetMeasureFunc();
    this.yogaNode.free();
  }

  disposeRecursive(): void {
    if (this.disposed) return;

    if (this.parent) {
      this.parent.removeChild(this);
    }

    while (this.children.length > 0) {
      const child = this.children[this.children.length - 1]!;
      child.disposeRecursive();
    }

    this.dispose();
  }
}
