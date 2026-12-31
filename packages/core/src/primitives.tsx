import { Children, Component, createContext, createElement, useContext, useEffect, useState, useRef, type ReactElement, type ReactNode } from 'react';
import { measureImage } from './nodes.ts';
import { useOutputs } from './outputs.ts';
import type {
  IconProps,
  ImageProps,
  InputProps,
  KeyEvent,
  PlatformPrimitives,
  PointerEvent,
  PressableProps,
  ScrollViewProps,
  ShellProps,
  SurfaceProps,
  TextProps,
  ViewProps,
} from './types.ts';

const join = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ') || undefined;

// ---------------------------------------------------------------- native (Wayland) implementations

const RETRY_MS = 5000;

interface BoundaryProps {
  /** Shown instead of children that threw. */
  fallback?: (error: unknown) => ReactNode;
  children?: ReactNode;
}

/** Confines a crash, so that a bug in one widget doesn't take down the whole desktop. The container logs it. */
class ErrorBoundary extends Component<BoundaryProps, { failure: { error: unknown } | null }> {
  override state = { failure: null as { error: unknown } | null };
  private failedAt = 0;

  static getDerivedStateFromError(error: unknown) {
    return { failure: { error } };
  }
  override componentDidCatch() {
    this.failedAt = performance.now();
  }
  override componentDidUpdate(previous: BoundaryProps) {
    // New children may work, but don't try each time a clock ticks.
    if (!this.state.failure || previous.children === this.props.children) return;
    if (performance.now() - this.failedAt > RETRY_MS) this.setState({ failure: null });
  }
  override render() {
    const { failure } = this.state;
    if (failure) return this.props.fallback?.(failure.error) ?? null;
    return this.props.children;
  }
}

/** Fits the surface it replaces the content of, so that its size and exclusive zone stay. */
function crashNotice(error: unknown) {
  return createElement(
    'shell-view',
    { className: 'flex-row items-center justify-center w-full h-full min-h-[28px] px-3 rounded-lg overflow-hidden bg-rose-950/90' },
    createElement('shell-text', {
      className: 'text-xs text-rose-200',
      numberOfLines: 1,
      children: `Crashed: ${error instanceof Error ? error.message : String(error)}`,
    } as object),
  );
}

/** For errors above a `<Surface>`, in the component that renders it: the others stay. */
function NativeShell({ children }: ShellProps) {
  return createElement(
    'shell-root',
    null,
    Children.map(children, (child) => createElement(ErrorBoundary, null, child)),
  );
}

const guarded = (children: ReactNode) => createElement(ErrorBoundary, { fallback: crashNotice }, children);

function NativeSurface(props: SurfaceProps): ReactElement {
  if (props.output === 'all') return createElement(SurfacePerOutput, props);
  return createElement('shell-surface', props as object, guarded(props.children));
}

function SurfacePerOutput(props: SurfaceProps) {
  const outputs = useOutputs();
  return outputs.map((output) =>
    createElement('shell-surface', { ...props, key: output.name, output: output.name } as object, guarded(props.children)),
  ) as unknown as ReactElement;
}

function NativeView(props: ViewProps) {
  return createElement('shell-view', props as object, props.children);
}

function NativeText(props: TextProps) {
  return createElement('shell-text', props as object, props.children);
}

