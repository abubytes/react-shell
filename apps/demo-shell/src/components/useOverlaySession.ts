import { useEffect, useState } from 'react';
import { EXIT_MS } from './theme.ts';

/**
 * Keeps an overlay present for `exitMs` after `open` turns false, so its exit animation
 * is seen. `session` counts openings: key the content by it to start fresh each time.
 */
export function useOverlaySession(open: boolean, exitMs = EXIT_MS): { present: boolean; session: number } {
  const [state, setState] = useState({ open, leaving: false, session: open ? 1 : 0 });

  let current = state;
  if (open !== state.open) {
    // Derived during render, so opening never shows a stale frame.
    current = { open, leaving: !open, session: state.session + (open ? 1 : 0) };
    setState(current);
  }

  useEffect(() => {
    if (!state.leaving) return;
    const timer = setTimeout(() => setState((s) => ({ ...s, leaving: false })), exitMs);
    return () => clearTimeout(timer);
  }, [state.leaving, exitMs]);

  return { present: open || current.leaving, session: current.session };
}
