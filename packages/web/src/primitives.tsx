import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import type { AnimatedStyleHandle } from "@react-shell/animation";
import { hasVariants, mergeStyles, resolveVariants, styleToCss, usesFlag, type ShellStyle } from "@react-shell/style";
import {
  DESKTOP_VIEWPORT,
  SURFACE_LAYER_Z_INDEX,
  type IconProps,
  type ImageProps,
  type InputProps,
  type PressableProps,
  type ScrollViewProps,
  type ShellContextValue,
  type ShellProps,
  type SurfaceAnchor,
  type SurfaceAnchorSide,
  type SurfaceLayer,
  type SurfaceMargin,
  type StyleProp,
  type SurfaceProps,
  type TextProps,
  type ViewProps,
} from "./types.ts";
import { domHandlers, toKeyEvent, toPointerEvent, usedByInput } from "./events.ts";

const ShellContext = createContext<ShellContextValue | null>(null);

function isAnimatedStyleHandle(
  value: unknown,
): value is AnimatedStyleHandle<Record<string, string | number>> {
  return (
    typeof value === "object" &&
    value !== null &&
    "__isAnimatedStyle" in value &&
    (value as AnimatedStyleHandle<unknown>).__isAnimatedStyle === true
  );
}

export function useShellContext(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) {
    return {
      platform: "web",
      inspectorEnabled: false,
      viewportWidth: DESKTOP_VIEWPORT.width,
      viewportHeight: DESKTOP_VIEWPORT.height,
    };
  }
  return ctx;
}

export interface ShellProviderProps extends ShellProps {
  inspectorEnabled?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
}

export function Shell({
  children,
  inspectorEnabled = false,
  viewportWidth = DESKTOP_VIEWPORT.width,
  viewportHeight = DESKTOP_VIEWPORT.height,
}: ShellProviderProps) {
  const value = useMemo<ShellContextValue>(
    () => ({
      platform: "web",
      inspectorEnabled,
      viewportWidth,
      viewportHeight,
    }),
    [inspectorEnabled, viewportWidth, viewportHeight],
  );

  return (
    <ShellContext.Provider value={value}>
      <div
        data-shell-root
        data-platform="web"
        style={{ position: "relative", width: "100%", height: "100%" }}
      >
        {children}
      </div>
    </ShellContext.Provider>
  );
}

const ANCHOR_SIDES: SurfaceAnchorSide[] = ["top", "bottom", "left", "right"];

export function normalizeAnchor(anchor?: SurfaceAnchor): Set<SurfaceAnchorSide> {
  const set = new Set<SurfaceAnchorSide>();
  if (!anchor) {
    return set;
  }
  if (Array.isArray(anchor)) {
    for (const side of anchor) {
      set.add(side);
    }
    return set;
  }
  for (const side of ANCHOR_SIDES) {
    if (anchor[side]) {
      set.add(side);
    }
  }
  return set;
}

function expandMargin(margin?: SurfaceMargin): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  if (margin == null) {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  if (typeof margin === "number") {
    return { top: margin, right: margin, bottom: margin, left: margin };
  }
  return {
    top: margin.top ?? 0,
    right: margin.right ?? 0,
    bottom: margin.bottom ?? 0,
    left: margin.left ?? 0,
  };
}

function scalePx(value: number, viewport: number): string {
  return `${(value / viewport) * 100}%`;
}