function NativePressable({
  className,
  hoverClassName,
  pressedClassName,
  style,
  animatedStyle,
  onPress,
  onClick,
  onHoverChange,
  onScroll,
  onWheel,
  onKeyDown,
  onKeyUp,
  onHoverIn,
  onHoverOut,
  onPressIn,
  onPressOut,
  onPointerDown,
  onPointerUp,
  onPointerMove,
  onContextMenu,
  disabled = false,
  children,
  // data-* and aria-*, for class variants.
  ...attributes
}: PressableProps) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  return createElement(
    'shell-view',
    {
      ...attributes,
      disabled,
      className: join(className, !disabled && hovered && hoverClassName, !disabled && pressed && pressedClassName),
      style,
      animatedStyle,
      pressable: !disabled,
      onHoverChange: (next: boolean) => {
        setHovered(next);
        if (!next) setPressed(false);
        if (disabled && next) return;
        onHoverChange?.(next);
        (next ? onHoverIn : onHoverOut)?.();
      },
      onPressIn: disabled ? undefined : onPressIn,
      onPressOut,
      onPointerDown: disabled ? undefined : onPointerDown,
      onPointerUp,
      onPointerMove: disabled ? undefined : onPointerMove,
      onContextMenu: disabled ? undefined : onContextMenu,
      onWheel: disabled ? undefined : onWheel,
      onPressChange: disabled ? undefined : setPressed,
      onClick:
        disabled || (!onPress && !onClick)
          ? undefined
          : (event: PointerEvent) => {
              onPress?.(event);
              onClick?.(event);
            },
      onScroll: disabled ? undefined : onScroll,
      onKeyDown: disabled ? undefined : onKeyDown,
      onKeyUp: disabled ? undefined : onKeyUp,
    } as object,
    children,
  );
}

const PLACEHOLDER_COLOR = '#64748b';

function NativeInput({
  value,
  onChangeText,
  onSubmit,
  onKeyDown,
  placeholder,
  autoFocus,
  className,
  style,
  caretColor,
  caretWidth,
  caretFlashMs = 1000,
}: InputProps) {
  const [focused, setFocused] = useState(false);
  // Qt blinks the caret (QStyleHints::cursorFlashTime: on half, off half) and shows it
  // again at once on every edit or caret move.
  const [blink, setBlink] = useState({ on: true, epoch: 0 });
  useEffect(() => {
    if (!focused || caretFlashMs <= 0) return;
    const id = setInterval(() => setBlink((b) => ({ on: !b.on, epoch: b.epoch })), caretFlashMs / 2);
    return () => clearInterval(id);
  }, [focused, caretFlashMs, blink.epoch]);
  const [edit, setEdit] = useState(() => ({ value, cursor: Array.from(value).length }));
  const chars = Array.from(value);
  // A value we didn't produce (cleared or replaced by the owner) puts the caret at the end.
  const cursor = edit.value === value ? Math.min(edit.cursor, chars.length) : chars.length;

  // Key events can outrun rendering, so the handler reads the latest values from a ref.
  const latest = useRef({ value, cursor });
  latest.current = { value, cursor };

  const handleKeyDown = (event: KeyEvent) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;

    const current = Array.from(latest.current.value);
    let at = latest.current.cursor;
    const commit = (next: string[], nextCursor: number) => {
      const text = next.join('');
      const changed = text !== latest.current.value;
      latest.current = { value: text, cursor: nextCursor };
      setEdit({ value: text, cursor: nextCursor });
      setBlink((b) => ({ on: true, epoch: b.epoch + 1 }));
      if (changed) onChangeText(text);
      event.preventDefault();
    };
    const wordStart = () => {
      let i = at;
      while (i > 0 && current[i - 1] === ' ') i--;
      while (i > 0 && current[i - 1] !== ' ') i--;
      return i;
    };

    if (event.key === 'Enter') {
      onSubmit?.();
      event.preventDefault();
    } else if (event.key === 'Backspace') {
      const from = event.ctrlKey ? wordStart() : Math.max(0, at - 1);
      current.splice(from, at - from);
      commit(current, from);
    } else if (event.key === 'Delete') {
      current.splice(at, 1);
      commit(current, at);
    } else if (event.key === 'ArrowLeft') {
      commit(current, Math.max(0, at - 1));
    } else if (event.key === 'ArrowRight') {
      commit(current, Math.min(current.length, at + 1));
    } else if (event.key === 'Home' || (event.ctrlKey && event.key === 'a')) {
      commit(current, 0);
    } else if (event.key === 'End' || (event.ctrlKey && event.key === 'e')) {
      commit(current, current.length);
    } else if (event.ctrlKey && event.key === 'u') {
      current.splice(0, at);
      commit(current, 0);
    } else if (event.ctrlKey && event.key === 'w') {
      const from = wordStart();
      current.splice(from, at - from);
      commit(current, from);
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey && event.text && !/[\u0000-\u001f\u007f]/.test(event.text)) {
      const inserted = Array.from(event.text);
      current.splice(at, 0, ...inserted);
      commit(current, at + inserted.length);
    }
  };

  const showPlaceholder = value === '';

  return createElement(
    'shell-view',
    {
      className: join('flex-row items-center overflow-hidden cursor-text', className),
      style,
      focusable: true,
      autoFocus,
      onFocusChange: setFocused,
      onKeyDown: handleKeyDown,
    } as object,
    createElement('shell-text', {
      className: 'flex-1',
      numberOfLines: 1,
      ellipsize: false,
      // UTF-16 offset of the caret within the text; -1 hides it.
      caretIndex: focused ? chars.slice(0, cursor).join('').length : -1,
      caretHidden: focused && caretFlashMs > 0 && !blink.on,
      caretColor,
      caretWidth,
      style: showPlaceholder ? { color: PLACEHOLDER_COLOR } : undefined,
      children: showPlaceholder ? (placeholder ?? '') : value,
    } as object),
  );
}

