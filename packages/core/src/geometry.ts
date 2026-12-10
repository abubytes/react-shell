import type { ShellNode } from './nodes.ts';
import type { Rect } from './types.ts';

/** [a, b, c, d, e, f] as in CSS `matrix()`. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export const EVERYWHERE: Rect = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Null if there is none, as when something is scaled to nothing. */
export function invert([a, b, c, d, e, f]: Matrix): Matrix | null {
  const det = a * d - b * c;
  if (!(Math.abs(det) > 1e-9)) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** `matrix` followed by the node's own transform; null is the identity. */
export function applyTransform(node: ShellNode, matrix: Matrix | null): Matrix | null {
  const t = node.style.transform;
  if (!t) return matrix;
  const { x, y, width, height } = node.rect;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const angle = ((t.rotateDeg ?? 0) * Math.PI) / 180;
  const sx = t.scaleX ?? t.scale ?? 1;
  const sy = t.scaleY ?? t.scale ?? 1;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const local: Matrix = [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0];
  local[4] = cx + (t.translateX ?? 0) - local[0] * cx - local[2] * cy;
  local[5] = cy + (t.translateY ?? 0) - local[1] * cx - local[3] * cy;
  return matrix ? multiply(matrix, local) : local;
}

/** Bounding box of a transformed rect. */
export function boundsOf(rect: Rect, m: Matrix | null): Rect {
  if (!m) return rect;
  const { x, y, width: w, height: h } = rect;
  const x0 = m[0] * x + m[2] * y + m[4];
  const y0 = m[1] * x + m[3] * y + m[5];
  const left = x0 + Math.min(0, m[0] * w) + Math.min(0, m[2] * h);
  const right = x0 + Math.max(0, m[0] * w) + Math.max(0, m[2] * h);
  const top = y0 + Math.min(0, m[1] * w) + Math.min(0, m[3] * h);
  const bottom = y0 + Math.max(0, m[1] * w) + Math.max(0, m[3] * h);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

export const isEmpty = (r: Rect): boolean => !(r.width > 0 && r.height > 0);

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || isEmpty(a)) return b;
  if (!b || isEmpty(b)) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
