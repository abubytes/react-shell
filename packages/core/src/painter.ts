import { parseColor, type ColorValue, type RGBA, type ShellStyle } from '@react-shell/style';
import { drawIcon } from './icons.ts';
import { measureText, qtTextMetrics, type ShellNode } from './nodes.ts';
import { toPixels } from './damage.ts';
import { applyTransform, boundsOf, contains, invert, overlaps, type Matrix } from './geometry.ts';
import type { Radii, Rect, SurfacePaintContext } from './types.ts';

const DEFAULT_TEXT_COLOR: RGBA = { r: 0.945, g: 0.961, b: 0.976, a: 1 };
const CARET_WIDTH = 1.5;
const EXACT_ROUNDED = process.env.REACT_SHELL_EXACT_ROUNDED !== '0';

function toRGBA(value: ColorValue | undefined): RGBA | null {
  if (value === undefined) return null;
  return typeof value === 'string' ? parseColor(value) : value;
}

function radiiOf(style: ShellStyle, rect: Rect): Radii {
  const max = Math.max(0, Math.min(rect.width, rect.height) / 2);
  const clamp = (r: number | undefined) => Math.min(max, Math.max(0, r ?? style.borderRadius ?? 0));
  return [
    clamp(style.borderTopLeftRadius),
    clamp(style.borderTopRightRadius),
    clamp(style.borderBottomRightRadius),
    clamp(style.borderBottomLeftRadius),
  ];
}

function borderWidths(style: ShellStyle): [top: number, right: number, bottom: number, left: number] {
  const all = style.borderWidth ?? 0;
  return [
    style.borderTopWidth ?? all,
    style.borderRightWidth ?? all,
    style.borderBottomWidth ?? all,
    style.borderLeftWidth ?? all,
  ];
}

/** The box inside borders and padding. */
export function contentRect(node: ShellNode): Rect {
  const s = node.style;
  const rect = node.rect;
  const [bt, br, bb, bl] = borderWidths(s);
  const top = bt + (s.paddingTop ?? s.paddingVertical ?? s.padding ?? 0);
  const right = br + (s.paddingRight ?? s.paddingHorizontal ?? s.padding ?? 0);
  const bottom = bb + (s.paddingBottom ?? s.paddingVertical ?? s.padding ?? 0);
  const left = bl + (s.paddingLeft ?? s.paddingHorizontal ?? s.padding ?? 0);
  return {
    x: rect.x + left,
    y: rect.y + top,
    width: Math.max(0, rect.width - left - right),
    height: Math.max(0, rect.height - top - bottom),
  };
}

function paintBox(ctx: SurfacePaintContext, node: ShellNode, rect: Rect, radii: Radii, alpha: number): void {
  const style = node.style;
  if (style.shadow && style.shadow.color.a > 0) ctx.drawShadow(rect, radii, style.shadow);

  const background = toRGBA(style.backgroundColor);
  if (background && background.a > 0) ctx.fillRect(rect, radii, alpha < 1 ? { ...background, a: background.a * alpha } : background);
  if (style.backgroundGradient) ctx.fillGradient(rect, radii, style.backgroundGradient);

  const [top, right, bottom, left] = borderWidths(style);
  if (top <= 0 && right <= 0 && bottom <= 0 && left <= 0) return;
  const color = toRGBA(style.borderColor) ?? toRGBA(node.resolveTextStyle().color) ?? DEFAULT_TEXT_COLOR;
  if (color.a <= 0) return;

  if (top === right && right === bottom && bottom === left) {
    ctx.strokeRect(rect, radii, top, color);
    return;
  }
  const square: Radii = [0, 0, 0, 0];
  const { x, y, width, height } = rect;
  const rounded = radii.some((r) => r > 0);
  if (rounded) {
    ctx.save();
    ctx.clipRect(rect, radii);
  }
  if (top > 0) ctx.fillRect({ x, y, width, height: top }, square, color);
  if (bottom > 0) ctx.fillRect({ x, y: y + height - bottom, width, height: bottom }, square, color);
  if (left > 0) ctx.fillRect({ x, y, width: left, height }, square, color);
  if (right > 0) ctx.fillRect({ x: x + width - right, y, width: right, height }, square, color);
  if (rounded) ctx.restore();
}

