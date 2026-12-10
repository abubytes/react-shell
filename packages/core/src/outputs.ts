import { useSyncExternalStore } from 'react';
import type { OutputInfo } from './types.ts';

let outputs: readonly OutputInfo[] = [];
const listeners = new Set<() => void>();

/** Called by the runtime when monitors come, go or change. */
export function setOutputs(next: readonly OutputInfo[]): void {
  if (JSON.stringify(next) === JSON.stringify(outputs)) return;
  outputs = next;
  for (const listener of [...listeners]) listener();
}

export function getOutputs(): readonly OutputInfo[] {
  return outputs;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The connected monitors. Re-renders when they change. Empty on the web. */
export function useOutputs(): readonly OutputInfo[] {
  return useSyncExternalStore(subscribe, getOutputs, getOutputs);
}
