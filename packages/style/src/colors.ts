import type { RGBA } from './types.ts';

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

/** Tailwind v3 palette; each row lists shades 50..950. */
const FAMILIES: Record<string, string> = {
  slate: 'f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617',
  gray: 'f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712',
  zinc: 'fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b',
  neutral: 'fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a',
  stone: 'fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09',
  red: 'fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a',
  orange: 'fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407',
  amber: 'fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03',
  yellow: 'fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006',
  lime: 'f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05',
  green: 'f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16',
  emerald: 'ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22',
  teal: 'f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e',
  cyan: 'ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344',
  sky: 'f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49',
  blue: 'eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554',
  indigo: 'eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b',
  violet: 'f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065',
  purple: 'faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764',
  fuchsia: 'fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e',
  pink: 'fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724',
  rose: 'fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519',
};

/** Catppuccin Mocha, as `catppuccin-<name>`. */
const CATPPUCCIN: Record<string, string> = {
  rosewater: 'f5e0dc', flamingo: 'f2cdcd', pink: 'f5c2e7', mauve: 'cba6f7',
  red: 'f38ba8', maroon: 'eba0ac', peach: 'fab387', yellow: 'f9e2af',
  green: 'a6e3a1', teal: '94e2d5', sky: '89dceb', sapphire: '74c7ec',
  blue: '89b4fa', lavender: 'b4befe', text: 'cdd6f4', subtext1: 'bac2de',
  subtext0: 'a6adc8', overlay2: '9399b2', overlay1: '7f849c', overlay0: '6c7086',
  surface2: '585b70', surface1: '45475a', surface0: '313244', base: '1e1e2e',
  mantle: '181825', crust: '11111b',
};

const NAMED = new Map<string, string>([
  ['white', 'ffffff'],
  ['black', '000000'],
  ['transparent', '00000000'],
]);

for (const [family, row] of Object.entries(FAMILIES)) {
  row.split(' ').forEach((hex, i) => NAMED.set(`${family}-${SHADES[i]}`, hex));
}
for (const [name, hex] of Object.entries(CATPPUCCIN)) {
  NAMED.set(`catppuccin-${name}`, hex);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function parseHex(hex: string): RGBA | null {
  if (!/^[0-9a-f]+$/i.test(hex)) return null;
  let full = hex;
  if (hex.length === 3 || hex.length === 4) full = [...hex].map((c) => c + c).join('');
  if (full.length !== 6 && full.length !== 8) return null;
  const channel = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
  return { r: channel(0), g: channel(2), b: channel(4), a: full.length === 8 ? channel(6) : 1 };
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)%?$/;

/** `rgb()` / `rgba()`, comma or space separated, with optional `/ alpha`. */
function parseRgbFunction(input: string): RGBA | null {
  const match = /^rgba?\(([^()]*)\)$/i.exec(input);
  if (!match) return null;
  const parts = match[1]!.trim().split(/[\s,/]+/);
  if ((parts.length !== 3 && parts.length !== 4) || !parts.every((p) => NUMBER.test(p))) return null;
  const read = (p: string, scale: number) =>
    clamp01(p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / scale);
  return {
    r: read(parts[0]!, 255),
    g: read(parts[1]!, 255),
    b: read(parts[2]!, 255),
    a: parts[3] === undefined ? 1 : read(parts[3], 1),
  };
}

/** Opacity modifier: `80` (percent), `[0.35]` or `[35%]`. */
function parseOpacityModifier(modifier: string): number | null {
  const bracket = /^\[(.*)\]$/.exec(modifier);
  const raw = bracket ? bracket[1]! : modifier;
  if (!NUMBER.test(raw)) return null;
  const n = parseFloat(raw);
  return clamp01(raw.endsWith('%') || !bracket ? n / 100 : n);
}

function parseBase(input: string): RGBA | null {
  if (input.startsWith('#')) return parseHex(input.slice(1));
  if (/^rgba?\(/i.test(input)) return parseRgbFunction(input);
  const hex = NAMED.get(input.toLowerCase());
  return hex === undefined ? null : parseHex(hex);
}

/**
 * Parses hex, `rgb()`, `rgba()`, `transparent` and Tailwind tokens, each with
 * an optional opacity modifier (`zinc-900/80`, `[#1e1e2e]/90`). The modifier
 * multiplies any alpha the color already has. Returns null if unrecognized.
 */
export function parseColor(input: string): RGBA | null {
  const value = input.trim();
  // A slash inside rgb(...) belongs to the function, so try the whole string first.
  const whole = parseBase(value);
  if (whole) return whole;

  const slash = value.lastIndexOf('/');
  const base = slash === -1 ? value : value.slice(0, slash);
  const unbracketed = /^\[(.*)\]$/.exec(base);
  const color = parseBase(unbracketed ? unbracketed[1]!.replace(/_/g, ' ') : base);
  if (!color || slash === -1) return color;

  const opacity = parseOpacityModifier(value.slice(slash + 1));
  return opacity === null ? null : { ...color, a: color.a * opacity };
}

/** `rgba(r, g, b, a)` with 0..255 integer channels and 0..1 alpha. */
export function rgbaToCss(c: RGBA): string {
  const channel = (n: number) => Math.round(clamp01(n) * 255);
  const alpha = Math.round(clamp01(c.a) * 10000) / 10000;
  return `rgba(${channel(c.r)}, ${channel(c.g)}, ${channel(c.b)}, ${alpha})`;
}