/** Qt's hcenter()/vcenter() under alignWhenCentered: an odd whole size keeps its centre on a pixel. */
const qtHalf = (v: number) => (Math.trunc(v) % 2 ? (v + 1) / 2 : v / 2);

/**
 * Where Qt's anchors.centerIn puts this text, when its parent centres it: the parent's centre
 * less the text's (qtHalf), at the nearest whole pixel; Yoga floors a measured box instead.
 */
function qtCentred(node: ShellNode, width: number): { x?: number; y?: number } | undefined {
  const parent = node.parent;
  const s = node.style;
  if (!parent || parent.type === 'text' || s.position === 'absolute') return undefined;
  const ps = parent.style;
  const row = ps.flexDirection === 'row' || ps.flexDirection === 'row-reverse';
  const alone = parent.children.every((c) => c === node || c.style.position === 'absolute');
  const cross = (s.alignSelf ?? ps.alignItems) === 'center';
  const main = alone && ps.justifyContent === 'center';
  const box = contentRect(parent);
  const out: { x?: number; y?: number } = {};
  const noMargin = (...m: (number | undefined)[]) => m.every((v) => (v ?? 0) === 0);
  if ((row ? main : cross) && s.width === undefined && noMargin(s.margin, s.marginHorizontal, s.marginLeft, s.marginRight))
    out.x = box.x + Math.round(qtHalf(box.width) - qtHalf(width));
  if ((row ? cross : main) && s.height === undefined && noMargin(s.margin, s.marginVertical, s.marginTop, s.marginBottom))
    out.y = box.y + Math.round(qtHalf(box.height) - qtHalf(node.rect.height));
  return out.x === undefined && out.y === undefined ? undefined : out;
}

