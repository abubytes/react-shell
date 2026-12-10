import type { AppEntry } from '@react-shell/services';

export function stepSelection(selected: number, delta: number, count: number): number {
  return count === 0 ? 0 : (((selected + delta) % count) + count) % count;
}

/** First visible row, moved as little as possible to keep `selected` among `size` rows. */
export function followSelection(offset: number, selected: number, size: number, count: number): number {
  const shown = Math.min(Math.max(offset, selected - size + 1), selected);
  return Math.max(0, Math.min(shown, count - size));
}

export interface LauncherGlyph {
  /** Icon primitive name; undefined means draw the monogram. */
  icon: string | undefined;
  monogram: string;
  color: string;
  tileClass: string;
}

interface GlyphRule {
  icon: string;
  tint: number;
  ids: RegExp;
  categories: readonly string[];
}

/** Most specific first. `ids` is tested against the desktop id and theme icon name. */
const RULES: readonly GlyphRule[] = [
  { icon: 'terminal', tint: 0, ids: /terminal|kitty|alacritty|foot\b|wezterm|ghostty|konsole/, categories: ['TerminalEmulator'] },
  { icon: 'browser', tint: 1, ids: /browser|firefox|chrom|brave|vivaldi|zen\b/, categories: ['WebBrowser'] },
  { icon: 'cpu', tint: 2, ids: /system-monitor|htop|btop|mission-?center/, categories: ['Monitor'] },
  { icon: 'folder', tint: 3, ids: /file-manager|nautilus|thunar|dolphin|nemo\b/, categories: ['FileManager', 'FileTools'] },
  { icon: 'music', tint: 4, ids: /music|spotify|audio-player|rhythmbox/, categories: ['Music', 'Player', 'Audio'] },
  { icon: 'volume', tint: 4, ids: /pavucontrol|mixer/, categories: ['Mixer'] },
  { icon: 'code', tint: 5, ids: /text-editor|code\b|vim|emacs|zed\b/, categories: ['IDE', 'TextEditor', 'Development'] },
  { icon: 'settings', tint: 6, ids: /settings|preferences|control-center/, categories: ['Settings', 'DesktopSettings'] },
  { icon: 'clock', tint: 2, ids: /clocks?\b|calendar/, categories: ['Clock', 'Calendar'] },
];

const TINTS = [
  { color: '#e2e8f0', tileClass: 'bg-slate-400/15 border-slate-300/20' },
  { color: '#7dd3fc', tileClass: 'bg-sky-500/18 border-sky-400/25' },
  { color: '#67e8f9', tileClass: 'bg-cyan-500/18 border-cyan-400/25' },
  { color: '#fcd34d', tileClass: 'bg-amber-500/16 border-amber-400/25' },
  { color: '#c4b5fd', tileClass: 'bg-violet-500/18 border-violet-400/25' },
  { color: '#a5b4fc', tileClass: 'bg-indigo-500/18 border-indigo-400/25' },
  { color: '#6ee7b7', tileClass: 'bg-emerald-500/16 border-emerald-400/25' },
  { color: '#fda4af', tileClass: 'bg-rose-500/16 border-rose-400/25' },
] as const;

/**
 * A stand-in for the app's real icon, which the Icon primitive cannot draw yet: a glyph
 * for familiar kinds of app, otherwise its initial on a tint that is stable per app.
 */
export function launcherGlyph(app: Pick<AppEntry, 'id' | 'name' | 'icon' | 'categories'>): LauncherGlyph {
  const haystack = `${app.id} ${app.icon}`.toLowerCase();
  const rule =
    RULES.find((r) => r.ids.test(haystack)) ??
    RULES.find((r) => r.categories.some((category) => app.categories.includes(category)));

  let hash = 0;
  for (const char of app.id) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const tint = TINTS[rule?.tint ?? hash % TINTS.length]!;
  return { icon: rule?.icon, monogram: (Array.from(app.name.trim())[0] ?? '?').toUpperCase(), ...tint };
}
