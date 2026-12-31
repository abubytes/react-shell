// Pointer, scroll, keyboard and focus dispatch over the scene graph.
import { collectSurfaces, walkNodes, type ShellNode } from './nodes.ts';
import { applyTransform, boundsOf, contains, EVERYWHERE, intersect, type Matrix } from './geometry.ts';
import { isPainted, paintOrder } from './painter.ts';
import { runDiscrete } from './reconciler.ts';
import type { BackendEvent, KeyEvent, PointerEvent, Rect, ScrollEvent, ShellEvent } from './types.ts';

type EventOf<T extends BackendEvent['type']> = Extract<BackendEvent, { type: T }>;

function createEvent<T extends ShellEvent>(
  fields: Omit<T, 'stopPropagation' | 'preventDefault' | 'defaultPrevented' | 'propagationStopped'>,
): T {
  let stopped = false;
  let prevented = false;
  return {
    ...fields,
    stopPropagation() {
      stopped = true;
    },
    preventDefault() {
      prevented = true;
    },
    get defaultPrevented() {
      return prevented;
    },
    get propagationStopped() {
      return stopped;
    },
  } as unknown as T;
}

/** Calls an app handler without letting it take down the event loop. */
function call(node: ShellNode, handler: string, ...args: unknown[]): void {
  const fn = node.props[handler];
  if (node.disposed || typeof fn !== 'function') return;
  try {
    runDiscrete(() => fn(...args));
  } catch (error) {
    console.error(`[react-shell] ${handler} threw:`, error);
  }
}

/** Bubbles `event` along `path` (target first). */
function bubble(path: ShellNode[], handler: string, event: ShellEvent): void {
  for (const node of path) {
    call(node, handler, event);
    if (event.propagationStopped) break;
  }
}

function hitNode(node: ShellNode, x: number, y: number, path: ShellNode[]): boolean {
  const style = node.style;
  if (style.display === 'none' || (style.opacity ?? 1) < 0.004) return false;
  // as in inputRegion: "none" is never hit, "box-none" only through its children
  if (node.props.pointerEvents === 'none') return false;
  const rect = node.rect;

  const t = style.transform;
  if (t) {
    const sx = t.scaleX ?? t.scale ?? 1;
    const sy = t.scaleY ?? t.scale ?? 1;
    if (!sx || !sy) return false;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    const dx = x - cx - (t.translateX ?? 0);
    const dy = y - cy - (t.translateY ?? 0);
    const angle = (-(t.rotateDeg ?? 0) * Math.PI) / 180;
    x = cx + (dx * Math.cos(angle) - dy * Math.sin(angle)) / sx;
    y = cy + (dx * Math.sin(angle) + dy * Math.cos(angle)) / sy;
  }

  const inside = x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
  const clips = style.overflow === 'hidden' || style.overflow === 'scroll';
  if (inside || !clips) {
    const children = paintOrder(node);
    for (let i = children.length - 1; i >= 0; i--) {
      if (hitNode(children[i]!, x, y, path)) {
        path.push(node);
        return true;
      }
    }
  }
  if (inside && node.props.pointerEvents !== 'box-none') path.push(node);
  return inside && node.props.pointerEvents !== 'box-none';
}

/** Nodes under a point, deepest first. */
export function nodesAt(surface: ShellNode, x: number, y: number): ShellNode[] {
  const path: ShellNode[] = [];
  hitNode(surface, x, y, path);
  return path;
}

const POINTER_HANDLERS = [
  'onClick', 'onPress', 'onPressIn', 'onPressOut', 'onPressChange', 'onHoverChange', 'onHoverIn', 'onHoverOut',
  'onPointerDown', 'onPointerUp', 'onPointerMove', 'onContextMenu', 'onScroll', 'onWheel',
];

function takesPointer(node: ShellNode): boolean {
  if (node.isScrollable || node.props.focusable) return true;
  return POINTER_HANDLERS.some((name) => typeof node.props[name] === 'function');
}

/**
 * The parts of a surface that take pointer input: painted boxes and nodes with
 * pointer handlers. Clicks elsewhere go to whatever is below the surface.
 */
export function inputRegion(surface: ShellNode): Rect[] {
  const rects: Rect[] = [];
  const visit = (node: ShellNode, matrix: Matrix | null, clip: Rect) => {
    const style = node.style;
    if (style.display === 'none' || (style.opacity ?? 1) < 0.004) return;
    // pointerEvents="none": drawn, but clicks pass to whatever is below.
    if (node.props.pointerEvents === 'none') return;
    matrix = applyTransform(node, matrix);
    const bounds = intersect(boundsOf(node.rect, matrix), clip);
    const visible = bounds.width > 0 && bounds.height > 0;
    // box-none: not this box, but its children still take input
    if (visible && node.props.pointerEvents !== 'box-none' && (isPainted(node) || takesPointer(node))) {
      const x = Math.floor(bounds.x);
      const y = Math.floor(bounds.y);
      const rect = { x, y, width: Math.ceil(bounds.x + bounds.width) - x, height: Math.ceil(bounds.y + bounds.height) - y };
      if (!rects.some((r) => contains(r, rect))) rects.push(rect);
    }
    if (style.overflow === 'hidden' || style.overflow === 'scroll') {
      if (!visible) return;
      clip = bounds;
    }
    for (const child of node.layoutNode.children) visit(child.data, matrix, clip);
  };
  visit(surface, null, EVERYWHERE);
  return rects;
}

