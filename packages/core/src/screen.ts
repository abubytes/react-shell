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
