import type { LayoutNode } from './yoga-node.ts';

interface ClipRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function pointInRect(
  x: number,
  y: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): boolean {
  return x >= rx && x < rx + rw && y >= ry && y < ry + rh;
}

function pointInClip(x: number, y: number, clip: ClipRect | null): boolean {
  if (!clip) return true;
  return x >= clip.x1 && x < clip.x2 && y >= clip.y1 && y < clip.y2;
}

function intersectClip(clip: ClipRect | null, node: LayoutNode<unknown>): ClipRect {
  const { x, y, width, height } = node.layout;
  const nx1 = x;
  const ny1 = y;
  const nx2 = x + width;
  const ny2 = y + height;

  if (!clip) {
    return { x1: nx1, y1: ny1, x2: nx2, y2: ny2 };
  }

  return {
    x1: Math.max(clip.x1, nx1),
    y1: Math.max(clip.y1, ny1),
    x2: Math.min(clip.x2, nx2),
    y2: Math.min(clip.y2, ny2),
  };
}

function hitTestNode<T>(
  node: LayoutNode<T>,
  x: number,
  y: number,
  clip: ClipRect | null,
  path: LayoutNode<T>[],
): LayoutNode<T> | null {
  if (!node.isVisible || !pointInClip(x, y, clip)) {
    return null;
  }

  const childClip = node.overflowHidden ? intersectClip(clip, node) : clip;
  const children = node.children;
  const count = children.length;

  if (count > 0 && (!childClip || pointInClip(x, y, childClip))) {
    let hasNonZeroZ = false;
    for (let i = 0; i < count; i++) {
      if (children[i]!.zIndex !== 0) {
        hasNonZeroZ = true;
        break;
      }
    }

    if (!hasNonZeroZ) {
      for (let i = count - 1; i >= 0; i--) {
        const hit = hitTestNode(children[i]!, x, y, childClip, path);
        if (hit) {
          path.push(node);
          return hit;
        }
      }
    } else {
      // Reverse paint order: highest zIndex first, then latest sibling index first.
      const indices = new Array<number>(count);
      for (let i = 0; i < count; i++) indices[i] = i;
      indices.sort((a, b) => {
        const zDiff = children[b]!.zIndex - children[a]!.zIndex;
        return zDiff !== 0 ? zDiff : b - a;
      });

      for (let i = 0; i < count; i++) {
        const hit = hitTestNode(children[indices[i]!]!, x, y, childClip, path);
        if (hit) {
          path.push(node);
          return hit;
        }
      }
    }
  }

  const { x: lx, y: ly, width, height } = node.layout;
  if (pointInRect(x, y, lx, ly, width, height)) {
    path.push(node);
    return node;
  }

  return null;
}

/**
 * Hit-tests a laid-out LayoutNode tree at surface coordinates `(x, y)`.
 * Walks in reverse paint order, respects `overflowHidden` clipping and `isVisible`,
 * and returns the deepest hit node plus bubbling path `[target, ...ancestors, root]`.
 */
export function hitTest<T>(
  root: LayoutNode<T>,
  x: number,
  y: number,
): { target: LayoutNode<T>; path: LayoutNode<T>[] } | null {
  const path: LayoutNode<T>[] = [];
  const target = hitTestNode(root, x, y, null, path);
  if (!target) return null;
  return { target, path };
}