function isWithin(node: ShellNode, ancestor: ShellNode): boolean {
  for (let n: ShellNode | null = node; n; n = n.parent) {
    if (n === ancestor) return true;
  }
  return false;
}

function pathToSurface(node: ShellNode): ShellNode[] {
  const path: ShellNode[] = [];
  for (let n: ShellNode | null = node; n; n = n.parent) {
    path.push(n);
    if (n.type === 'surface') break;
  }
  return path;
}

function focusables(surface: ShellNode): ShellNode[] {
  const found: ShellNode[] = [];
  walkNodes(surface, (n) => {
    if (n.props.focusable && n.style.display !== 'none') found.push(n);
  });
  return found;
}

interface PointerState {
  surface: ShellNode;
  x: number;
  y: number;
}

export type CursorShape = 'default' | 'pointer' | 'text';

export class InputDispatcher {
  focused: ShellNode | null = null;
  cursor: CursorShape = 'default';
  private pointer: PointerState | null = null;
  private hovered: ShellNode[] = [];
  private pressed: { surface: ShellNode; path: ShellNode[]; button: number } | null = null;
  private autoFocused = new WeakSet<ShellNode>();

  pointerMove(surface: ShellNode, x: number, y: number): void {
    this.pointer = { surface, x, y };
    runDiscrete(() => {
      this.refreshHover();
      // A press captures the pointer, so drags keep working outside the node.
      const path = this.pressed?.surface === surface ? this.pressed.path : this.hovered;
      if (path.some((n) => n.props.onPointerMove)) {
        const button = this.pressed?.button ?? -1;
        bubble(path, 'onPointerMove', createEvent<PointerEvent>({ type: 'pointermove', x, y, button }));
      }
    });
  }

  pointerLeave(surface: ShellNode): void {
    if (this.pointer?.surface !== surface) return;
    this.pointer = null;
    runDiscrete(() => {
      this.releasePress(-1, -1);
      this.refreshHover();
    });
  }

  /** Re-evaluates what is under the pointer; call after layout changes. */
  refreshHover(): void {
    runDiscrete(() => this.updateHover());
  }

  private updateHover(): void {
    const pointer = this.pointer;
    const path = pointer && !pointer.surface.disposed ? nodesAt(pointer.surface, pointer.x, pointer.y) : [];
    const previous = this.hovered;
    this.hovered = path;
    for (const node of previous) {
      if (path.includes(node)) continue;
      node.setInteraction('hovered', false);
      call(node, 'onHoverChange', false);
      call(node, 'onHoverOut', undefined);
    }
    // Outermost first, like DOM pointerenter.
    for (let i = path.length - 1; i >= 0; i--) {
      if (previous.includes(path[i]!)) continue;
      path[i]!.setInteraction('hovered', true);
      call(path[i]!, 'onHoverChange', true);
      call(path[i]!, 'onHoverIn', undefined);
    }

    this.cursor = 'default';
    for (const node of path) {
      const shape = node.style.cursor ?? (node.props.pressable ? 'pointer' : undefined);
      if (shape) {
        this.cursor = shape;
        break;
      }
    }
  }

  pointerButton(surface: ShellNode, event: EventOf<'pointerbutton'>): void {
    runDiscrete(() => this.handleButton(surface, event));
  }

  private handleButton(surface: ShellNode, event: EventOf<'pointerbutton'>): void {
    const { x, y, button, pressed } = event;
    this.pointer = { surface, x, y };
    const path = nodesAt(surface, x, y);

    if (pressed && !contains(surface.rect, { x, y, width: 0, height: 0 })) {
      call(surface, 'onPressOutside', undefined);
      return;
    }
    if (pressed) {
      bubble(path, 'onPointerDown', createEvent<PointerEvent>({ type: 'pointerdown', x, y, button }));
      if (button === 2) bubble(path, 'onContextMenu', createEvent<PointerEvent>({ type: 'contextmenu', x, y, button }));
      // The first button to go down is the one that matters until it comes up.
      if (this.pressed) return;
      this.pressed = { surface, path, button };
      if (button === 0) {
        // Clicking elsewhere keeps the focus, so a launcher's list doesn't take typing away from its search field.
        const focusable = path.find((n) => n.props.focusable);
        if (focusable) this.focus(focusable);
        const event = createEvent<PointerEvent>({ type: 'pointerdown', x, y, button });
        for (const node of path) {
          node.setInteraction('pressed', true);
          call(node, 'onPressChange', true, event);
        }
        bubble(path, 'onPressIn', event);
      }
      return;
    }

    const press = this.pressed;
    if (press && press.button !== button) {
      bubble(path, 'onPointerUp', createEvent<PointerEvent>({ type: 'pointerup', x, y, button }));
      return;
    }
    this.releasePress(x, y);
    if (!press || press.surface !== surface || button !== 0) return;
    // A click lands on whatever was under both the press and the release.
    const clicked = path.filter((n) => press.path.includes(n) && !n.disposed);
    bubble(clicked, 'onClick', createEvent<PointerEvent>({ type: 'click', x, y, button }));
  }