export function surfaceLayoutStyle(
  props: Pick<
    SurfaceProps,
    "anchor" | "width" | "height" | "margin" | "exclusiveZone" | "layer"
  >,
  viewportWidth: number,
  viewportHeight: number,
): CSSProperties {
  const anchors = normalizeAnchor(props.anchor);
  const margin = expandMargin(props.margin);
  const layer: SurfaceLayer = props.layer ?? "top";
  const zIndex = SURFACE_LAYER_Z_INDEX[layer];

  const style: CSSProperties = {
    position: "absolute",
    zIndex,
    boxSizing: "border-box",
    pointerEvents: props.layer === "background" ? "none" : "auto",
  };

  const hasAnchor = anchors.size > 0;

  if (!hasAnchor) {
    style.top = "50%";
    style.left = "50%";
    style.transform = "translate(-50%, -50%)";
    if (props.width === "100%") {
      style.width = "min(92%, 640px)";
    } else if (typeof props.width === "number") {
      style.width = scalePx(props.width, viewportWidth);
    }
    if (props.height === "100%") {
      style.maxHeight = "80%";
    } else if (typeof props.height === "number") {
      style.height = scalePx(props.height, viewportHeight);
    }
    return style;
  }

  if (anchors.has("top")) {
    style.top = scalePx(margin.top, viewportHeight);
  }
  if (anchors.has("bottom")) {
    style.bottom = scalePx(margin.bottom, viewportHeight);
  }
  if (anchors.has("left")) {
    style.left = scalePx(margin.left, viewportWidth);
  }
  if (anchors.has("right")) {
    style.right = scalePx(margin.right, viewportWidth);
  }

  if (anchors.has("top") && anchors.has("left") && anchors.has("right")) {
    style.width = "100%";
    if (typeof props.height === "number") {
      style.height = scalePx(props.height, viewportHeight);
    } else if (props.height === "100%") {
      style.height = scalePx(viewportHeight, viewportHeight);
    } else if (props.exclusiveZone != null && props.exclusiveZone > 0) {
      style.height = scalePx(props.exclusiveZone, viewportHeight);
    }
  } else if (anchors.has("top") && anchors.has("right") && !anchors.has("left")) {
    if (typeof props.width === "number") {
      style.width = scalePx(props.width, viewportWidth);
    } else if (props.width === "100%") {
      style.width = scalePx(420, viewportWidth);
    }
    if (typeof props.height === "number") {
      style.height = scalePx(props.height, viewportHeight);
    }
  } else {
    if (props.width === "100%") {
      if (anchors.has("left") && anchors.has("right")) {
        style.width = "100%";
      } else {
        style.width = "100%";
      }
    } else if (typeof props.width === "number") {
      style.width = scalePx(props.width, viewportWidth);
    }
    if (props.height === "100%") {
      style.height = "100%";
    } else if (typeof props.height === "number") {
      style.height = scalePx(props.height, viewportHeight);
    }
  }

  if (
    props.exclusiveZone != null &&
    props.exclusiveZone > 0 &&
    anchors.has("bottom") &&
    anchors.has("left") &&
    anchors.has("right")
  ) {
    style.height = scalePx(props.exclusiveZone, viewportHeight);
    style.width = "100%";
  }

  return style;
}

const UNITLESS = new Set(["opacity", "zIndex", "flexGrow", "flexShrink", "fontWeight", "aspectRatio", "WebkitLineClamp"]);

function applyAnimatedStyle(
  el: HTMLElement | null,
  animatedStyle: ViewProps["animatedStyle"],
  baseStyle: CSSProperties,
) {
  if (!el) {
    return () => {};
  }

  // styleToCss emits Yoga defaults for every call; an animation tick must only
  // write the properties it actually drives, or it clobbers the static style.
  const defaults = styleToCss({} as ShellStyle) as Record<string, unknown>;
  const driven = new Set<string>();
  const apply = ({ transform, ...partial }: Record<string, unknown>) => {
    const css: Record<string, unknown> = styleToCss(
      (typeof transform === "object" ? { ...partial, transform } : partial) as ShellStyle,
    );
    if (typeof transform === "string") css.transform = transform;
    for (const [key, value] of Object.entries(css)) {
      if (defaults[key] === value && !driven.has(key)) continue;
      driven.add(key);
      const cssKey = key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      el.style.setProperty(cssKey, typeof value === "number" && !UNITLESS.has(key) ? `${value}px` : String(value));
    }
  };

  Object.assign(el.style, baseStyle as Record<string, string>);
  if (animatedStyle && isAnimatedStyleHandle(animatedStyle)) {
    apply(animatedStyle.evaluate() as Record<string, unknown>);
    return animatedStyle.subscribe((next) => apply(next as Record<string, unknown>));
  }
  return () => {};
}