function NativeScrollView({ className, style, horizontal, onScroll, children }: ScrollViewProps) {
  return createElement(
    'shell-view',
    {
      className: join(horizontal && 'flex-row', className, 'overflow-scroll'),
      style,
      onScroll,
      scrollHorizontal: horizontal,
    } as object,
    children,
  );
}

function NativeIcon(props: IconProps) {
  return createElement('shell-icon', props as object);
}

function NativeImage({ fallback, ...props }: ImageProps): ReactElement {
  if (fallback !== undefined && !(props.src && measureImage(props.src))) return fallback as ReactElement;
  return createElement('shell-image', props as object);
}

export const nativePrimitives: PlatformPrimitives = {
  Shell: NativeShell,
  Surface: NativeSurface,
  View: NativeView,
  Text: NativeText,
  Pressable: NativePressable,
  Input: NativeInput,
  ScrollView: NativeScrollView,
  Icon: NativeIcon,
  Image: NativeImage,
};

// ---------------------------------------------------------------- platform selection

export const PlatformPrimitivesContext = createContext<Partial<PlatformPrimitives> | null>(null);

let globalPrimitives: Partial<PlatformPrimitives> | null = null;

/** Replaces the primitives app-wide (e.g. with DOM ones). `null` restores the Wayland defaults. */
export function setPlatformPrimitives(primitives: Partial<PlatformPrimitives> | null): void {
  globalPrimitives = primitives;
}

/** Replaces the primitives for a subtree. Takes precedence over `setPlatformPrimitives`. */
export function PlatformProvider({
  primitives,
  children,
}: {
  primitives: Partial<PlatformPrimitives>;
  children?: ReactNode;
}) {
  return createElement(PlatformPrimitivesContext.Provider, { value: primitives }, children);
}

function universal<K extends keyof PlatformPrimitives>(name: K) {
  const Component = (props: Parameters<Extract<PlatformPrimitives[K], (props: any) => any>>[0]): ReactElement => {
    const scoped = useContext(PlatformPrimitivesContext);
    const Implementation = scoped?.[name] ?? globalPrimitives?.[name] ?? nativePrimitives[name];
    return createElement(Implementation as any, props as any);
  };
  Component.displayName = name;
  return Component;
}

export const Shell: (props: ShellProps) => ReactElement = universal('Shell') as any;
export const Surface: (props: SurfaceProps) => ReactElement = universal('Surface') as any;
export const View: (props: ViewProps) => ReactElement = universal('View') as any;
export const Text: (props: TextProps) => ReactElement = universal('Text') as any;
export const Pressable: (props: PressableProps) => ReactElement = universal('Pressable') as any;
export const Input: (props: InputProps) => ReactElement = universal('Input') as any;
export const ScrollView: (props: ScrollViewProps) => ReactElement = universal('ScrollView') as any;
export const Icon: (props: IconProps) => ReactElement = universal('Icon') as any;
export const Image: (props: ImageProps) => ReactElement = universal('Image') as any;
