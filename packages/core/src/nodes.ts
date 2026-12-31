import { isAnimatedStyle } from '@react-shell/animation';
import { defaultTextMeasure, LayoutNode } from '@react-shell/layout';
import { hasVariants, mergeStyles, usesFlag, type ShellStyle, type TransformStyle, type VariantState } from '@react-shell/style';
import { union } from './geometry.ts';
import type { AnimatedStyleProp, FontSpec, MeasureImage, MeasureText, PaintLayer, Rect, TextLayoutOptions } from './types.ts';

export type ShellNodeType = 'root' | 'surface' | 'view' | 'text' | 'icon' | 'image';

export const DEFAULT_FONT_FAMILY = 'IBM Plex Sans, Noto Sans, Ubuntu Sans, sans-serif';
export const DEFAULT_FONT_SIZE = 14;
export const DEFAULT_ICON_SIZE = 20;

/** Style keys whose change requires a new Yoga pass. Everything else only repaints. */
const LAYOUT_KEYS: ReadonlyArray<keyof ShellStyle> = [
  'display', 'flexDirection', 'justifyContent', 'alignItems', 'alignSelf', 'flexWrap',
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'gap', 'rowGap', 'columnGap',
  'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
  'padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'paddingHorizontal', 'paddingVertical',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginHorizontal', 'marginVertical',
  'position', 'top', 'right', 'bottom', 'left', 'overflow', 'aspectRatio', 'zIndex',
  'borderWidth', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'fontSize', 'fontWeight', 'fontFamily', 'lineHeight', 'letterSpacing', 'numberOfLines', 'ellipsize',
];

const LAYOUT_KEY_SET: ReadonlySet<string> = new Set(LAYOUT_KEYS);

/** Props besides style that change what is drawn. */
const PAINT_PROPS = ['name', 'color', 'size', 'caretIndex', 'caretHidden', 'caretColor', 'caretWidth', 'src', 'fit'];

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function styleChange(a: Record<string, any>, b: Record<string, any>): 'none' | 'paint' | 'layout' {
  let result: 'none' | 'paint' = 'none';
  for (const key in a) {
    if (sameValue(a[key], b[key])) continue;
    if (LAYOUT_KEY_SET.has(key)) return 'layout';
    result = 'paint';
  }
  for (const key in b) {
    if (key in a) continue;
    if (LAYOUT_KEY_SET.has(key)) return 'layout';
    result = 'paint';
  }
  return result;
}

// ---------------------------------------------------------------- text measurement

const fallbackMeasure: MeasureText = (text, font, options) => {
  const lineHeight = font.lineHeight || Math.ceil(font.size * 1.25);
  const size = defaultTextMeasure(text, font.size, options.maxWidth ?? Infinity, lineHeight, font.weight);
  if (options.maxLines > 0) size.height = Math.min(size.height, options.maxLines * lineHeight);
  return size;
};

let textMeasurer: MeasureText = fallbackMeasure;

/** Installs the text measurer used by layout (Pango on Wayland). `null` restores the estimate. */
export function setTextMeasurer(measure: MeasureText | null): void {
  textMeasurer = measure ?? fallbackMeasure;
}

/** REACT_SHELL_TEXT_METRICS=qt: text is laid out as Qt Quick's Text (see ShellNode.qtWidth). */
let qtMetrics: boolean | undefined;
export function qtTextMetrics(): boolean {
  return (qtMetrics ??= process.env.REACT_SHELL_TEXT_METRICS === 'qt');
}

export function measureText(text: string, font: FontSpec, options: TextLayoutOptions): { width: number; height: number; exactWidth?: number; exactShift?: number } {
  return textMeasurer(text, font, options);
}

let imageMeasurer: MeasureImage | null = null;

/** Installs what tells the natural size of pictures. With `null`, all are taken to exist, at no size. */
export function setImageMeasurer(measure: MeasureImage | null): void {
  imageMeasurer = measure;
}

export function measureImage(src: string): { width: number; height: number } | null {
  return imageMeasurer ? imageMeasurer(src) : { width: 0, height: 0 };
}

const WEIGHTS: Record<string, number> = { normal: 400, medium: 500, semibold: 600, bold: 700 };

export function numericWeight(weight: ShellStyle['fontWeight']): number {
  if (typeof weight === 'number') return weight;
  return weight ? (WEIGHTS[weight] ?? 400) : 400;
}

