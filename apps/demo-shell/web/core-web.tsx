// What `@react-shell/core` resolves to in the browser bundle: @react-shell/web's DOM
// primitives, plus the parts of core's contract they don't cover yet.
import { useEffect, useMemo, useRef } from 'react';
import {
  DESKTOP_VIEWPORT,
  Input as WebInput,
  ScrollView as WebScrollView,
  Surface as WebSurface,
  Text as WebText,
  normalizeAnchor,
} from '@react-shell/web';
import type {
  InputProps,
  KeyEvent,
  ScrollViewProps,
  SurfaceAnchorSide,
  SurfaceProps,
  TextProps,
} from '../../../packages/core/src/types.ts';

export * from '@react-shell/web';
export { Icon } from './icons.tsx';

type DomKey = Pick<
  KeyboardEvent,
  'type' | 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'defaultPrevented' | 'preventDefault' | 'stopPropagation'
>;

/** A DOM key event in core's shape; `preventDefault` reaches the original. */
function toKeyEvent(event: DomKey): KeyEvent {
  let stopped = false;
  return {
    type: event.type === 'keyup' ? 'keyup' : 'keydown',
    key: event.key,
    text: event.key.length === 1 ? event.key : '',
    keysym: 0,
    keycode: 0,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => {
      stopped = true;
      event.stopPropagation();
    },
    get defaultPrevented() {
      return event.defaultPrevented;
    },
    get propagationStopped() {
      return stopped;
    },
  };
}

const INPUT_KEYS = new Set(['Enter', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

/** Core's Input prevents every key it consumes; a DOM input consumes them silently. */
function usedByInput(event: KeyboardEvent): boolean {
  if (!(event.target instanceof HTMLInputElement) || event.altKey) return false;
  if (event.key === 'Dead' || event.isComposing) return true;
  return INPUT_KEYS.has(event.key) || (event.key.length === 1 && !event.ctrlKey && !event.metaKey);
}

/** Layer-shell centres a surface on any axis it isn't anchored to; CSS has to be told. */
function centerFreeAxis({ anchor, margin, width, height }: SurfaceProps): Pick<SurfaceProps, 'anchor' | 'margin'> {
  const sides = normalizeAnchor(anchor);
  if (sides.size === 0) return { anchor, margin };
  const box =
    typeof margin === 'number' ? { top: margin, right: margin, bottom: margin, left: margin } : { ...margin };
  if (!sides.has('left') && !sides.has('right') && typeof width === 'number') {
    sides.add('left');
    box.left = (DESKTOP_VIEWPORT.width - width) / 2;
  }
  if (!sides.has('top') && !sides.has('bottom') && typeof height === 'number') {
    sides.add('top');
    box.top = (DESKTOP_VIEWPORT.height - height) / 2;
  }
  return { anchor: [...sides] as SurfaceAnchorSide[], margin: box };
}

export function Surface({ onKeyDown, style, ...props }: SurfaceProps) {
  const { id, visible = true, keyboardInteractivity } = props;
  const takesKeys = visible && keyboardInteractivity !== 'none';
  const handler = useRef(onKeyDown);
  handler.current = onKeyDown;

  // The compositor gives a mapped surface the keyboard; here the window stands in for it.
  const listens = takesKeys && onKeyDown != null;
  useEffect(() => {
    if (!listens) return;
    const listener = (event: KeyboardEvent) => {
      if (!usedByInput(event)) handler.current?.(toKeyEvent(event));
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [listens]);

  // Surfaces stay mounted while hidden, so `autoFocus` alone only works once.
  useEffect(() => {
    if (!takesKeys || !id) return;
    document.getElementById(id)?.querySelector<HTMLInputElement>('[data-shell-input]')?.focus();
  }, [takesKeys, id]);

  return <WebSurface {...props} {...centerFreeAxis(props)} style={style as never} />;
}

export function Text({ style, numberOfLines, ellipsize, ...props }: TextProps) {
  // As style fields these survive the primitive's imperative style pass; as props they don't.
  const merged = useMemo(
    () => (numberOfLines || ellipsize ? [style, { numberOfLines, ellipsize }].flat() : style),
    [style, numberOfLines, ellipsize],
  );
  return <WebText {...props} style={merged as never} />;
}

export function Input({ onKeyDown, onSubmit, ...props }: InputProps) {
  // Core skips `onSubmit` when `onKeyDown` already handled the key.
  const handled = useRef(false);
  return (
    <WebInput
      {...props}
      style={props.style as never}
      onKeyDown={(event) => {
        const key = toKeyEvent(event as unknown as DomKey);
        onKeyDown?.(key);
        handled.current = key.defaultPrevented;
      }}
      onSubmit={() => {
        if (!handled.current) onSubmit?.();
      }}
    />
  );
}

export function ScrollView({ horizontal, className, style, children }: ScrollViewProps) {
  return (
    <WebScrollView className={`${horizontal ? 'flex-row ' : ''}${className ?? ''}`} style={style as never}>
      {children}
    </WebScrollView>
  );
}
