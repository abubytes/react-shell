import type { ReactNode } from 'react';
import type { OffscreenOptions, OffscreenRender } from './offscreen.ts';

export {
  Icon,
  Image,
  Input,
  nativePrimitives,
  PlatformPrimitivesContext,
  PlatformProvider,
  Pressable,
  ScrollView,
  setPlatformPrimitives,
  Shell,
  Surface,
  Text,
  View,
} from './primitives.tsx';
export { hasIcon, iconNames } from './icons.ts';
export { useOutputs } from './outputs.ts';
export {
  captureOutput,
  getSessionLockState,
  globalShortcut,
  useSessionLockState,
  type GlobalShortcutHandlers,
  type ScreenCapture,
  type SessionLockState,
} from './screen.ts';
export { fontsChanged, renderShell, type FrameStats, type RenderShellOptions, type ShellHandle } from './runtime.ts';
export type { OffscreenOptions, OffscreenRender } from './offscreen.ts';
export type {
  IconProps,
  ImageProps,
  InputProps,
  KeyboardInteractivity,
  KeyEvent,
  OutputInfo,
  PlatformPrimitives,
  PointerEvent,
  PressableProps,
  ScrollEvent,
  ScrollViewProps,
  ShellEvent,
  ShellProps,
  StyleProp,
  SurfaceAnchor,
  SurfaceAnchorSide,
  SurfaceLayer,
  SurfaceMargin,
  SurfaceProps,
  TextProps,
  ViewProps,
  LayoutRect,
} from './types.ts';

// Loaded on use, so that importing the components (as the web preview does) doesn't load the C library.

/** Renders components to memory without a compositor, e.g. for pixel tests. */
export function renderOffscreen(element: ReactNode, options?: OffscreenOptions): OffscreenRender {
  return (require('./offscreen.ts') as typeof import('./offscreen.ts')).renderOffscreen(element, options);
}

/** Renders components to a PNG file without a compositor. */
export function renderToPng(
  element: ReactNode,
  options: OffscreenOptions & { path: string; settleMs?: number },
): Promise<{ path: string; width: number; height: number }> {
  return (require('./offscreen.ts') as typeof import('./offscreen.ts')).renderToPng(element, options);
}