function useDomStyle(
  ref: { current: HTMLElement | null },
  className: string | undefined,
  style: StyleProp | undefined,
  animatedStyle: ViewProps["animatedStyle"],
  extra?: CSSProperties,
) {
  const baseCss = useMemo(
    () => ({ ...extra, ...styleToCss(mergeStyles(className, style)) }),
    [className, style, extra],
  );

  useEffect(() => {
    return applyAnimatedStyle(ref.current, animatedStyle, baseCss);
  }, [ref, animatedStyle, baseCss]);
}

/** Layer-shell centres a surface along any axis it isn't anchored to; CSS has to be told. */
function centerFreeAxis(
  { anchor, margin, width, height }: Pick<SurfaceProps, "anchor" | "margin" | "width" | "height">,
  viewportWidth: number,
  viewportHeight: number,
): Pick<SurfaceProps, "anchor" | "margin"> {
  const sides = normalizeAnchor(anchor);
  if (sides.size === 0) return { anchor, margin };
  const box = expandMargin(margin);
  if (!sides.has("left") && !sides.has("right") && typeof width === "number") {
    sides.add("left");
    box.left = (viewportWidth - width) / 2;
  }
  if (!sides.has("top") && !sides.has("bottom") && typeof height === "number") {
    sides.add("top");
    box.top = (viewportHeight - height) / 2;
  }
  return { anchor: [...sides], margin: box };
}

export function Surface({
  id,
  layer = "top",
  anchor,
  width,
  height,
  exclusiveZone,
  margin,
  keyboardInteractivity = "none",
  visible = true,
  className,
  style,
  onKeyDown,
  onKeyUp,
  children,
}: SurfaceProps) {
  const { inspectorEnabled, viewportWidth, viewportHeight } = useShellContext();

  // The compositor gives a surface that wants it the keyboard; here the window stands in for it.
  const ref = useRef<HTMLDivElement>(null);
  const takesKeys = visible && keyboardInteractivity !== "none";
  const handlers = useRef({ onKeyDown, onKeyUp });
  handlers.current = { onKeyDown, onKeyUp };
  const listens = takesKeys && (onKeyDown ?? onKeyUp) != null;
  useEffect(() => {
    if (!listens) return;
    const listener = (event: KeyboardEvent) => {
      if (usedByInput(event)) return;
      const { onKeyDown, onKeyUp } = handlers.current;
      (event.type === "keyup" ? onKeyUp : onKeyDown)?.(toKeyEvent(event));
    };
    window.addEventListener("keydown", listener);
    window.addEventListener("keyup", listener);
    return () => {
      window.removeEventListener("keydown", listener);
      window.removeEventListener("keyup", listener);
    };
  }, [listens]);
  // Surfaces stay mounted while hidden, so `autoFocus` alone only works once.
  useEffect(() => {
    if (takesKeys) ref.current?.querySelector<HTMLInputElement>("[data-shell-input][data-auto-focus]")?.focus();
  }, [takesKeys]);

  const layout = surfaceLayoutStyle(
    {
      width,
      height,
      exclusiveZone,
      layer,
      ...centerFreeAxis({ anchor, margin, width, height }, viewportWidth, viewportHeight),
    },
    viewportWidth,
    viewportHeight,
  );

  const combined: CSSProperties = {
    ...styleToCss(mergeStyles(className, style)),
    ...layout,
    display: visible ? undefined : "none",
  };

  return (
    <div
      ref={ref}
      id={id}
      data-shell-surface
      data-layer={layer}
      data-keyboard-interactivity={keyboardInteractivity}
      data-exclusive-zone={exclusiveZone ?? undefined}
      className={className}
      style={{
        ...combined,
        outline: inspectorEnabled ? "1px dashed rgba(96, 165, 250, 0.85)" : undefined,
        outlineOffset: inspectorEnabled ? "2px" : undefined,
      }}
    >
      <div style={{ position: "relative", zIndex: 1, width: "100%", height: "100%" }}>
        {children}
      </div>
    </div>
  );
}

type DomEvents = Pick<HTMLAttributes<HTMLElement>, "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onPointerUp" | "onFocus" | "onBlur">;

/** Both handlers, of every event either has. */
function chain(first: DomEvents, second: HTMLAttributes<HTMLElement>): HTMLAttributes<HTMLElement> {
  const all = { ...second } as Record<string, unknown>;
  for (const [name, handler] of Object.entries(first) as [string, (event: unknown) => void][]) {
    const other = all[name] as ((event: unknown) => void) | undefined;
    all[name] = (event: unknown) => {
      handler(event);
      other?.(event);
    };
  }
  return all as HTMLAttributes<HTMLElement>;
}

