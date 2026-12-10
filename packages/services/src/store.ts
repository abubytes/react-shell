import { delay } from './runtime.ts';
import type { ReadableStore } from './types.ts';

// ── Reactive store ──────────────────────────────────────────────────────────

export interface Store<T> extends ReadableStore<T> {
  /** Replace the state. Shallow-equal states are ignored, so nothing re-renders. */
  set(next: T): void;
  patch(partial: Partial<T>): void;
  /** Stop the resource right away. A later subscriber starts it again. */
  dispose(): void;
}

/**
 * Create a store whose backing resource runs only while someone is subscribed:
 * `start` is called for the first subscriber, and the cleanup it returns runs
 * shortly after the last one leaves (so remounts don't thrash sockets).
 */
export function createStore<T extends object>(initial: T, start?: () => () => void, graceMs = 100): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  let stop: (() => void) | null = null;
  let cancelGrace: (() => void) | null = null;

  const dispose = () => {
    cancelGrace?.();
    cancelGrace = null;
    stop?.();
    stop = null;
  };

  const set = (next: T) => {
    if (shallowEqual(state, next)) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    get: () => state,
    set,
    patch: (partial) => set({ ...state, ...partial }),
    dispose,
    subscribe(listener) {
      // Wrapped so the same callback may subscribe more than once.
      const entry = () => listener();
      listeners.add(entry);
      cancelGrace?.();
      cancelGrace = null;
      if (start && !stop) stop = start();
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0 || !stop) return;
        cancelGrace = delay(dispose, graceMs);
      };
    },
  };
}

export function shallowEqual<T extends object>(a: T, b: T): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && Object.is(a[key], b[key]));
}