// ---------------------------------------------------------------- animated values

const TRANSFORM_KEYS = ['translateX', 'translateY', 'scale', 'scaleX', 'scaleY', 'rotateDeg'] as const;

const NUMERIC_KEYS = new Set<string>([
  ...LAYOUT_KEYS.filter((k) => !['display', 'flexDirection', 'justifyContent', 'alignItems', 'alignSelf', 'flexWrap', 'position', 'overflow', 'fontWeight', 'fontFamily', 'ellipsize'].includes(k)),
  'opacity', 'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius', 'backdropBlur',
]);

/** Parses the CSS `transform` strings that animated styles may return. */
export function parseTransformString(value: string): TransformStyle {
  const result: TransformStyle = {};
  for (const match of value.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const name = match[1]!;
    const args = match[2]!.split(',').map((a) => a.trim());
    const nums = args.map((a) => parseFloat(a));
    const first = nums[0];
    if (first === undefined || Number.isNaN(first)) continue;
    if (name === 'translateX') result.translateX = first;
    else if (name === 'translateY') result.translateY = first;
    else if (name === 'translate' || name === 'translate3d') {
      result.translateX = first;
      result.translateY = nums[1] || 0;
    } else if (name === 'scale') {
      if (nums.length > 1) {
        result.scaleX = first;
        result.scaleY = nums[1];
      } else result.scale = first;
    } else if (name === 'scaleX') result.scaleX = first;
    else if (name === 'scaleY') result.scaleY = first;
    else if (name === 'rotate' || name === 'rotateZ') {
      const arg = args[0]!;
      result.rotateDeg = arg.endsWith('rad') ? (first * 180) / Math.PI : arg.endsWith('turn') ? first * 360 : first;
    }
  }
  return result;
}

/** Turns whatever an animated style produced into `ShellStyle` overrides. */
export function normalizeAnimatedValues(values: object | null | undefined): Partial<ShellStyle> {
  const out: Record<string, unknown> = {};
  let transform: TransformStyle | undefined;
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value === undefined || value === null) continue;
    if (key === 'transform') {
      transform = { ...transform, ...(typeof value === 'string' ? parseTransformString(value) : (value as TransformStyle)) };
    } else if ((TRANSFORM_KEYS as readonly string[]).includes(key) || key === 'rotate') {
      transform = { ...transform, [key === 'rotate' ? 'rotateDeg' : key]: parseFloat(String(value)) };
    } else if (typeof value === 'string' && NUMERIC_KEYS.has(key) && /^-?(\d+(\.\d+)?|\.\d+)(px)?$/.test(value)) {
      out[key] = parseFloat(value);
    } else {
      out[key] = value;
    }
  }
  if (transform) out.transform = transform;
  return out as Partial<ShellStyle>;
}

/** Yoga reads `flex: n` differently from `ShellStyle`, so expand it first. */
function toLayoutStyle(style: ShellStyle): ShellStyle {
  if (style.flex === undefined || style.flex <= 0) return style;
  const { flex, ...rest } = style;
  return {
    ...rest,
    flexGrow: style.flexGrow ?? flex,
    flexShrink: style.flexShrink ?? 1,
    flexBasis: style.flexBasis ?? '0%',
  };
}

// ---------------------------------------------------------------- nodes

export interface ResolvedTextStyle {
  font: FontSpec;
  color: ShellStyle['color'];
  align: 'left' | 'center' | 'right';
}

type WidthMode = 'undefined' | 'exactly' | 'at-most';

let nextNodeId = 1;

export class ShellNode {
  readonly nodeId = nextNodeId++;
  readonly type: ShellNodeType;
  /** A bare string child, as opposed to a `<Text>` element. */
  readonly isRawText: boolean;
  readonly layoutNode: LayoutNode<ShellNode>;
  props: Record<string, any> = {};
  computedStyle: ShellStyle = {};
  animatedOverrides: Partial<ShellStyle> = {};
  textContent = '';
  /** REACT_SHELL_TEXT_AA=qt: what this text last drew, and whether Qt would now draw it gray. */
  qtTextDrawn: string | undefined;
  qtTextGray = false;
  parent: ShellNode | null = null;
  children: ShellNode[] = [];
  /** Set by Suspense/Activity while the subtree is hidden. */
  hidden = false;
  disposed = false;