/** Splits off `data-*` and `aria-*`, which class variants may depend on. */
function splitAttributes<T extends object>(props: T): { attributes: Record<string, string>; rest: T } {
  const attributes: Record<string, string> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!/^(data|aria)-/.test(key)) rest[key] = value;
    else if (value !== undefined && value !== null) attributes[key] = String(value);
  }
  return { attributes, rest: rest as T };
}

/** Resolves `hover:` and the other variants in a class string, as `tw()` does natively. */
function useVariants(className: string | undefined, disabled: boolean | undefined, attributes: Record<string, string>) {
  const [state, setState] = useState({ hovered: false, pressed: false, focused: false });
  const set = (change: Partial<typeof state>) => setState((before) => ({ ...before, ...change }));
  const handlers: DomEvents = {};
  if (usesFlag(className, "hovered") || usesFlag(className, "pressed")) {
    handlers.onPointerEnter = () => set({ hovered: true });
    handlers.onPointerLeave = () => set({ hovered: false, pressed: false });
  }
  if (usesFlag(className, "pressed")) {
    handlers.onPointerDown = (event) => event.button === 0 && set({ pressed: true });
    handlers.onPointerUp = () => set({ pressed: false });
  }
  if (usesFlag(className, "focused")) {
    handlers.onFocus = () => set({ focused: true });
    handlers.onBlur = () => set({ focused: false });
  }
  const resolved = className && hasVariants(className) ? resolveVariants(className, { ...state, disabled, attributes }) : className;
  return { resolved, handlers };
}

export function View({ className, style, animatedStyle, onClick, children, ...others }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { attributes, rest: events } = splitAttributes(others);
  const { resolved, handlers } = useVariants(className, false, attributes);
  useDomStyle(ref, resolved, style, animatedStyle);

  return (
    <div
      ref={ref}
      data-shell-view
      {...attributes}
      className={className}
      style={styleToCss(mergeStyles(resolved, style))}
      onClick={onClick && ((event) => onClick(toPointerEvent("click", event)))}
      {...chain(handlers, domHandlers(events))}
    >
      {children}
    </div>
  );
}

export function Text({ className, style, animatedStyle, numberOfLines, ellipsize, children }: TextProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const merged = useMemo<StyleProp | undefined>(
    () => (numberOfLines || ellipsize !== undefined ? [style ?? null, { numberOfLines, ellipsize }].flat() : style),
    [style, numberOfLines, ellipsize],
  );
  useDomStyle(ref, className, merged, animatedStyle);

  return (
    <span ref={ref} data-shell-text className={className} style={styleToCss(mergeStyles(className, merged))}>
      {children}
    </span>
  );
}

export function Pressable({
  className,
  hoverClassName,
  pressedClassName,
  style,
  animatedStyle,
  onPress,
  onClick,
  disabled,
  children,
  ...others
}: PressableProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const { attributes, rest: events } = splitAttributes(others);
  const { resolved, handlers: variantHandlers } = useVariants(className, disabled, attributes);

  const resolvedClass = [
    resolved,
    hovered && !disabled ? hoverClassName : null,
    pressed && !disabled ? pressedClassName : null,
  ]
    .filter(Boolean)
    .join(" ");

  useDomStyle(ref, resolvedClass || undefined, style, animatedStyle);
  const handlers = chain(variantHandlers, domHandlers(disabled ? {} : events));

  return (
    <button
      ref={ref}
      type="button"
      data-shell-pressable
      {...attributes}
      className={resolvedClass || undefined}
      disabled={disabled}
      style={{
        border: "none",
        background: "transparent",
        padding: 0,
        cursor: disabled ? "not-allowed" : "pointer",
        ...styleToCss(mergeStyles(resolvedClass || undefined, style)),
      }}
      onClick={(event) => {
        if (disabled) {
          return;
        }
        const click = toPointerEvent("click", event);
        onPress?.(click);
        onClick?.(click);
      }}
      {...handlers}
      onPointerDown={(event) => {
        if (!disabled) setPressed(true);
        handlers.onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        setPressed(false);
        handlers.onPointerUp?.(event);
      }}
      onPointerLeave={(event) => {
        setPressed(false);
        setHovered(false);
        handlers.onPointerLeave?.(event);
      }}
      onPointerEnter={(event) => {
        if (!disabled) setHovered(true);
        handlers.onPointerEnter?.(event);
      }}
    >
      {children}
    </button>
  );
}

