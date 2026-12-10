/** Tokens shared by the overlay components (launcher, control center, power menu). */

export const FONT = { fontFamily: 'IBM Plex Sans, system-ui, sans-serif' } as const;

export const COLOR = {
  bright: '#f8fafc',
  text: '#e2e8f0',
  muted: '#94a3b8',
  dim: '#64748b',
  indigo: '#818cf8',
  violet: '#a78bfa',
  cyan: '#22d3ee',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#fb7185',
} as const;

export const PANEL_SHADOW = {
  offsetX: 0,
  offsetY: 18,
  blur: 40,
  spread: -4,
  color: { r: 0, g: 0, b: 0, a: 0.58 },
} as const;

export const PANEL_CLASS = 'bg-[#11121f]/95 border border-white/12 backdrop-blur-xl overflow-hidden';

export const SPRING_PANEL = { stiffness: 380, damping: 30 } as const;

/** How long a closing overlay stays mapped so its exit spring can play. */
export const EXIT_MS = 240;

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