  /** Only meaningful on `surface` nodes. */
  needsLayout = true;
  needsPaint = true;
  /** Area left behind by removed children. Only on `surface` and layered nodes. */
  staleArea: Rect | null = null;

  /** Must be redrawn, with everything inside it. Cleared by `collectDamage`. */
  paintDirty = true;
  /** This node or one inside it changed. Cleared by `collectDamage`. */
  treeDirty = true;
  /** Laid out since the last `collectDamage`. Only on `surface` nodes. */
  moved = true;
  /** What this node alone / its whole subtree covered when last painted, in surface pixels. */
  ownBounds: Rect | null = null;
  /** Height of the text as last measured. */
  inkHeight = 0;
  bounds: Rect | null = null;

  /**
   * Drawn into a picture of its own, which is then moved and faded as a whole. While it is, the
   * bounds of nodes inside (but not its own) are relative to it, untransformed.
   */
  layered = false;
  layer: PaintLayer | null = null;
  /** The area the layer shows. */
  layerBounds: Rect | null = null;
  /** Areas of the layer to redraw. */
  layerDamage: Rect[] = [];
  /** Only moved or faded: what is in the layer stays. */
  layerMoved = false;
  /** Where in the surface, or the layer around it, its corner is. */
  layerOrigin = { x: 0, y: 0 };
  /** The layered nodes on a `surface`. */
  readonly layers = new Set<ShellNode>();
  /** Has come to rest, and so is drawn crisply, without a layer. */
  settled = false;

  scrollX = 0;
  scrollY = 0;
  maxScrollX = 0;
  maxScrollY = 0;

  /** Set on the container root by whoever renders it. */
  onInvalidate: (() => void) | null = null;
  /** The same, for moving the keyboard focus. */
  onFocus: ((node: ShellNode | null) => void) | null = null;

  private interaction = { hovered: false, pressed: false, focused: false };

  private effective: ShellStyle | null = null;
  private unsubscribe: (() => void) | null = null;
  private subscribed: AnimatedStyleProp | null = null;
  private textKey = '';
  /** What Yoga was told about the size of `measuredText`. */
  private measured = new Map<string, { width: number; widthMode: WidthMode; size: { width: number; height: number } }>();
  private measuredText = '';
  private hasMeasure = false;
  private initialized = false;

  constructor(type: ShellNodeType, props: Record<string, any> = {}, isRawText = false) {
    this.type = type;
    this.isRawText = isRawText;
    this.layoutNode = new LayoutNode<ShellNode>(`${type}-${this.nodeId}`, this);
    if (type === 'text') {
      this.layoutNode.setMeasureFunc((width, widthMode) => this.measure(width, widthMode));
      this.hasMeasure = true;
    }
    this.setProps(props);
  }

  /** `computedStyle` with animation overrides applied. */
  get style(): ShellStyle {
    if (!this.effective) {
      const merged = mergeStyles(undefined, [this.computedStyle, this.animatedOverrides]);
      if (this.hidden) merged.display = 'none';
      this.effective = merged;
    }
    return this.effective;
  }

  setProps(props: Record<string, any>): void {
    const previousProps = this.props;
    const previousHandle = previousProps.animatedStyle;
    const previousStyle = this.computedStyle;
    const previousText = this.textContent;
    this.props = props;
    this.computedStyle = mergeStyles(props.className, props.style, this.variantState());

    if (this.type === 'icon') {
      const size = props.size ?? DEFAULT_ICON_SIZE;
      this.computedStyle.width ??= size;
      this.computedStyle.height ??= size;
    }
    if (this.type === 'image') this.sizeImage();
    if (this.type === 'text') {
      if (props.numberOfLines !== undefined) this.computedStyle.numberOfLines = props.numberOfLines;
      if (props.ellipsize !== undefined) this.computedStyle.ellipsize = props.ellipsize;
      const { children } = props;
      if (typeof children === 'string' || typeof children === 'number') this.textContent = (props.markup ? '\u0001' : '') + String(children);
      else if (this.children.length === 0 && !this.isRawText) this.textContent = '';
    }

    const handle = props.animatedStyle;
    if (handle !== previousHandle) {
      this.animatedOverrides = isAnimatedStyle(handle)
        ? normalizeAnimatedValues((handle as AnimatedStyleProp).evaluate() as object)
        : {};
      if (this.unsubscribe) this.subscribeAnimation();
    }

    const change = this.initialized ? styleChange(previousStyle, this.computedStyle) : 'layout';
    this.initialized = true;
    const textChanged = previousText !== this.textContent;
    if (change === 'layout' || handle !== previousHandle) {
      this.effective = null;
      this.applyLayoutStyle();
      this.markDirty(true);
    } else if (change === 'paint' || textChanged || PAINT_PROPS.some((k) => previousProps[k] !== props[k])) {
      this.effective = null;
      this.markDirty(textChanged && !this.keepsSize());
    }
    if (textChanged) this.parent?.refreshText();
  }