export function Input({
  value,
  onChangeText,
  onSubmit,
  onKeyDown,
  placeholder,
  autoFocus,
  className,
  style,
}: InputProps) {
  return (
    <input
      data-shell-input
      data-auto-focus={autoFocus ? "" : undefined}
      className={className}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      style={{
        border: "none",
        outline: "none",
        background: "transparent",
        ...styleToCss(mergeStyles(className, style)),
      }}
      onChange={(event) => onChangeText(event.target.value)}
      onKeyDown={(event) => {
        onKeyDown?.(toKeyEvent(event));
        // As in core, a handler that prevented the default dealt with the key.
        if (event.key === "Enter" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          onSubmit?.();
        }
      }}
    />
  );
}

export function ScrollView({ className, style, horizontal, onScroll, children }: ScrollViewProps) {
  return (
    <div
      data-shell-scroll-view
      className={className}
      style={{
        ...styleToCss(mergeStyles(horizontal ? `flex-row ${className ?? ""}` : className, style)),
        overflow: "auto",
      }}
      {...domHandlers({ onScroll })}
    >
      {children}
    </div>
  );
}

export function Image({ src, width, height, fit = "contain", fallback, className, style, animatedStyle }: ImageProps) {
  const ref = useRef<HTMLImageElement>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const merged = mergeStyles(className, style);
  useDomStyle(ref, className, style, animatedStyle);
  // A path is one on the machine that runs the shell.
  if (!src || src === broken) return <>{fallback}</>;
  return (
    <img
      ref={ref}
      data-shell-image
      alt=""
      src={src}
      draggable={false}
      className={className}
      onError={() => setBroken(src)}
      style={{
        ...styleToCss(merged),
        // The browser's own: the natural size, or shape.
        width: merged.width ?? width ?? "auto",
        height: merged.height ?? height ?? "auto",
        objectFit: fit,
      }}
    />
  );
}

