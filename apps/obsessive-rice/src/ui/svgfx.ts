// Things QML draws with Canvas or Image.Tile, made as small SVGs for <Image>:
// diagonal waste stripes and tiled pixel-art icons. Cached by geometry.
import { readFileSync } from 'node:fs';

const cache = new Map<string, string>();
export function stripesSvg(w: number, h: number, colour: string, step: number, lw: number, phase: number, vertical = true): string {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const key = `s|${w}|${h}|${colour}|${step}|${lw}|${phase % step}|${vertical}`;
  let v = cache.get(key);
  if (v) return v;
  // HourBars Stripes: vertical lines from (0, t+across) to (across, t); rows (t+across, 0) to (t, across).
  const across = vertical ? w : h, along = vertical ? h : w;
  let d = '';
  const start = -(phase % step) - Math.ceil(across / step) * step;
  for (let t = start; t < along; t += step) d += vertical ? `M0 ${t + across}L${across} ${t}` : `M${t + across} 0L${t} ${across}`;
  v = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path d="${d}" stroke="${colour}" stroke-width="${lw}" fill="none"/></svg>`)}`;
  cache.set(key, v);
  return v;
}

const b64 = new Map<string, string | null>();
function pngB64(path: string): string | null {
  if (!b64.has(path)) {
    try {
      b64.set(path, readFileSync(path).toString('base64'));
    } catch {
      b64.set(path, null);
    }
  }
  return b64.get(path)!;
}
/** fillMode: Image.Tile of a PNG (drawn at its natural size, pixelated). */
export function tileSvg(path: string, w: number, h: number, tile = 40): string | null {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const key = `t|${path}|${w}|${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const data = pngB64(path);
  if (!data) return null;
  const v = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs><pattern id="p" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse"><image width="${tile}" height="${tile}" style="image-rendering:pixelated" xlink:href="data:image/png;base64,${data}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`,
  )}`;
  cache.set(key, v);
  return v;
}
