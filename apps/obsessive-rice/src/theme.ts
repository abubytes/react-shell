// Port of quickshell/modules/common/Appearance.qml (Catppuccin Mocha, sizes, fonts).
export const C = {
  base: '#11111b',
  surface: '#181825',
  muted: '#6c7086',
  overlay: '#313244',
  border: '#45475a',
  text: '#cdd6f4',
  subtext: '#a6adc8',
  accent: '#89b4fa',
  blue: '#89b4fa',
  orange: '#fab387',
  peach: '#fab387',
  green: '#a6e3a1',
  red: '#f38ba8',
  maroon: '#a85d68',
  playhead: '#f38ba8',
  yellow: '#f9e2af',
  mauve: '#cba6f7',
  teal: '#94e2d5',
} as const;

export const PRAYER: Record<string, string> = {
  fajr: '#74c7ec',
  sunrise: '#fab387',
  dhuhr: '#f9e2af',
  asr: '#fab387',
  maghrib: '#f38ba8',
  isha: '#cba6f7',
};

export const prayerKeyOf = (s: unknown) => {
  const k = String(s ?? '').trim().toLowerCase();
  return k in PRAYER ? k : '';
};
export const prayerColor = (k: string) => PRAYER[prayerKeyOf(k)] ?? C.subtext;

const BLOCK_NAMES = ['blue', 'mauve', 'green', 'peach', 'orange', 'yellow', 'red', 'maroon', 'teal'];
export function blockColor(c: unknown): string {
  if (typeof c === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c)) return c;
  return BLOCK_NAMES.includes(String(c)) ? (C as Record<string, string>)[String(c)]! : C.blue;
}

export const S = {
  barHeight: 34,
  padding: 4,
  gap: 2,
  icon: 16,
  infoBarStripWidth: 50,
  infoWorkspaceNavHeight: 34,
  activeBlockHeight: 78,
  compactBlockHeight: 24,
  quickShareHeight: 164,
  osdWidth: 300,
  osdPadding: 10,
  osdBarHeight: 6,
  osdBottomMargin: 90,
  toastGap: 6,
  toastPadding: 12,
  toastIcon: 52,
  toastTitle: 18,
  toastBody: 14,
} as const;

export const F = {
  mono: 'JetBrainsMono Nerd Font',
  sans: 'Inter',
  arabic: 'IBM Plex Sans Arabic',
  naskh: 'Amiri',
  display: 'Anton',
  small: 10,
  base: 12,
  large: 14,
  title: 16,
} as const;

/** Qt.darker(c, f) then the tint-zone warm shift used by WorkstationTintZone/NameTag. */
export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  if (h.length === 8) h = h.slice(2); // #AARRGGBB (Qt) -> RRGGBB
  const n = parseInt(h.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export function zoneColor(themeColor?: string | null): string {
  const [r, g, b] = hexToRgb(themeColor || C.base);
  const f = 1 / 1.35; // Qt.darker in HSV value; for greys/most colours a plain scale is close
  return rgbToHex(Math.min(1, r * f * 1.06 + 0.02), g * f * 0.97, b * f * 0.92);
}
export function luma(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
export function withAlpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

export const arabicDigits = (s: unknown) => String(s).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);

/** Qt.tint(base, rgba(over, a)): `over` at alpha `a` composited on an opaque `base`. */
export function tint(base: string, over: string, a: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(base), p(over)];
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * a).toString(16).padStart(2, '0')).join('');
}