  /** What `hover:`, `data-[x]:` and other variants in the classes are tested against. */
  private variantState(): VariantState | undefined {
    const { props } = this;
    if (!hasVariants(props.className)) return undefined;
    const attributes: Record<string, string> = {};
    for (const key in props) {
      if (!key.startsWith('data-') && !key.startsWith('aria-')) continue;
      if (props[key] !== undefined && props[key] !== null) attributes[key] = String(props[key]);
    }
    return { ...this.interaction, disabled: Boolean(props.disabled), attributes };
  }

  /** Tells the node that it is hovered, pressed or focused, which its classes may depend on. */
  setInteraction(flag: 'hovered' | 'pressed' | 'focused', value: boolean): void {
    if (this.interaction[flag] === value) return;
    this.interaction[flag] = value;
    if (!this.disposed && usesFlag(this.props.className, flag)) this.setProps(this.props);
  }

  /** Gives this node the keyboard focus, if its surface is on screen. The surface needs to have it too. */
  focus(): void {
    this.root.onFocus?.(this);
  }

  /** Takes the keyboard focus from this node. */
  blur(): void {
    if (this.interaction.focused) this.root.onFocus?.(null);
  }

  private get root(): ShellNode {
    let node: ShellNode = this;
    while (node.parent) node = node.parent;
    return node;
  }

  /** Where nothing says how big a picture is, it has its natural size or shape. */
  private sizeImage(): void {
    const { props, computedStyle: style } = this;
    style.width ??= props.width;
    style.height ??= props.height;
    if ((style.width !== undefined && style.height !== undefined) || !props.src) return;
    const size = measureImage(props.src);
    if (!size || !size.width || !size.height) return;
    if (style.width === undefined && style.height === undefined) {
      style.width = size.width;
      style.height = size.height;
    } else {
      style.aspectRatio ??= size.width / size.height;
    }
  }

  /** Connects `props.animatedStyle`. Updates mutate this node directly; React is not involved. */
  subscribeAnimation(): void {
    const handle = this.props.animatedStyle as AnimatedStyleProp | undefined;
    if (this.unsubscribe && this.subscribed === handle) return;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.subscribed = null;
    if (this.disposed || !isAnimatedStyle(handle)) return;
    this.subscribed = handle as AnimatedStyleProp;
    this.unsubscribe = this.subscribed.subscribe((values: object) => this.applyAnimatedValues(values));
    // The value may have moved between render and commit.
    this.applyAnimatedValues(this.subscribed.evaluate() as object);
  }