/** QTextEngine::elidedText (ElideRight): undefined when the line fits. */
function qtElide(text: string, font: ReturnType<ShellNode['resolveTextStyle']>['font'], maxWidth: number): string | undefined {
  const unbounded = { maxLines: 1, ellipsize: false, align: 'left' as const };
  const advance = (t: string) => {
    const m = measureText(t, font, unbounded);
    return m.exactWidth ?? m.width;
  };
  if (text.includes('\n') || advance(text) <= maxWidth) return undefined;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (advance(chars.slice(0, mid).join('') + '\u2026') <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + '\u2026';
}

let qtAA: boolean | undefined;
const qtAntialias = () => (qtAA ??= process.env.REACT_SHELL_TEXT_AA === 'qt');

function paintText(ctx: SurfacePaintContext, node: ShellNode): void {
  const box = contentRect(node);
  const { font, color, align } = node.resolveTextStyle();
  const rgba = toRGBA(color) ?? DEFAULT_TEXT_COLOR;
  const caretIndex: number | undefined = node.props.caretIndex;

  if (caretIndex === undefined) {
    if (!node.textContent || box.width <= 0) return;
    const options = node.textOptions(box.width, align);
    let text = node.textContent;
    // Qt elides a line itself: the longest start whose advance and the ellipsis fit, laid out
    // as any short text (Pango's ellipsized line keeps a wider box, off-centring it).
    if (options.maxWidth !== undefined && options.ellipsize && options.maxLines === 1 && node.qtText() && text[0] !== '\u0001') {
      const elided = qtElide(text, font, options.maxWidth);
      if (elided !== undefined) {
        text = elided;
        options.maxWidth = undefined;
      }
    }
    // exactWidth (Qt's Text): right-to-left text starts past the overhang Qt adds to its width.
    // Without a width the native side aligns around x (centre) or to it (right).
    let x = box.x;
    let y = box.y;
    const qtWidth = options.maxWidth === undefined && node.qtText() ? node.qtWidth(options, text) : undefined;
    if (node.props.qtPosition && node.qtText()) {
      // Qt's own position: fractional where Qt keeps it, whole where centerIn rounds it.
      const rect = node.rect;
      const qt = node.qtRect;
      x += qt.x - rect.x;
      y += qt.y - rect.y;
      // Aligned inside the item's own (fractional) width, as Qt aligns a line.
      const itemWidth = node.exactRect.width - (rect.width - box.width);
      if (options.maxWidth === undefined && align !== 'left') x += align === 'center' ? itemWidth / 2 : itemWidth;
      else if (node.props.exactWidth) x += measureText(text, font, options).exactShift ?? 0;
    } else {
      const qt = qtWidth === undefined ? undefined : qtCentred(node, qtWidth);
      if (qt?.y !== undefined) y = qt.y;
      if (qt?.x !== undefined) {
        x = qt.x + (align === 'center' ? qtWidth! / 2 : align === 'right' ? qtWidth! : 0);
        if (align === 'left' && node.props.exactWidth) x += measureText(text, font, options).exactShift ?? 0;
      } else if (options.maxWidth === undefined && align !== 'left') x += align === 'center' ? box.width / 2 : box.width;
      else if (node.props.exactWidth) x += measureText(text, font, options).exactShift ?? 0;
    }
    if (qtAntialias()) {
      // Qt Quick draws a Text subpixel until its glyphs change (text, colour or font): the
      // recycled distance-field glyph nodes come back gray and stay so (Qt 6.12).
      const drawn = `${text}\0${color}\0${font.family}|${font.size}|${font.weight}|${font.letterSpacing}`;
      if (node.qtTextDrawn !== undefined && node.qtTextDrawn !== drawn) node.qtTextGray = true;
      node.qtTextDrawn = drawn;
      if (node.qtTextGray) options.antialias = 'gray';
    }
    if (node.props.antialias) options.antialias = node.props.antialias;
    ctx.drawText(text, x, y, box.height, font, rgba, options);
    return;
  }

  // Input text: a single unwrapped line, scrolled so the caret stays visible.
  const unbounded = { maxLines: 1, ellipsize: false, align: 'left' as const };
  const prefix = caretIndex > 0 ? node.textContent.slice(0, caretIndex) : '';
  const caretX = prefix ? measureText(prefix, font, unbounded).width : 0;
  // Qt's TextInput/TextEdit cursor (REACT_SHELL_TEXT_METRICS=qt): 1px wide, the whole line tall.
  const qtCaret = qtTextMetrics();
  const caretWidth: number = node.props.caretWidth ?? (qtCaret ? 1 : CARET_WIDTH);
  const scroll = caretIndex >= 0 ? Math.max(0, caretX + caretWidth - box.width) : 0;
  const lineHeight = Math.ceil(measureText(node.textContent || ' ', font, unbounded).height);

  ctx.save();
  ctx.clipRect({ x: box.x, y: box.y, width: box.width, height: Math.max(box.height, lineHeight) }, [0, 0, 0, 0]);
  if (node.textContent) ctx.drawText(node.textContent, box.x - scroll, box.y, 0, font, rgba, unbounded);
  if (caretIndex >= 0 && !node.props.caretHidden) {
    // The caret uses the input's own text color, not the dimmed placeholder color.
    const caretColor = toRGBA(node.props.caretColor ?? node.parent?.resolveTextStyle().color) ?? DEFAULT_TEXT_COLOR;
    ctx.fillRect(
      qtCaret
        ? { x: box.x + caretX - scroll, y: box.y, width: caretWidth, height: lineHeight }
        : { x: box.x + caretX - scroll, y: box.y + 1, width: caretWidth, height: lineHeight - 2 },
      [0, 0, 0, 0],
      caretColor,
    );
  }
  ctx.restore();
}

/** Whether a node draws a box of its own (background or border). */
export function isPainted(node: ShellNode): boolean {
  const style = node.style;
  if (style.backgroundGradient) return true;
  const background = toRGBA(style.backgroundColor);
  if (background && background.a > 0) return true;
  return borderWidths(style).some((w) => w > 0) && (toRGBA(style.borderColor)?.a ?? 1) > 0;
}

/** Children in the order they are painted. Surfaces nested in the tree are not among them. */
export function paintOrder(node: ShellNode): ShellNode[] {
  return byZIndex(node.layoutNode.children.map((c) => c.data));
}

function byZIndex(children: ShellNode[]): ShellNode[] {
  if (children.every((c) => !c.style.zIndex)) return children;
  return [...children].sort((a, b) => (a.style.zIndex ?? 0) - (b.style.zIndex ?? 0));
}

/** An opacity group costs by the area of the clip, so shrink that to what the subtree covers. */
function clipToInk(ctx: SurfacePaintContext, node: ShellNode, matrix: Matrix | null): void {
  if (!node.bounds) return;
  // Bounds are in surface pixels, but the context is in the parent's coordinates.
  const inverse = matrix && invert(matrix);
  if (matrix && !inverse) return;
  const { x, y, width, height } = boundsOf(node.bounds, inverse);
  const left = Math.floor(x) - 1;
  const top = Math.floor(y) - 1;
  ctx.clipRect(
    { x: left, y: top, width: Math.ceil(x + width) + 1 - left, height: Math.ceil(y + height) + 1 - top },
    [0, 0, 0, 0],
  );
}

/** Whether a node draws just one fill: it can be faded by its color, without the cost of a group. */
function isPlainFill(node: ShellNode): boolean {
  const { shadow, backgroundGradient } = node.style;
  return (
    node.type === 'view' && node.layoutNode.children.length === 0 && !shadow && !backgroundGradient &&
    borderWidths(node.style).every((w) => w <= 0)
  );
}

function transform(ctx: SurfacePaintContext, node: ShellNode): void {
  const t = node.style.transform;
  if (!t) return;
  const { x, y, width, height } = node.rect;
  const cx = x + width / 2;
  const cy = y + height / 2;
  ctx.translate(cx + (t.translateX ?? 0), cy + (t.translateY ?? 0));
  if (t.rotateDeg) ctx.rotate((t.rotateDeg * Math.PI) / 180);
  const sx = t.scaleX ?? t.scale ?? 1;
  const sy = t.scaleY ?? t.scale ?? 1;
  // A zero scale would make the Cairo matrix singular.
  if (sx !== 1 || sy !== 1) ctx.scale(sx || 1e-4, sy || 1e-4);
  ctx.translate(-cx, -cy);
}

/** Paints a subtree, skipping what lies outside `cull` (see `collectDamage`). */
export function paintNode(
  ctx: SurfacePaintContext,
  node: ShellNode,
  cull: Rect[] | null = null,
  /** The ancestors' transforms; null is the identity. */
  matrix: Matrix | null = null,
): void {
  const style = node.style;
  if (style.display === 'none') return;
  const { bounds } = node;
  if (cull && !(bounds && cull.some((area) => overlaps(bounds, area)))) return;
  const opacity = Math.min(1, style.opacity ?? 1);
  if (opacity < 0.004) return; // below one 8-bit step
  if (node.layered) {
    paintLayered(ctx, node, opacity);
    return;
  }

  ctx.save();
  const plain = opacity < 1 && isPlainFill(node);
  const grouped = opacity < 1 && !plain;
  if (grouped) clipToInk(ctx, node, matrix);
  transform(ctx, node);
  if (grouped) ctx.pushOpacity(opacity);
  paintContent(ctx, node, plain ? opacity : 1, cull, applyTransform(node, matrix));
  if (grouped) ctx.popOpacity();
  ctx.restore();
}

/** What a node draws, before its own transform and opacity. */
function paintContent(ctx: SurfacePaintContext, node: ShellNode, alpha: number, cull: Rect[] | null, matrix: Matrix | null): void {
  const style = node.style;
  const rect = node.rect;
  const radii = radiiOf(style, rect);
  if (rect.width > 0 && rect.height > 0) {
    // Like Qt: a rounded Rectangle is antialiased at its fractional geometry, a square one
    // fills whole pixels (what the snapped rect is).
    if (EXACT_ROUNDED && radii.some((r) => r > 0) && node.type === 'view') {
      const exact = node.exactRect;
      paintBox(ctx, node, exact, radiiOf(style, exact), alpha);
    } else paintBox(ctx, node, rect, radii, alpha);
  }

  const clips = style.overflow === 'hidden' || style.overflow === 'scroll';
  if (clips) {
    ctx.save();
    ctx.clipRect(rect, radii);
  }

  if (node.type === 'text') {
    paintText(ctx, node);
  } else if (node.type === 'icon') {
    const color =
      (node.props.color ? parseColor(node.props.color) : null) ??
      toRGBA(node.resolveTextStyle().color) ??
      DEFAULT_TEXT_COLOR;
    drawIcon(ctx, node.props.name, contentRect(node), color);
  } else if (node.type === 'image') {
    const box = contentRect(node);
    // Rounded like the box it fills.
    const inset = Math.max(0, box.x - rect.x);
    const rounded = radii.map((r) => Math.max(0, r - inset)) as Radii;
    if (node.props.src && box.width > 0 && box.height > 0) ctx.drawImage(node.props.src, box, rounded, node.props.fit ?? 'contain');
  } else {
    // Surfaces nested in the tree paint into their own buffers.
    for (const child of paintOrder(node)) paintNode(ctx, child, cull, matrix);
  }

  if (clips) ctx.restore();
}

/** Brings a node's layer up to date, then draws it in one go. */
function paintLayered(ctx: SurfacePaintContext, node: ShellNode, opacity: number): void {
  if (!node.layerBounds) return;
  let area = toPixels(node.layerBounds);
  const { layer: before, layerOrigin } = node;
  if (before) {
    // Contents that move about shouldn't mean a new layer each time.
    const old = { ...layerOrigin, width: before.width, height: before.height };
    if (contains(old, area) && old.width * old.height <= area.width * area.height * 2) area = old;
  }
  const { x, y } = area;
  const layer = ctx.layer!(before, area.width, area.height);
  const fresh = layer !== before || layerOrigin.x !== x || layerOrigin.y !== y;
  node.layer = layer;
  node.layerOrigin = { x, y };
  if (fresh || node.layerDamage.length > 0) {
    const damage = fresh ? null : node.layerDamage.map(toPixels);
    const areas = damage && damage.map((r) => ({ ...r, x: r.x - x, y: r.y - y }));
    const cull = damage && damage.map(widen);
    layer.paint(areas, (inner) => {
      inner.save();
      inner.translate(-x, -y);
      paintContent(inner, node, 1, cull, null);
      inner.restore();
    });
  }
  node.layerDamage = [];
  ctx.save();
  transform(ctx, node);
  ctx.drawLayer!(layer, x, y, opacity);
  ctx.restore();
}

/** Backends clear a little more than the damage, for antialiased edges, so what is there has to be painted too. */
const widen = ({ x, y, width, height }: Rect): Rect => ({ x: x - 2, y: y - 2, width: width + 4, height: height + 4 });

/** Paints one surface. Layout must be up to date (`computeSurfaceLayout`). */
export function paintSurface(ctx: SurfacePaintContext, surface: ShellNode, damage: Rect[] | null = null): void {
  paintNode(ctx, surface, damage && damage.map(widen));
}

const TRANSPARENT: RGBA = { r: 0, g: 0, b: 0, a: 0 };

function over(top: RGBA, below: RGBA): RGBA {
  if (top.a <= 0) return below;
  const a = top.a + below.a * (1 - top.a);
  const mix = (t: number, b: number) => (t * top.a + b * below.a * (1 - top.a)) / a;
  return { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b), a };
}

/** The color of a subtree that is the same all over `area`, or null if it isn't. */
export function solidColor(node: ShellNode, area: Rect = node.rect): RGBA | null {
  const style = node.style;
  const opacity = Math.min(1, style.opacity ?? 1);
  if (style.display === 'none' || opacity < 0.004) return TRANSPARENT;
  if (node.type === 'text' || node.type === 'icon' || node.type === 'image' || style.transform || style.shadow || style.backgroundGradient) return null;
  let color = TRANSPARENT;
  const clips = style.overflow === 'hidden' || style.overflow === 'scroll';
  if (isPainted(node) || clips) {
    const { x, y, width, height } = node.rect;
    const covers = x <= area.x && y <= area.y && x + width >= area.x + area.width && y + height >= area.y + area.height;
    if (!covers || borderWidths(style).some((w) => w > 0) || radiiOf(style, node.rect).some((r) => r > 0)) return null;
    color = toRGBA(style.backgroundColor) ?? TRANSPARENT;
  }
  for (const child of paintOrder(node)) {
    const above = solidColor(child, area);
    if (!above) return null;
    color = over(above, color);
  }
  return { ...color, a: color.a * opacity };
}
