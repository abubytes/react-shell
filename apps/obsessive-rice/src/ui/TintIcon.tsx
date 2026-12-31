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

/** The tinted icon as Qt shows it at a fractional y: ColorOverlay's texture sampled bilinearly
 * `fy` (0..1) of a pixel down, i.e. each row a (1 - fy, fy) mix of two rows, one row taller. */
const fracCache = new Map<string, string | null>();
export function tintedSvgFracY(path: string, color: string, size: number, fy: number): string | null {
  const key = `${path}|${color}|${size}|${fy}`;
  if (fracCache.has(key)) return fracCache.get(key)!;
  const url = tintedSvg(path, color);
  let out: string | null = null;
  if (url) {
    const inner = decodeURIComponent(url.slice(url.indexOf(',') + 1)).replace(/<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height|x|y)="[^"]*"/g, '').replace(/<svg\b/, `<svg x="0" y="0" width="${size}" height="${size}"`));
    out = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size + 1}"><filter id="f" filterUnits="userSpaceOnUse" x="0" y="0" width="${size}" height="${size + 1}"><feOffset in="SourceGraphic" dy="1" result="b"/><feComposite in="SourceGraphic" in2="b" operator="arithmetic" k1="0" k2="${1 - fy}" k3="${fy}" k4="0"/></filter><g filter="url(#f)">${inner}</g></svg>`,
    )}`;
  }
  fracCache.set(key, out);
  return out;
}

export function TintIcon({ src, color, size, style, opacity, fy = 0 }: { src: string; color: string; size: number; style?: ShellStyle; opacity?: number; fy?: number }) {
  const svg = /\.svg$/i.test(src);
  const frac = svg && fy > 0 && fy < 1;
  const url = frac ? tintedSvgFracY(src, color, size, fy) : svg ? tintedSvg(src, color) : src;
  if (!url) return <View style={[{ width: size, height: size }, style]} />;
  // one row taller, hanging below the box (the layout keeps size x size)
  if (frac) return <View style={[{ width: size, height: size }, style] as any}><Image src={url} width={size} height={size + 1} style={{ position: 'absolute', left: 0, top: 0, width: size, height: size + 1, opacity: opacity != null && opacity < 1 ? opacity : undefined }} /></View>;
  return <Image src={url} width={size} height={size} style={[opacity != null && opacity < 1 ? { opacity } : undefined, style] as any} />;
}