  applyAnimatedValues(values: object): void {
    if (this.disposed) return;
    const previous = this.animatedOverrides as Record<string, unknown>;
    const next = normalizeAnimatedValues(values) as Record<string, unknown>;
    let changed = false;
    let layoutChanged = false;
    let onlyMoved = this.layered;
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
      const a = previous[key];
      const b = next[key];
      if (a === b) continue;
      if (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b)) continue;
      changed = true;
      if (LAYOUT_KEY_SET.has(key)) layoutChanged = true;
      if (key !== 'opacity' && key !== 'transform') onlyMoved = false;
    }
    if (!changed) return;
    this.settled = false;
    if (onlyMoved) this.layerMoved = true;
    this.animatedOverrides = next as Partial<ShellStyle>;
    this.effective = null;
    if (layoutChanged) this.applyLayoutStyle();
    this.markDirty(layoutChanged, !onlyMoved);
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.effective = null;
    this.applyLayoutStyle();
    this.markDirty(true);
    this.parent?.refreshText();
  }

  private applyLayoutStyle(): void {
    this.layoutNode.applyStyle(toLayoutStyle(this.style));
  }

  /** Asks for a redraw, after a new layout if `layout`. `paint: false` leaves what this node draws alone. */
  markDirty(layout: boolean, paint = true): void {
    if (paint) this.paintDirty = true;
    let node: ShellNode = this;
    let foundSurface = false;
    for (;;) {
      if (!foundSurface && node.type === 'surface') {
        foundSurface = true;
        node.needsPaint = true;
        if (layout) node.needsLayout = true;
      }
      node.treeDirty = true;
      if (!node.parent) break;
      node = node.parent;
    }
    node.onInvalidate?.();
  }

  // ------------------------------------------------------------ tree

  private takesLayoutChild(child: ShellNode): boolean {
    return (this.type === 'view' || this.type === 'surface') && child.type !== 'surface' && child.type !== 'root';
  }

  appendChild(child: ShellNode): void {
    this.insertChild(child, null);
  }

  insertBefore(child: ShellNode, before: ShellNode): void {
    this.insertChild(child, before);
  }

  private insertChild(child: ShellNode, before: ShellNode | null): void {
    if (child.parent) child.parent.detachChild(child);
    let index = before ? this.children.indexOf(before) : -1;
    if (index === -1) index = this.children.length;
    this.children.splice(index, 0, child);
    child.parent = this;

    if (this.takesLayoutChild(child)) {
      const next = this.children.slice(index + 1).find((c) => this.takesLayoutChild(c));
      if (next) this.layoutNode.insertBefore(child.layoutNode, next.layoutNode);
      else this.layoutNode.appendChild(child.layoutNode);
    }
    this.refreshText();
    child.markDirty(true);
  }

  private detachChild(child: ShellNode): void {
    const index = this.children.indexOf(child);
    if (index === -1) return;
    this.children.splice(index, 1);
    child.parent = null;
    if (child.bounds && child.type !== 'surface') {
      // The bounds are relative to that.
      let owner: ShellNode | null = this;
      while (owner && !owner.layered && owner.type !== 'surface') owner = owner.parent;
      if (owner) owner.staleArea = union(owner.staleArea, child.bounds);
      child.bounds = child.ownBounds = null;
    }
    this.layoutNode.removeChild(child.layoutNode);
    this.refreshText();
    this.markDirty(true, false);
  }

  dropLayer(): void {
    this.layered = false;
    this.layer?.destroy();
    this.layer = null;
    this.layerBounds = null;
    this.layerDamage = [];
    this.layerMoved = false;
  }

  /** Removes a child for good: unsubscribes animations and frees the Yoga subtree. */
  removeChild(child: ShellNode): void {
    this.detachChild(child);
    child.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.dropLayer();
    for (const child of [...this.children]) {
      child.dispose();
      child.parent = null;
    }
    this.children = [];
    this.layoutNode.dispose();
  }

  setText(text: string): void {
    this.textContent = text;
    this.markDirty(!this.keepsSize());
    this.parent?.refreshText();
  }

  /** Recomputes a `<Text>`'s content from its string and nested `<Text>` children. */
  private refreshText(): void {
    if (this.type !== 'text' || this.isRawText) return;
    const text = this.children.map((c) => (c.hidden ? '' : c.textContent)).join('');
    if (text === this.textContent) return;
    this.textContent = text;
    this.markDirty(!this.keepsSize());
    this.parent?.refreshText();
  }

  clearText(): void {
    this.textContent = '';
    this.markDirty(true);
  }

  // ------------------------------------------------------------ typography

  /** Text properties inherit down the tree, as in CSS. */
  resolveTextStyle(): ResolvedTextStyle {
    let color: ShellStyle['color'];
    let size: number | undefined;
    let weight: ShellStyle['fontWeight'];
    let family: string | undefined;
    let lineHeight: number | undefined;
    let letterSpacing: number | undefined;
    let align: 'left' | 'center' | 'right' | undefined;
    for (let node: ShellNode | null = this; node; node = node.parent) {
      const s = node.style;
      color ??= s.color;
      // A line height inherited from above a font-size change would clip larger text.
      if (lineHeight === undefined && s.lineHeight !== undefined && (size === undefined || s.lineHeight >= size)) {
        lineHeight = s.lineHeight;
      }
      size ??= s.fontSize;
      weight ??= s.fontWeight;
      family ??= s.fontFamily;
      letterSpacing ??= s.letterSpacing;
      align ??= s.textAlign;
      if (node.type === 'surface') break;
    }
    return {
      font: {
        family: family ?? DEFAULT_FONT_FAMILY,
        size: size ?? DEFAULT_FONT_SIZE,
        weight: numericWeight(weight),
        lineHeight: lineHeight ?? 0,
        letterSpacing: letterSpacing ?? 0,
      },
      color,
      align: align ?? 'left',
    };
  }

  textOptions(maxWidth: number | undefined, align: 'left' | 'center' | 'right'): TextLayoutOptions {
    const s = this.style;
    const maxLines = s.numberOfLines ?? 0;
    const ellipsize = s.ellipsize ?? maxLines > 0;
    if (this.props.exactWidth) maxWidth = undefined;
    else if (maxWidth !== undefined && this.qtText()) {
      // A box rounded to whole pixels may be up to a pixel narrower than the fractional width
      // it was given; that text still fits on its line, as in Qt.
      const width = this.qtWidth({ maxWidth: undefined, maxLines, ellipsize, align });
      if (width <= maxWidth + 1) maxWidth = undefined;
    }
    return { maxWidth, maxLines, ellipsize, align };
  }

  /** Measured as Qt's Text (exactWidth, or REACT_SHELL_TEXT_METRICS=qt unless exactWidth={false}). */
  qtText(): boolean {
    const exact = this.props.exactWidth;
    return exact === true || (exact !== false && this.props.caretIndex === undefined && qtTextMetrics());
  }

  /** Qt's Text implicitWidth for unwrapped text: the fractional advance, the last glyph's
   * overhang and the spacing after the last letter (the native width counts it; Qt keeps
   * fractions, it rounds only heights). */
  qtWidth(options: TextLayoutOptions, text = this.textContent): number {
    const { font } = this.resolveTextStyle();
    const size = measureText(text, font, options);
    return size.exactWidth ?? size.width;
  }

  private measure(width: number, widthMode: WidthMode) {
    const size = this.measureContent(width, widthMode);
    const key = `${widthMode}${width}`;
    this.measured.delete(key);
    // Yoga itself remembers 8.
    if (this.measured.size >= 16) this.measured.delete(this.measured.keys().next().value!);
    this.measured.set(key, { width, widthMode, size });
    return size;
  }

  /**
   * Whether new text takes exactly the room of the old, as a ticking clock's does.
   * Then nothing else moves, and there is no need for a new layout.
   */
  private keepsSize(): boolean {
    // A string inside a <Text> is laid out as part of that.
    if (this.parent?.type === 'text') return true;
    if (this.measured.size === 0 || this.textKey !== this.measureKey(this.measuredText)) return false;
    for (const { width, widthMode, size } of this.measured.values()) {
      const now = this.measureContent(width, widthMode);
      if (now.width !== size.width || now.height !== size.height) return false;
    }
    this.measuredText = this.textContent;
    this.textKey = this.measureKey(this.textContent);
    return true;
  }

  private measureContent(width: number, widthMode: WidthMode) {
    const { font, align } = this.resolveTextStyle();
    // An empty input still needs a line's height for its caret.
    const isInput = this.props.caretIndex !== undefined;
    const text = this.textContent || (isInput ? ' ' : '');
    if (!text) return { width: 0, height: 0 };
    const maxWidth = widthMode === 'undefined' || isInput ? undefined : width;
    const options = this.textOptions(maxWidth, align);
    const size = measureText(text, font, options);
    this.inkHeight = Math.ceil(size.height);
    // Qt's Text implicitWidth (see qtWidth) while the text is on unwrapped lines.
    let measured = this.qtText() && options.maxWidth === undefined
      ? (size.exactWidth ?? size.width)
      : Math.ceil(size.width);
    if (widthMode === 'exactly') measured = width;
    else if (widthMode === 'at-most') measured = Math.min(measured, width);
    // Qt rounds a plain Text's height up; rich text (markup) keeps its fractional height:
    // with a line height in px, whole lines of it.
    const lh = font.lineHeight;
    const rich = this.qtText() && text[0] === '\u0001' && lh > 4;
    const height = rich ? Math.max(1, Math.round(Math.ceil(size.height) / lh)) * lh : Math.ceil(size.height);
    return { width: measured, height };
  }

  /** Measures this text again (the fonts changed). */
  remeasureText(): void {
    if (!this.hasMeasure) return;
    this.measured.clear();
    this.layoutNode.markDirty();
    this.markDirty(true);
  }

  /** Tells Yoga to re-measure text whose inherited font changed. */
  syncTextMeasure(): void {
    if (!this.hasMeasure) return;
    const key = this.measureKey(this.textContent);
    if (key !== this.textKey) {
      this.textKey = key;
      this.measuredText = this.textContent;
      this.measured.clear();
      this.layoutNode.markDirty();
    }
  }

  private measureKey(text: string): string {
    const { font } = this.resolveTextStyle();
    const s = this.style;
    return `${text}\0${font.family}|${font.size}|${font.weight}|${font.lineHeight}|${font.letterSpacing}|${s.numberOfLines}|${s.ellipsize}`;
  }

  // ------------------------------------------------------------ queries

  /** The surface this node is on. */
  get surface(): ShellNode | null {
    for (let node: ShellNode | null = this; node; node = node.parent) if (node.type === 'surface') return node;
    return null;
  }

  get isScrollable(): boolean {
    return this.style.overflow === 'scroll';
  }

  /** Absolute rect within the surface, valid after layout. */
  get rect(): Rect {
    const { x, y, width, height } = this.layoutNode.layout;
    return { x, y, width, height };
  }

  /** Where Qt would put this box (see LayoutRect.qtDx): what Qt-metric text is drawn at. */
  get qtRect(): Rect {
    const { x, y, qtDx, qtDy, width, height } = this.layoutNode.layout;
    return { x: x + qtDx, y: y + qtDy, width, height };
  }

  /** The same box before snapping to whole pixels (Qt keeps item geometry fractional). */
  get exactRect(): Rect {
    const { x, y, exactDx, exactDy, exactWidth, exactHeight } = this.layoutNode.layout;
    return { x: x + exactDx, y: y + exactDy, width: exactWidth, height: exactHeight };
  }
}