  private releasePress(x: number, y: number): void {
    const press = this.pressed;
    this.pressed = null;
    if (!press) return;
    const { path, button } = press;
    bubble(path, 'onPointerUp', createEvent<PointerEvent>({ type: 'pointerup', x, y, button }));
    if (button !== 0) return;
    const event = createEvent<PointerEvent>({ type: 'pointerup', x, y, button });
    for (const node of path) {
      node.setInteraction('pressed', false);
      call(node, 'onPressChange', false, event);
    }
    bubble(path, 'onPressOut', event);
  }

  scroll(surface: ShellNode, deltaX: number, deltaY: number): void {
    if (this.pointer?.surface !== surface) return;
    const { x, y } = this.pointer;
    const path = nodesAt(surface, x, y);
    const event = createEvent<ScrollEvent>({ type: 'scroll', x, y, deltaX, deltaY });
    bubble(path, 'onScroll', event);
    if (!event.propagationStopped) bubble(path, 'onWheel', event);
    if (event.defaultPrevented) return;

    // Default action: scroll the innermost ScrollView that can still move that way.
    for (const node of path) {
      if (!node.isScrollable || node.disposed) continue;
      // A plain wheel scrolls horizontal lists too.
      const dx = node.props.scrollHorizontal && !deltaX ? deltaY : deltaX;
      const nextX = Math.min(node.maxScrollX, Math.max(0, node.scrollX + dx));
      const nextY = Math.min(node.maxScrollY, Math.max(0, node.scrollY + deltaY));
      if (nextX === node.scrollX && nextY === node.scrollY) continue;
      node.scrollX = nextX;
      node.scrollY = nextY;
      node.markDirty(true);
      break;
    }
  }

  key(surface: ShellNode, input: EventOf<'key'>): void {
    const focused = this.focused && !this.focused.disposed && isWithin(this.focused, surface) ? this.focused : null;
    const { type: _type, surfaceId: _surfaceId, pressed, ...fields } = input;
    const event = createEvent<KeyEvent>({ ...fields, type: pressed ? 'keydown' : 'keyup' });
    const path = pathToSurface(focused ?? surface);
    if (!pressed) {
      bubble(path, 'onKeyUp', event);
      return;
    }
    bubble(path, 'onKeyDown', event);

    if (event.key === 'Tab' && !event.defaultPrevented) {
      const list = focusables(surface);
      if (list.length === 0) return;
      const at = focused ? list.indexOf(focused) : -1;
      const step = event.shiftKey ? -1 : 1;
      this.focus(list[(at + step + list.length) % list.length] ?? list[0]!);
    }
  }

  focus(node: ShellNode | null): void {
    const previous = this.focused;
    if (previous === node) return;
    this.focused = node;
    previous?.setInteraction('focused', false);
    node?.setInteraction('focused', true);
    if (previous) call(previous, 'onFocusChange', false);
    if (node) call(node, 'onFocusChange', true);
  }

  /** After a commit: drops focus from vanished nodes and honors new `autoFocus` ones. */
  sync(root: ShellNode): void {
    const surfaces = collectSurfaces(root).filter((s) => s.props.visible !== false);
    const isShown = (node: ShellNode) => !node.disposed && surfaces.some((s) => isWithin(node, s));
    if (this.focused && !isShown(this.focused)) {
      // Hidden surfaces keep their state, so let autoFocus fire again when reshown.
      this.autoFocused.delete(this.focused);
      this.focus(null);
    }
    this.hovered = this.hovered.filter((n) => !n.disposed);
    if (this.pointer?.surface.disposed) this.pointer = null;
    if (this.pressed?.surface.disposed) this.pressed = null;

    for (const surface of surfaces) {
      for (const node of focusables(surface)) {
        if (!node.props.autoFocus || this.autoFocused.has(node)) continue;
        this.autoFocused.add(node);
        this.focus(node);
      }
    }
  }

  /** Call when a surface leaves the screen; its state must not outlive it. */
  surfaceGone(surface: ShellNode): void {
    if (this.pointer?.surface === surface) this.pointerLeave(surface);
    if (this.pressed?.surface === surface) this.pressed = null;
  }

  reset(): void {
    this.focused = null;
    this.pointer = null;
    this.pressed = null;
    this.hovered = [];
  }
}
