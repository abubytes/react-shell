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

/**
 * Refreshes every node's painted bounds and returns the area that changed since
 * the last call, or null if nothing did. Layout must be up to date.
 */
export function collectDamage(surface: ShellNode): Rect | null {
  let damage = surface.staleArea;
  surface.staleArea = null;

  const forget = (node: ShellNode) => {
    if (!node.bounds) return;
    damage = union(damage, node.bounds);
    const stack = [node];
    for (let n = stack.pop(); n; n = stack.pop()) {
      n.bounds = n.ownBounds = null;
      for (const child of n.layoutNode.children) stack.push(child.data);
    }
  };

  const visit = (node: ShellNode, matrix: Matrix | null, clip: Rect, forced: boolean): Rect | null => {
    const style = node.style;
    if (style.display === 'none' || (style.opacity ?? 1) < 0.004) {
      node.paintDirty = false;
      forget(node);
      return null;
    }
    forced ||= node.paintDirty;
    node.paintDirty = false;
    matrix = applyTransform(node, matrix);

    const visible = intersect(boundsOf(inkRect(node), matrix), clip);
    const own = isEmpty(visible) ? null : visible;
    if (forced || !sameRect(own, node.ownBounds)) damage = union(damage, union(node.ownBounds, own));
    node.ownBounds = own;

    if (style.overflow === 'hidden' || style.overflow === 'scroll') clip = intersect(clip, boundsOf(node.rect, matrix));
    let all = own;
    for (const child of node.layoutNode.children) all = union(all, visit(child.data, matrix, clip, forced));
    node.bounds = all;
    return all;
  };

  visit(surface, null, EVERYWHERE, false);
  if (!damage) return null;
  const x = Math.floor(damage.x) - 1;
  const y = Math.floor(damage.y) - 1;
  return {
    x,
    y,
    width: Math.ceil(damage.x + damage.width) + 1 - x,
    height: Math.ceil(damage.y + damage.height) + 1 - y,
  };
}