/** All surfaces under `root`, in tree order. */
export function collectSurfaces(root: ShellNode, into: ShellNode[] = []): ShellNode[] {
  if (root.hidden) return into;
  if (root.type === 'surface') into.push(root);
  for (const child of root.children) collectSurfaces(child, into);
  return into;
}

export function walkNodes(node: ShellNode, visit: (node: ShellNode) => void): void {
  visit(node);
  for (const child of node.children) {
    if (child.type !== 'surface') walkNodes(child, visit);
  }
}

function shiftForScroll(node: ShellNode, dx: number, dy: number): void {
  const layout = node.layoutNode.layout;
  layout.x += dx;
  layout.y += dy;

  if (node.isScrollable) {
    const style = node.style;
    const padRight = style.paddingRight ?? style.paddingHorizontal ?? style.padding ?? 0;
    const padBottom = style.paddingBottom ?? style.paddingVertical ?? style.padding ?? 0;
    let right = 0;
    let bottom = 0;
    for (const child of node.layoutNode.children) {
      right = Math.max(right, child.layout.localX + child.layout.width);
      bottom = Math.max(bottom, child.layout.localY + child.layout.height);
    }
    node.maxScrollX = Math.max(0, right + padRight - layout.width);
    node.maxScrollY = Math.max(0, bottom + padBottom - layout.height);
    node.scrollX = Math.min(Math.max(0, node.scrollX), node.maxScrollX);
    node.scrollY = Math.min(Math.max(0, node.scrollY), node.maxScrollY);
    dx -= node.scrollX;
    dy -= node.scrollY;
  }

  for (const child of node.layoutNode.children) shiftForScroll(child.data, dx, dy);
}

/**
 * Runs Yoga for one surface. An undefined dimension is sized to fit the content.
 * Returns the resulting surface size.
 */
export function computeSurfaceLayout(
  surface: ShellNode,
  width: number | undefined,
  height: number | undefined,
): { width: number; height: number } {
  walkNodes(surface, (node) => node.syncTextMeasure());
  const style: ShellStyle = { ...toLayoutStyle(surface.style) };
  if (width !== undefined) style.width = width;
  else if (typeof style.width !== 'number') delete style.width;
  if (height !== undefined) style.height = height;
  else if (typeof style.height !== 'number') delete style.height;
  surface.layoutNode.applyStyle(style);
  surface.layoutNode.computeLayout(width ?? NaN, height ?? NaN);
  shiftForScroll(surface, 0, 0);
  surface.needsLayout = false;
  surface.moved = true;
  return { width: surface.layoutNode.layout.width, height: surface.layoutNode.layout.height };
}
