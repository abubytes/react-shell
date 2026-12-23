// QML's Image + ColorOverlay: an SVG drawn in one colour. The SVG's own fills and
// strokes are rewritten to the tint and handed to <Image> as a data: URL (cached).
import { readFileSync } from 'node:fs';
import { Image, View } from '@react-shell/core';
import type { ShellStyle } from '@react-shell/style';

const svgCache = new Map<string, string | null>();
function svgText(path: string): string | null {
  if (!svgCache.has(path)) {
    try {
      svgCache.set(path, readFileSync(path.replace(/^file:\/\//, ''), 'utf8'));
    } catch {
      svgCache.set(path, null);
    }
  }
  return svgCache.get(path)!;
}
const urlCache = new Map<string, string | null>();
export function tintedSvg(path: string, color: string): string | null {
  const key = `${path}|${color}`;
  if (urlCache.has(key)) return urlCache.get(key)!;
  const src = svgText(path);
  let out: string | null = null;
  if (src) {
    let s = src
      .replace(/(fill|stroke)="(?!none)[^"]*"/g, `$1="${color}"`)
      .replace(/(fill|stroke):\s*(?!none)[^;"]+/g, `$1:${color}`)
      .replace(/currentColor/g, color);
    // Paths without a fill default to black: give the root one.
    s = s.replace(/<svg\b([^>]*)>/, (m, attrs) => (/\sfill=/.test(attrs) ? m : `<svg${attrs} fill="${color}">`));
    out = `data:image/svg+xml,${encodeURIComponent(s)}`;
  }
  urlCache.set(key, out);
  return out;
}

export function TintIcon({ src, color, size, style, opacity }: { src: string; color: string; size: number; style?: ShellStyle; opacity?: number }) {
  const url = /\.svg$/i.test(src) ? tintedSvg(src, color) : src;
  if (!url) return <View style={[{ width: size, height: size }, style]} />;
  return <Image src={url} width={size} height={size} style={[opacity != null && opacity < 1 ? { opacity } : undefined, style] as any} />;
}
