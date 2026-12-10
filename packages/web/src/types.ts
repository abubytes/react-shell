import type { ReactNode } from "react";
import type { AnimatedStyleHandle } from "@react-shell/animation";
import type { ShellStyle } from "@react-shell/style";

export type ShellPlatform = "web";

export type SurfaceLayer = "background" | "bottom" | "top" | "overlay";

export type SurfaceAnchorSide = "top" | "bottom" | "left" | "right";

export type SurfaceAnchor =
  | SurfaceAnchorSide[]
  | {
      top?: boolean;
      bottom?: boolean;
      left?: boolean;
      right?: boolean;
    };

export type SurfaceMargin =
  | number
  | {
      top?: number;
      right?: number;
      bottom?: number;
      left?: number;
    };

export type KeyboardInteractivity = "none" | "on_demand" | "exclusive";

export interface ShellContextValue {
  platform: ShellPlatform;
  inspectorEnabled: boolean;
  viewportWidth: number;
  viewportHeight: number;
}

export interface ShellProps {
  children?: ReactNode;
}

export interface SurfaceProps {
  id?: string;
  layer?: SurfaceLayer;
  anchor?: SurfaceAnchor;
  width?: number | "100%";
  height?: number | "100%";
  exclusiveZone?: number;
  margin?: SurfaceMargin;
  keyboardInteractivity?: KeyboardInteractivity;
  visible?: boolean;
  className?: string;
  style?: ShellStyle;
  children?: ReactNode;
}

export interface ViewProps {
  className?: string;
  style?: ShellStyle;
  animatedStyle?: AnimatedStyleHandle<Record<string, string | number>>;
  onClick?: (event: { type: string }) => void;
  onHoverChange?: (hovered: boolean) => void;
  onScroll?: (event: { type: string }) => void;
  children?: ReactNode;
}

export interface TextProps {
  className?: string;
  style?: ShellStyle;
  animatedStyle?: AnimatedStyleHandle<Record<string, string | number>>;
  numberOfLines?: number;
  ellipsize?: boolean;
  children?: ReactNode;
}

export interface PressableProps {
  className?: string;
  hoverClassName?: string;
  pressedClassName?: string;
  style?: ShellStyle;
  animatedStyle?: AnimatedStyleHandle<Record<string, string | number>>;
  onPress?: () => void;
  onClick?: (event: { type: string }) => void;
  onHoverChange?: (hovered: boolean) => void;
  onScroll?: (event: { type: string }) => void;
  disabled?: boolean;
  children?: ReactNode;
}

export interface InputProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  onKeyDown?: (event: { key: string }) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  style?: ShellStyle;
}

export interface ScrollViewProps {
  className?: string;
  style?: ShellStyle;
  children?: ReactNode;
}

export interface IconProps {
  name: string;
  size?: number;
  color?: string;
  className?: string;
  style?: ShellStyle;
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