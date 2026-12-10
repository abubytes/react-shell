// DOM events in the shape that `@react-shell/core` gives its handlers.
import type { HTMLAttributes } from "react";
import type { KeyEvent, PointerEvent, ScrollEvent, ShellEvent, ViewProps } from "./types.ts";

/** What React's and the DOM's own events have in common. */
type Dom<T extends Event> = Pick<T, "preventDefault" | "stopPropagation" | "defaultPrevented">;
type MouseLike = Dom<MouseEvent> & { clientX: number; clientY: number; target: unknown };
type KeyLike = Dom<KeyboardEvent> &
  Pick<KeyboardEvent, "type" | "key" | "repeat" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

/** `preventDefault` and `stopPropagation` reach the original event. */
function shellEvent<T extends ShellEvent>(
  dom: Dom<Event>,
  fields: Omit<T, "preventDefault" | "stopPropagation" | "defaultPrevented" | "propagationStopped">,
): T {
  let stopped = false;
  return {
    ...fields,
    preventDefault: () => dom.preventDefault(),
    stopPropagation() {
      stopped = true;
      dom.stopPropagation();
    },
    get defaultPrevented() {
      return dom.defaultPrevented;
    },
    get propagationStopped() {
      return stopped;
    },
  } as unknown as T;
}

/** Position in the surface's own pixels, however the preview is scaled. */
function position({ target, clientX, clientY }: MouseLike): { x: number; y: number } {
  const surface = target instanceof Element ? target.closest<HTMLElement>("[data-shell-surface]") : null;
  if (!surface) return { x: clientX, y: clientY };
  const box = surface.getBoundingClientRect();
  return {
    x: (clientX - box.left) * (surface.offsetWidth / box.width || 1),
    y: (clientY - box.top) * (surface.offsetHeight / box.height || 1),
  };
}

export function toPointerEvent(type: PointerEvent["type"], event: MouseLike & { button: number }): PointerEvent {
  return shellEvent<PointerEvent>(event, { type, ...position(event), button: event.button });
}

export function toScrollEvent(event: MouseLike & { deltaX: number; deltaY: number }): ScrollEvent {
  return shellEvent<ScrollEvent>(event, {
    type: "scroll",
    ...position(event),
    deltaX: event.deltaX,
    deltaY: event.deltaY,
  });
}

export function toKeyEvent(event: KeyLike): KeyEvent {
  return shellEvent<KeyEvent>(event, {
    type: event.type === "keyup" ? "keyup" : "keydown",
    key: event.key,
    text: event.key.length === 1 && !event.ctrlKey && !event.metaKey ? event.key : "",
    keysym: 0,
    repeat: event.repeat,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
  });
}

const INPUT_KEYS = new Set(["Enter", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "Home", "End"]);

/** Core's Input prevents every key it consumes; a DOM input consumes them silently. */
export function usedByInput(event: KeyboardEvent): boolean {
  if (!(event.target instanceof HTMLInputElement) || event.altKey) return false;
  if (event.key === "Dead" || event.isComposing) return true;
  return INPUT_KEYS.has(event.key) || (event.key.length === 1 && !event.ctrlKey && !event.metaKey);
}

type EventHandlers = Pick<
  ViewProps,
  | "onHoverIn" | "onHoverOut" | "onHoverChange" | "onPressIn" | "onPressOut" | "onPointerDown" | "onPointerUp" | "onPointerMove"
  | "onContextMenu" | "onScroll" | "onWheel" | "onKeyDown" | "onKeyUp"
>;

/** DOM handlers for everything but clicks. */
export function domHandlers(props: EventHandlers): HTMLAttributes<HTMLElement> {
  const { onHoverIn, onHoverOut, onHoverChange, onPressIn, onPressOut, onPointerMove, onScroll, onWheel, onKeyDown, onKeyUp } = props;
  const { onPointerDown, onPointerUp, onContextMenu } = props;
  return {
    onPointerEnter: (onHoverChange || onHoverIn) && (() => {
      onHoverChange?.(true);
      onHoverIn?.();
    }),
    onPointerLeave: (onHoverChange || onHoverOut) && (() => {
      onHoverChange?.(false);
      onHoverOut?.();
    }),
    onPointerDown: onPressIn || onPointerMove || onPointerDown
      ? (event) => {
          onPointerDown?.(toPointerEvent("pointerdown", event));
          if (event.button !== 0) return;
          // Keeps a drag going outside of the element.
          if (onPointerMove) event.currentTarget.setPointerCapture(event.pointerId);
          onPressIn?.(toPointerEvent("pointerdown", event));
        }
      : undefined,
    onPointerUp: onPressOut || onPointerUp
      ? (event) => {
          onPointerUp?.(toPointerEvent("pointerup", event));
          if (event.button === 0) onPressOut?.(toPointerEvent("pointerup", event));
        }
      : undefined,
    onContextMenu: onContextMenu && ((event) => {
      // Instead of the browser's own menu.
      event.preventDefault();
      onContextMenu(toPointerEvent("contextmenu", event));
    }),
    onPointerMove: onPointerMove && ((event) => onPointerMove(toPointerEvent("pointermove", event))),
    onWheel: (onScroll || onWheel) && ((event) => {
      const scroll = toScrollEvent(event);
      onScroll?.(scroll);
      if (!scroll.propagationStopped) onWheel?.(scroll);
    }),
    onKeyDown: onKeyDown && ((event) => onKeyDown(toKeyEvent(event))),
    onKeyUp: onKeyUp && ((event) => onKeyUp(toKeyEvent(event))),
  };
}
