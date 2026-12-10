// Works out which part of a surface has to be redrawn.
import { applyTransform, boundsOf, EVERYWHERE, intersect, isEmpty, sameRect, union, type Matrix } from './geometry.ts';
import type { ShellNode } from './nodes.ts';
import type { Rect } from './types.ts';

/** The node's box plus what it draws outside of it. */
function inkRect(node: ShellNode): Rect {
  const { x, y, width, height } = node.rect;
  let left = 1;
  let right = 1;
  let top = 1;
  let bottom = 1;
  if (node.type === 'text') {
    // Italics and accents overhang; a fixed-size text can overflow its box.
    const { size } = node.resolveTextStyle().font;
    left = right = Math.ceil(size / 2);
    top = Math.ceil(size / 2);
    bottom = Math.max(Math.ceil(size / 2), node.inkHeight - height);
  }
  const shadow = node.style.shadow;
  if (shadow && shadow.color.a > 0) {
    const reach = shadow.blur * 2 + shadow.spread + 4;
    left = Math.max(left, reach - shadow.offsetX);
    right = Math.max(right, reach + shadow.offsetX);
    top = Math.max(top, reach - shadow.offsetY);
    bottom = Math.max(bottom, reach + shadow.offsetY);
  }
  return { x: x - left, y: y - top, width: width + left + right, height: height + top + bottom };
}

const MAX_RECTS = 4;

const area = (r: Rect) => r.width * r.height;

/** Adds to a list of areas to redraw, joining those that are cheaper to redraw as one. */
export function addDamage(list: Rect[], rect: Rect | null): void {
  if (!rect || isEmpty(rect)) return;
  for (let i = 0; i < list.length; i++) {
    const joined = union(list[i]!, rect)!;
    if (list.length === MAX_RECTS || area(joined) <= (area(list[i]!) + area(rect)) * 1.5 + 4096) {
      list.splice(i, 1);
      return addDamage(list, joined);
    }
  }
  list.push(rect);
}

/** Nodes inside from which something that moves or fades gets a layer. Below, drawing it anew is cheaper. */
const LAYER_MIN_NODES = 6;
const LAYER_MAX_AREA = 4e6;

function hasNodes(node: ShellNode, atLeast: number): boolean {
  let left = atLeast;
  const count = (n: ShellNode): boolean => --left <= 0 || n.layoutNode.children.some((child) => count(child.data));
  return count(node);
}

/** Whether a node is moving or fading as a whole, and has enough in it for a layer to pay off. */
function wantsLayer(node: ShellNode): boolean {
  if (node.type !== 'view' || node.settled) return false;
  const { opacity, transform: t } = node.animatedOverrides;
  const fades = opacity !== undefined && opacity < 1;
  const moves = t && Boolean(t.translateX || t.translateY || t.rotateDeg || (t.scale ?? 1) !== 1 || (t.scaleX ?? 1) !== 1 || (t.scaleY ?? 1) !== 1);
  return (fades || Boolean(moves)) && node.rect.width * node.rect.height <= LAYER_MAX_AREA && hasNodes(node, LAYER_MIN_NODES);
}

function clearBounds(node: ShellNode): void {
  const stack = [node];
  for (let n = stack.pop(); n; n = stack.pop()) {
    n.bounds = n.ownBounds = null;
    for (const child of n.layoutNode.children) stack.push(child.data);
  }
}

/**
 * Refreshes every node's painted bounds and returns the areas that changed since
 * the last call. Layout must be up to date. With `layers`, also decides what is
 * drawn into layers, which only a context that has them can paint.
 */
export function collectDamage(surface: ShellNode, layers = false): Rect[] {
  const damage: Rect[] = [];
  addDamage(damage, surface.staleArea);
  surface.staleArea = null;
  const { moved } = surface;
  surface.moved = false;

  const setLayered = (node: ShellNode, layered: boolean) => {
    if (layered) surface.layers.add(node);
    else {
      surface.layers.delete(node);
      node.dropLayer();
    }
    node.layered = layered;
  };

  const forget = (node: ShellNode, changed: Rect[]) => {
    if (node.layered) setLayered(node, false);
    if (!node.bounds) return;
    addDamage(changed, node.bounds);
    clearBounds(node);
  };

  /** Adds to `changed` what has to be redrawn, in the coordinates of `matrix`. */
  const visit = (node: ShellNode, matrix: Matrix | null, clip: Rect, forced: boolean, changed: Rect[]): Rect | null => {
    // Nothing changed in here, nor around it.
    if (!forced && !moved && !node.treeDirty) return node.bounds;
    node.treeDirty = false;
    const style = node.style;
    if (style.display === 'none' || (style.opacity ?? 1) < 0.004) {
      node.paintDirty = false;
      forget(node, changed);
      return null;
    }
    forced ||= node.paintDirty;
    node.paintDirty = false;

    const layered = layers && wantsLayer(node);
    if (layered !== node.layered) {
      addDamage(changed, node.bounds);
      clearBounds(node);
      setLayered(node, layered);
      forced = true;
    }
    matrix = applyTransform(node, matrix);
    if (!layered) return visitContent(node, matrix, clip, forced, changed);

    // What is in the layer has coordinates of its own.
    const previous = node.bounds;
    const inside: Rect[] = [];
    addDamage(inside, node.staleArea);
    node.staleArea = null;
    node.layerBounds = visitContent(node, null, EVERYWHERE, forced, inside);
    for (const rect of inside) addDamage(node.layerDamage, rect);

    const all = node.layerBounds && intersect(boundsOf(node.layerBounds, matrix), clip);
    node.bounds = all && !isEmpty(all) ? all : null;
    if (forced || node.layerMoved || !sameRect(previous, node.bounds)) {
      addDamage(changed, previous);
      addDamage(changed, node.bounds);
    } else {
      for (const rect of inside) addDamage(changed, intersect(boundsOf(rect, matrix), clip));
    }
    node.layerMoved = false;
    return node.bounds;
  };

  const visitContent = (node: ShellNode, matrix: Matrix | null, clip: Rect, forced: boolean, changed: Rect[]): Rect | null => {
    const { overflow } = node.style;
    const visible = intersect(boundsOf(inkRect(node), matrix), clip);
    const own = isEmpty(visible) ? null : visible;
    if (forced || !sameRect(own, node.ownBounds)) {
      addDamage(changed, node.ownBounds);
      addDamage(changed, own);
    }
    node.ownBounds = own;

    if (overflow === 'hidden' || overflow === 'scroll') clip = intersect(clip, boundsOf(node.rect, matrix));
    let all = own;
    for (const child of node.layoutNode.children) all = union(all, visit(child.data, matrix, clip, forced, changed));
    node.bounds = all;
    return all;
  };

  visit(surface, null, EVERYWHERE, false, damage);
  return damage.map(toPixels);
}

/** A little larger, on whole pixels. */
export function toPixels(r: Rect): Rect {
  const x = Math.floor(r.x) - 1;
  const y = Math.floor(r.y) - 1;
  return { x, y, width: Math.ceil(r.x + r.width) + 1 - x, height: Math.ceil(r.y + r.height) + 1 - y };
}