const ICON_PATHS: Record<string, ReactNode> = {
  wifi: (
    <path
      d="M12 3C7.8 3 4.3 4.6 2 7.2l1.4 1.4C5.4 6.4 8.5 5 12 5s6.6 1.4 9.6 3.6L22.6 7C20.3 4.6 16.8 3 12 3zm0 5c-2.8 0-5.3 1.1-7.2 2.9l1.4 1.4C7.7 10.7 9.7 10 12 10s4.3.7 6.2 2.3l1.4-1.4C17.3 9.1 14.8 8 12 8zm0 5c-1.5 0-2.8.6-3.8 1.6L12 18l3.8-3.4C14.8 13.6 13.5 13 12 13z"
      fill="currentColor"
    />
  ),
  volume: (
    <path
      d="M11 5 6 9H3v6h3l5 4V5zm2.5 4.5c0-1-.6-1.9-1.5-2.3v4.6c.9-.4 1.5-1.3 1.5-2.3zM14 3.2v2.1c2.8.9 4.8 3.5 4.8 6.7s-2 5.8-4.8 6.7v2.1c4-.9 7-4.5 7-8.8s-3-7.9-7-8.8z"
      fill="currentColor"
    />
  ),
  "volume-mute": (
    <path
      d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 4.01v-2.84l4.73 4.73L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"
      fill="currentColor"
    />
  ),
  battery: (
    <path
      d="M15.67 4H14V2h-4v2H8.33C7.6 4 7 4.6 7 5.33v15.33C7 21.4 7.6 22 8.33 22h7.33c.74 0 1.34-.6 1.34-1.33V5.33C17 4.6 16.4 4 15.67 4z"
      fill="currentColor"
    />
  ),
  "battery-charging": (
    <path
      d="M15.67 4H14V2h-4v2H8.33C7.6 4 7 4.6 7 5.33v15.33C7 21.4 7.6 22 8.33 22h7.33c.74 0 1.34-.6 1.34-1.33V5.33C17 4.6 16.4 4 15.67 4zm-2 14H10V8.5l-2.5 3.5h1.8L9 16h4.67z"
      fill="currentColor"
    />
  ),
  play: <path d="M8 5v14l11-7z" fill="currentColor" />,
  pause: <path d="M6 19h4V5H6v14zm8 0h4V5h-4v14z" fill="currentColor" />,
  "skip-next": <path d="M6 18l8.5-6L6 6v12zm2-6v0zm10 0V6h-2v12h2z" fill="currentColor" />,
  "skip-prev": <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" fill="currentColor" />,
  music: (
    <path
      d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"
      fill="currentColor"
    />
  ),
  search: (
    <path
      d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
      fill="currentColor"
    />
  ),
  bell: (
    <path
      d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"
      fill="currentColor"
    />
  ),
  cpu: (
    <path
      d="M9 3H7v2h2V3zm4 0h-2v2h2V3zm4 0h-2v2h2V3zM9 19H7v2h2v-2zm4 0h-2v2h2v-2zm4 0h-2v2h2v-2zM3 9H1v2h2V9zm0 4H1v2h2v-2zM23 9h-2v2h2V9zm0 4h-2v2h2v-2zM7 7h10v10H7V7z"
      fill="currentColor"
    />
  ),
  memory: (
    <path
      d="M4 6h16v12H4V6zm2 2v8h2V8H6zm3 0v8h2V8H9zm3 0v8h2V8h-2zm3 0v8h2V8h-2z"
      fill="currentColor"
    />
  ),
  terminal: (
    <path
      d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM6.4 16.4 5 15l3-3-3-3 1.4-1.4 4.4 4.4-4.4 4.4zM18 16.5h-6v-2h6v2z"
      fill="currentColor"
    />
  ),
  power: (
    <path
      d="M13 3h-2v10h2V3zm4.83 2.17-1.42 1.42A6.92 6.92 0 0 1 19 12a7 7 0 1 1-11.42-5.42L6.17 5.17A8.93 8.93 0 0 0 3 12a9 9 0 0 0 18 0c0-2.74-1.23-5.18-3.17-6.83z"
      fill="currentColor"
    />
  ),
  browser: (
    <path
      d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM4 8h16v2H4V8zm0 4h10v4H4v-4z"
      fill="currentColor"
    />
  ),
  folder: (
    <path
      d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"
      fill="currentColor"
    />
  ),
  code: (
    <path
      d="M9.4 16.6 4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0L19.2 12l-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"
      fill="currentColor"
    />
  ),
  settings: (
    <path
      d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"
      fill="currentColor"
    />
  ),
  sparkles: (
    <path
      d="m12 3 1.2 3.6L17 8l-3.6 1.2L12 13l-1.2-3.8L7 8l3.8-1.4L12 3zm7 8 1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2zM5 17l.8 1.6L7.5 19l-1.7.4L5 21l-.8-1.6L2.5 19l1.7-.4L5 17z"
      fill="currentColor"
    />
  ),
  close: (
    <path
      d="M18.3 5.71 12 12.01l-6.29-6.3-1.42 1.42 6.3 6.29-6.3 6.29 1.42 1.42 6.29-6.3 6.29 6.3 1.42-1.42-6.3-6.29 6.3-6.29z"
      fill="currentColor"
    />
  ),
  check: <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor" />,
  alert: (
    <path
      d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"
      fill="currentColor"
    />
  ),
  clock: (
    <path
      d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"
      fill="currentColor"
    />
  ),
};

export function Icon({ name, size = 20, color = "currentColor", className, style }: IconProps) {
  const glyph = ICON_PATHS[name] ?? (
    <text x="12" y="16" textAnchor="middle" fontSize="12" fill="currentColor">
      {name.slice(0, 1).toUpperCase()}
    </text>
  );

  return (
    <svg
      data-shell-icon={name}
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-hidden
      style={{
        display: "inline-block",
        verticalAlign: "middle",
        color,
        ...styleToCss(mergeStyles(className, style)),
      }}
    >
      {glyph}
    </svg>
  );
}
