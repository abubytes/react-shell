// Things QML draws with Canvas or Image.Tile, made as small SVGs for <Image>:
// diagonal waste stripes and tiled pixel-art icons. Cached by geometry.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pngDataUrl } from './png.ts';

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
export function tileSvg(path: string, w: number, h: number, tile = 40, centred = false): string | null {
  // QQuickImage Tile honours its alignment (default AlignHCenter / AlignVCenter): the grid
  // starts at int((size - tile) / 2) of the item's own (fractional) size, truncated toward 0.
  const ox = centred ? Math.trunc((w - tile) / 2) : 0, oy = centred ? Math.trunc((h - tile) / 2) : 0;
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const key = `t|${path}|${w}|${h}|${ox}|${oy}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const data = pngB64(path);
  if (!data) return null;
  const v = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs><pattern id="p" x="${ox}" y="${oy}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse"><image width="${tile}" height="${tile}" style="image-rendering:pixelated" xlink:href="data:image/png;base64,${data}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`,
  )}`;
  cache.set(key, v);
  return v;
}

/** WeekView segment fill: the icon tiled upright at 26px over a side x side square
 * (side = w + 1.6h, Qt's Image.Tile from the top-left), as a real PNG; the caller
 * centres it on the segment and turns it 45 degrees with a style transform. (librsvg
 * 2.63 draws raster images upright under any rotation, so no SVG wrapper here.) */
const iconPx = new Map<string, Uint8Array | null>();
function iconRgba(path: string, tile: number): Uint8Array | null {
  const k = `${path}|${tile}`;
  if (iconPx.has(k)) return iconPx.get(k)!;
  let px: Uint8Array | null = null;
  try {
    let png = path;
    if (/\.svg$/i.test(path)) {
      png = join(tmpdir(), 'rs-week-icons', path.replace(/[^a-z0-9.]+/gi, '_') + '.png');
      if (!existsSync(png)) { mkdirSync(join(tmpdir(), 'rs-week-icons'), { recursive: true }); spawnSync('rsvg-convert', ['-w', '52', '-h', '52', '-o', png, path]); }
    }
    // decode + smooth-scale once (PIL), like Image { sourceSize: 26; smooth: true }
    const r = spawnSync('python3', ['-c', 'import sys;from PIL import Image;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").resize((int(sys.argv[2]),)*2,Image.LANCZOS).tobytes())', png, String(tile)], { maxBuffer: 1 << 20 });
    if (r.status === 0 && r.stdout.length === tile * tile * 4) px = new Uint8Array(r.stdout);
  } catch {}
  iconPx.set(k, px);
  return px;
}
export function iconTileSquare(path: string, side: number, tile = 26): string | null {
  side = Math.max(1, Math.round(side));
  const key = `q|${path}|${side}|${tile}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const px = iconRgba(path, tile);
  if (!px) return null;
  const out = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    const row = (y % tile) * tile * 4;
    for (let x = 0; x < side; x += tile) {
      const n = Math.min(tile, side - x);
      out.set(px.subarray(row, row + n * 4), (y * side + x) * 4);
    }
  }
  const v = pngDataUrl(side, side, out);
  cache.set(key, v);
  return v;
}
