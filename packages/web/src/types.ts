import type { ReactNode } from "react";
import type { SurfaceLayer } from "@react-shell/core";

// One set of prop types for both renderers. Types only: importing the code of
// `core` would put the Wayland renderer in the browser bundle.
export type {
  IconProps,
  ImageProps,
  InputProps,
  KeyboardInteractivity,
  KeyEvent,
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
} from "@react-shell/core";

export type ShellPlatform = "web";

export interface ShellContextValue {
  platform: ShellPlatform;
  inspectorEnabled: boolean;
  viewportWidth: number;
  viewportHeight: number;
}

export interface DesktopStudioProps {
  children?: ReactNode;
  showMockWindows?: boolean;
  hudCollapsed?: boolean;
  inspectorEnabled?: boolean;
  onToggleLauncher?: () => void;
  onSendNotification?: () => void;
  onCycleWorkspace?: () => void;
}

export const SURFACE_LAYER_Z_INDEX: Record<SurfaceLayer, number> = {
  background: 1,
  bottom: 10,
  top: 50,
  overlay: 100,
};

export const DESKTOP_VIEWPORT = {
  width: 1920,
  height: 1080,
} as const;
