import type { ComponentType, ReactNode } from 'react';
import type { AnimatedStyleHandle } from '@react-shell/animation';
import type { LinearGradient, RGBA, ShellStyle } from '@react-shell/style';

export type StyleProp = ShellStyle | Array<ShellStyle | false | null | undefined>;

// `any` keeps handles with narrower value types assignable.
export type AnimatedStyleProp = AnimatedStyleHandle<any>;

export type SurfaceLayer = 'background' | 'bottom' | 'top' | 'overlay';
export type SurfaceAnchorSide = 'top' | 'bottom' | 'left' | 'right';
export type SurfaceAnchor =
  | SurfaceAnchorSide[]
  | { top?: boolean; bottom?: boolean; left?: boolean; right?: boolean };
export type SurfaceMargin =
  | number
  | { top?: number; right?: number; bottom?: number; left?: number };
export type KeyboardInteractivity = 'none' | 'on_demand' | 'exclusive';

// ---------------------------------------------------------------- events

export interface ShellEvent {
  type: string;
  stopPropagation(): void;
  preventDefault(): void;
  readonly defaultPrevented: boolean;
  readonly propagationStopped: boolean;
}

export interface PointerEvent extends ShellEvent {
  type: 'click' | 'pointerdown' | 'pointerup';
  /** Surface-local logical pixels. */
  x: number;
  y: number;
  /** DOM numbering: 0 left, 1 middle, 2 right. */
  button: number;
}

export interface ScrollEvent extends ShellEvent {
  type: 'scroll';
  /** Positive scrolls right / down, as in the DOM `wheel` event. */
  deltaX: number;
  deltaY: number;
  x: number;
  y: number;
}

export interface KeyEvent extends ShellEvent {
  type: 'keydown' | 'keyup';
  /** DOM-style name: `a`, `A`, `Enter`, `Escape`, `ArrowLeft`, `Backspace`, ... */
  key: string;
  /** UTF-8 text the key produces, or '' for non-printing keys. */
  text: string;
  keysym: number;
  keycode: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

// ---------------------------------------------------------------- component props

export interface ShellProps {
  children?: ReactNode;
}

export interface SurfaceProps {
  id?: string;
  /** Default `top`. */
  layer?: SurfaceLayer;
  anchor?: SurfaceAnchor;
  /** Omitted: stretches if anchored left and right, otherwise fits the content. */
  width?: number | '100%';
  /** Omitted: stretches if anchored top and bottom, otherwise fits the content. */
  height?: number | '100%';
  exclusiveZone?: number;
  margin?: SurfaceMargin;
  /** Default `on_demand`. */
  keyboardInteractivity?: KeyboardInteractivity;
  /** Default true. A hidden surface is unmapped but keeps its React state. */
  visible?: boolean;
  /** Layer-shell namespace, used by compositor rules. */
  namespace?: string;
  className?: string;
  style?: StyleProp;
  onKeyDown?: (event: KeyEvent) => void;
  children?: ReactNode;
}

export interface ViewProps {
  className?: string;
  style?: StyleProp;
  animatedStyle?: AnimatedStyleProp;
  onClick?: (event: PointerEvent) => void;
  onHoverChange?: (hovered: boolean) => void;
  onScroll?: (event: ScrollEvent) => void;
  onKeyDown?: (event: KeyEvent) => void;
  children?: ReactNode;
}

export interface TextProps {
  className?: string;
  style?: StyleProp;
  animatedStyle?: AnimatedStyleProp;
  /** 0 or omitted means unlimited. */
  numberOfLines?: number;
  ellipsize?: boolean;
  children?: ReactNode;
}

export interface PressableProps extends ViewProps {
  hoverClassName?: string;
  pressedClassName?: string;
  /** Called on a left click, before `onClick`. */
  onPress?: () => void;
  disabled?: boolean;
}

export interface InputProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  onKeyDown?: (event: KeyEvent) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  style?: StyleProp;
}

export interface ScrollViewProps {
  className?: string;
  style?: StyleProp;
  horizontal?: boolean;
  onScroll?: (event: ScrollEvent) => void;
  children?: ReactNode;
}

export interface IconProps {
  name: string;
  /** Pixels. Default 20. */
  size?: number;
  /** Defaults to the inherited text color. */
  color?: string;
  className?: string;
  style?: StyleProp;
}

