import { useSyncExternalStore } from 'react';

/** Session lock as the compositor sees it. Lock surfaces (`layer="lock"`) take and release it. */
export type SessionLockState = 'none' | 'pending' | 'locked' | 'finished';

/** A frozen copy of one output. Draw it with `<Image src={capture.src} />`. */
export interface ScreenCapture {
  readonly src: string;
  /** Pixels. */
  readonly width: number;
  readonly height: number;
  savePng(path: string): boolean;
  release(): void;
}

type CaptureImpl = (output: string, options: { cursor?: boolean; timeoutMs?: number }) => ScreenCapture | null;

let captureImpl: CaptureImpl | null = null;
let lockState: SessionLockState = 'none';
const listeners = new Set<() => void>();

/** @internal Set by the Wayland backend. */
export function setCaptureImpl(impl: CaptureImpl | null): void {
  captureImpl = impl;
}

/** @internal Called by the Wayland backend on lock events. */
export function setSessionLockState(state: SessionLockState): void {
  if (state === lockState) return;
  lockState = state;
  for (const listener of [...listeners]) listener();
}

/**
 * Copies an output (by name) as it is now, through wlr-screencopy. Null without a compositor
 * that allows it. Hold the result only as long as it is shown; `release()` frees it.
 */
export function captureOutput(output: string, options: { cursor?: boolean; timeoutMs?: number } = {}): ScreenCapture | null {
  return captureImpl ? captureImpl(output, options) : null;
}

export function getSessionLockState(): SessionLockState {
  return lockState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** 'locked' once the compositor confirmed the lock; re-renders on change. */
export function useSessionLockState(): SessionLockState {
  return useSyncExternalStore(subscribe, getSessionLockState, getSessionLockState);
}

// Global shortcuts (Hyprland `global, appId:name` binds).
export interface GlobalShortcutHandlers {
  onPressed?: () => void;
  onReleased?: () => void;
  description?: string;
}
type ShortcutRegister = (appId: string, name: string, description: string) => number;
let shortcutRegister: ShortcutRegister | null = null;
const pendingShortcuts: { appId: string; name: string; handlers: GlobalShortcutHandlers }[] = [];
const shortcutByIndex = new Map<number, GlobalShortcutHandlers>();

/** @internal Set by the Wayland backend once connected; registers what was asked before. */
export function setShortcutImpl(register: ShortcutRegister | null): void {
  shortcutRegister = register;
  if (!register) return;
  for (const p of pendingShortcuts.splice(0)) {
    const index = register(p.appId, p.name, p.handlers.description ?? '');
    if (index >= 0) shortcutByIndex.set(index, p.handlers);
  }
}

/** @internal Called by the Wayland backend on shortcut events. */
export function dispatchShortcut(index: number, pressed: boolean): void {
  const h = shortcutByIndex.get(index);
  try {
    (pressed ? h?.onPressed : h?.onReleased)?.();
  } catch (e) {
    console.error('global shortcut handler failed:', e);
  }
}

/**
 * Quickshell's `GlobalShortcut { appid; name; onPressed; onReleased }`: a Hyprland
 * bind `global, <appId>:<name>` reaches it. Works before the shell connects (queued).
 */
export function globalShortcut(name: string, handlers: GlobalShortcutHandlers, appId = 'quickshell'): void {
  if (!shortcutRegister) {
    pendingShortcuts.push({ appId, name, handlers });
    return;
  }
  const index = shortcutRegister(appId, name, handlers.description ?? '');
  if (index >= 0) shortcutByIndex.set(index, handlers);
}
