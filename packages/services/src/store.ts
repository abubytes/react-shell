import { createContext, createElement, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { delay, detectServiceMode } from './runtime.ts';
import type { ReadableStore, ServiceMode, ShellServices } from './types.ts';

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

/** Subscribe to a store. `select` must return a stable reference for equal state. */
export function useStore<T>(store: ReadableStore<T>): T;
export function useStore<T, S>(store: ReadableStore<T>, select: (state: T) => S): S;
export function useStore<T, S>(store: ReadableStore<T>, select?: (state: T) => S): T | S {
  const snapshot = () => (select ? select(store.get()) : store.get());
  return useSyncExternalStore(store.subscribe, snapshot, snapshot);
}

// ── Service context ─────────────────────────────────────────────────────────

type ServiceOverrides = Partial<ShellServices>;

export interface ServiceContextValue {
  mode: ServiceMode;
  overrides: ServiceOverrides;
}

/** Null means "no provider": auto-detected mode and no overrides. */
export const ServiceContext = createContext<ServiceContextValue | null>(null);

export interface ShellServicesProviderProps {
  /** Defaults to the enclosing provider's mode, else auto-detection. */
  mode?: ServiceMode;
  /** Replace individual services, e.g. `{ audio: myAudioService }`. */
  services?: ServiceOverrides;
  children?: ReactNode;
}

const NO_OVERRIDES: ServiceOverrides = {};

export function ShellServicesProvider({ mode, services = NO_OVERRIDES, children }: ShellServicesProviderProps) {
  const parent = useServiceContext();
  const resolvedMode = mode ?? parent.mode;
  const value = useMemo(
    () => ({ mode: resolvedMode, overrides: { ...parent.overrides, ...services } }),
    [resolvedMode, parent.overrides, services],
  );
  return createElement(ServiceContext.Provider, { value }, children);
}

let defaultContext: ServiceContextValue | undefined;

function useServiceContext(): ServiceContextValue {
  const provided = useContext(ServiceContext);
  return provided ?? (defaultContext ??= { mode: detectServiceMode(), overrides: NO_OVERRIDES });
}

export function useServiceMode(): ServiceMode {
  return useServiceContext().mode;
}

// One instance per mode and key for the whole process, so separate React roots
// (bar, launcher, popups) share sockets and agree on state.
const instances = new Map<string, unknown>();

/**
 * Resolve a service: provider override first, otherwise the shared instance for
 * the current mode. `variant` separates parameterised instances of one service.
 */
export function useService<K extends keyof ShellServices>(
  key: K,
  create: (mode: ServiceMode) => ShellServices[K],
  variant = '',
): ShellServices[K] {
  const { mode, overrides } = useServiceContext();
  const override = overrides[key];
  if (override) return override as ShellServices[K];
  const id = `${mode}/${key}/${variant}`;
  let instance = instances.get(id) as ShellServices[K] | undefined;
  if (!instance) instances.set(id, (instance = create(mode)));
  return instance;
}