export interface PlatformPrimitives {
  Shell: ComponentType<ShellProps>;
  Surface: ComponentType<SurfaceProps>;
  View: ComponentType<ViewProps>;
  Text: ComponentType<TextProps>;
  Pressable: ComponentType<PressableProps>;
  Input: ComponentType<InputProps>;
  ScrollView: ComponentType<ScrollViewProps>;
  Icon: ComponentType<IconProps>;
}

// ---------------------------------------------------------------- painting

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** [topLeft, topRight, bottomRight, bottomLeft] */
export type Radii = [number, number, number, number];

export interface FontSpec {
  family: string;
  size: number;
  /** 100..900 */
  weight: number;
  /** Pixels; 0 uses the font's natural line height. */
  lineHeight: number;
  /** Pixels. */
  letterSpacing: number;
}

export interface TextLayoutOptions {
  /** Wrap/ellipsize width; omitted means unbounded. */
  maxWidth?: number;
  /** 0 means unlimited. */
  maxLines: number;
  ellipsize: boolean;
  align: 'left' | 'center' | 'right';
}

export type MeasureText = (
  text: string,
  font: FontSpec,
  options: TextLayoutOptions,
) => { width: number; height: number };

export type PathCommand =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  /** Angles in radians, clockwise from the positive x axis. */
  | { op: 'A'; cx: number; cy: number; r: number; start: number; end: number }
  | { op: 'Z' };

/** The drawing operations the painter needs; backends adapt these to Cairo/Pango. */
export interface SurfacePaintContext {
  clear(): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(radians: number): void;
  /** Everything drawn until `popOpacity` is composited as one group at `alpha`. */
  pushOpacity(alpha: number): void;
  popOpacity(alpha: number): void;
  fillRect(rect: Rect, radii: Radii, color: RGBA): void;
  fillGradient(rect: Rect, radii: Radii, gradient: LinearGradient): void;
  strokeRect(rect: Rect, radii: Radii, width: number, color: RGBA): void;
  drawShadow(
    rect: Rect,
    radii: Radii,
    shadow: { offsetX: number; offsetY: number; blur: number; spread: number; color: RGBA },
  ): void;
  clipRect(rect: Rect, radii: Radii): void;
  drawText(text: string, x: number, y: number, font: FontSpec, color: RGBA, options: TextLayoutOptions): void;
  fillPath(path: PathCommand[], color: RGBA): void;
  strokePath(path: PathCommand[], width: number, color: RGBA): void;
}

// ---------------------------------------------------------------- backend

export interface SurfaceConfig {
  namespace: string;
  layer: SurfaceLayer;
  anchor: Record<SurfaceAnchorSide, boolean>;
  /** 0 lets the compositor stretch the surface between its anchors. */
  width: number;
  height: number;
  exclusiveZone: number;
  margin: Record<SurfaceAnchorSide, number>;
  keyboardInteractivity: KeyboardInteractivity;
}

export type BackendEvent =
  | { type: 'configure'; surfaceId: number; width: number; height: number }
  | { type: 'closed'; surfaceId: number }
  | { type: 'frame'; surfaceId: number; time: number }
  | { type: 'pointerenter'; surfaceId: number; x: number; y: number }
  | { type: 'pointerleave'; surfaceId: number }
  | { type: 'pointermove'; surfaceId: number; x: number; y: number }
  | { type: 'pointerbutton'; surfaceId: number; x: number; y: number; button: number; pressed: boolean }
  | { type: 'scroll'; surfaceId: number; x: number; y: number; deltaX: number; deltaY: number }
  | { type: 'keyboardenter'; surfaceId: number }
  | { type: 'keyboardleave'; surfaceId: number }
  | {
      type: 'key';
      surfaceId: number;
      pressed: boolean;
      key: string;
      text: string;
      keysym: number;
      keycode: number;
      ctrlKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
      metaKey: boolean;
    };

export interface BackendSurface {
  /** Identifies this surface in `BackendEvent`s. */
  readonly id: number;
  update(config: SurfaceConfig): void;
  /** Runs `draw` against a fresh buffer and commits it. Returns false if no buffer is free yet. */
  paint(draw: (ctx: SurfacePaintContext) => void): boolean;
  /** Asks for a `frame` event at the next vblank. Call before `paint` so the commit carries it. */
  requestFrame(): void;
  setCursor?(cursor: 'default' | 'pointer' | 'text'): void;
  destroy(): void;
}

/** A windowing system. The runtime ships a Wayland one; tests supply their own. */
export interface RenderBackend {
  createSurface(config: SurfaceConfig): BackendSurface;
  /** Drains pending events without blocking. */
  poll(): BackendEvent[];
  measureText: MeasureText;
  destroy(): void;
}
