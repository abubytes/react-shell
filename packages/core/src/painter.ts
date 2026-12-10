import { parseColor, type ColorValue, type RGBA, type ShellStyle } from '@react-shell/style';
import { drawIcon } from './icons.ts';
import { measureText, type ShellNode } from './nodes.ts';
import { applyTransform, boundsOf, invert, overlaps, type Matrix } from './geometry.ts';
import type { Radii, Rect, SurfacePaintContext } from './types.ts';

const DEFAULT_TEXT_COLOR: RGBA = { r: 0.945, g: 0.961, b: 0.976, a: 1 };
const CARET_WIDTH = 1.5;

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

function paintText(ctx: SurfacePaintContext, node: ShellNode): void {
  const box = contentRect(node);
  const { font, color, align } = node.resolveTextStyle();
  const rgba = toRGBA(color) ?? DEFAULT_TEXT_COLOR;
  const caretIndex: number | undefined = node.props.caretIndex;

  if (caretIndex === undefined) {
    if (!node.textContent || box.width <= 0) return;
    ctx.drawText(node.textContent, box.x, box.y, box.height, font, rgba, node.textOptions(box.width, align));
    return;
  }

  // Input text: a single unwrapped line, scrolled so the caret stays visible.
  const unbounded = { maxLines: 1, ellipsize: false, align: 'left' as const };
  const prefix = caretIndex > 0 ? node.textContent.slice(0, caretIndex) : '';
  const caretX = prefix ? measureText(prefix, font, unbounded).width : 0;
  const scroll = caretIndex >= 0 ? Math.max(0, caretX + CARET_WIDTH - box.width) : 0;
  const lineHeight = Math.ceil(measureText(node.textContent || ' ', font, unbounded).height);

  ctx.save();
  ctx.clipRect({ x: box.x, y: box.y, width: box.width, height: Math.max(box.height, lineHeight) }, [0, 0, 0, 0]);
  if (node.textContent) ctx.drawText(node.textContent, box.x - scroll, box.y, 0, font, rgba, unbounded);
  if (caretIndex >= 0) {
    // The caret uses the input's own text color, not the dimmed placeholder color.
    const caretColor = toRGBA(node.parent?.resolveTextStyle().color) ?? DEFAULT_TEXT_COLOR;
    ctx.fillRect(
      { x: box.x + caretX - scroll, y: box.y + 1, width: CARET_WIDTH, height: lineHeight - 2 },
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

  const rect = node.rect;
  const radii = radiiOf(style, rect);
  ctx.save();
  const plain = opacity < 1 && isPlainFill(node);
  const grouped = opacity < 1 && !plain;
  if (grouped) clipToInk(ctx, node, matrix);
  matrix = applyTransform(node, matrix);

  const t = style.transform;
  if (t) {
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    ctx.translate(cx + (t.translateX ?? 0), cy + (t.translateY ?? 0));
    if (t.rotateDeg) ctx.rotate((t.rotateDeg * Math.PI) / 180);
    const sx = t.scaleX ?? t.scale ?? 1;
    const sy = t.scaleY ?? t.scale ?? 1;
    // A zero scale would make the Cairo matrix singular.
    if (sx !== 1 || sy !== 1) ctx.scale(sx || 1e-4, sy || 1e-4);
    ctx.translate(-cx, -cy);
  }

  if (grouped) ctx.pushOpacity(opacity);

  if (rect.width > 0 && rect.height > 0) paintBox(ctx, node, rect, radii, plain ? opacity : 1);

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
  } else {
    // Surfaces nested in the tree paint into their own buffers.
    for (const child of paintOrder(node)) paintNode(ctx, child, cull, matrix);
  }

  if (clips) ctx.restore();
  if (grouped) ctx.popOpacity();
  ctx.restore();
}

/** Paints one surface. Layout must be up to date (`computeSurfaceLayout`). */
export function paintSurface(ctx: SurfacePaintContext, surface: ShellNode, damage: Rect[] | null = null): void {
  paintNode(ctx, surface, damage);
}
