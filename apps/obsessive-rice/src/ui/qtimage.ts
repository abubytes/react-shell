// Qt's `Image { smooth: false }` as the scene graph draws it: the item quad (fractional
// position and size) has no antialiasing, so it covers exactly the device pixels whose
// centres fall inside it, and each covered pixel samples its texel nearest-neighbour at
// that centre. The port blits a pre-scaled bitmap with bilinear filtering at the
// fractional position instead (soft, shifted pixel art). `qtPixelImage` returns the
// exact pixels Qt shows, as a whole-pixel bitmap plus its device origin.
import { spawnSync } from 'node:child_process';
import { pngDataUrl } from './png.ts';

type Rgba = { w: number; h: number; px: Uint8Array };
const decoded = new Map<string, Rgba | null>();
/** Decode a PNG (optionally `sourceSize`: Qt's QImageReader smooth scale = area average). */
function load(path: string, source?: number): Rgba | null {
  const k = `${path}|${source ?? ''}`;
  if (decoded.has(k)) return decoded.get(k)!;
  let out: Rgba | null = null;
  try {
    const py = 'import sys,struct;from PIL import Image;i=Image.open(sys.argv[1]).convert("RGBA");s=int(sys.argv[2])\n'
      + 'if s>0 and i.size!=(s,s): i=i.resize((s,s),Image.BOX)\n'
      + 'sys.stdout.buffer.write(struct.pack("<II",*i.size)+i.tobytes())';
    const r = spawnSync('python3', ['-c', py, path, String(source ?? 0)], { maxBuffer: 1 << 24 });
    if (r.status === 0 && r.stdout.length >= 8) {
      const b = new Uint8Array(r.stdout);
      const dv = new DataView(b.buffer, b.byteOffset, 8);
      const w = dv.getUint32(0, true), h = dv.getUint32(4, true);
      if (b.length === 8 + w * h * 4) out = { w, h, px: b.subarray(8) };
    }
  } catch {}
  decoded.set(k, out);
  return out;
}

export type QtPixels = { src: string; x: number; y: number; w: number; h: number };
const cache = new Map<string, QtPixels | null>();
const q = (v: number) => Math.round(v * 1024) / 1024;

/**
 * `ax, ay, w, h`: the Image item's rect in device pixels (fractional). `source`: sourceSize.
 * `tile`: fillMode Image.Tile at the image's natural size, grid starting at the item's
 * (ox, oy); otherwise the picture is stretched over the item. Returns null if nothing shows.
 */
export function qtPixelImage(path: string, ax: number, ay: number, w: number, h: number, opts: { source?: number; tile?: boolean; ox?: number; oy?: number } = {}): QtPixels | null {
  const fx = q(ax - Math.floor(ax)), fy = q(ay - Math.floor(ay));
  const key = `${path}|${opts.source ?? ''}|${opts.tile ? 1 : 0}|${opts.ox ?? 0}|${opts.oy ?? 0}|${fx}|${fy}|${q(w)}|${q(h)}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    hit = null;
    const img = load(path, opts.source);
    // computed for the origin (fx, fy) inside pixel (0, 0); moved by floor(ax), floor(ay) below
    const x0 = Math.ceil(fx - 0.5), x1 = Math.ceil(fx + w - 0.5);
    const y0 = Math.ceil(fy - 0.5), y1 = Math.ceil(fy + h - 0.5);
    const pw = x1 - x0, ph = y1 - y0;
    if (img && pw > 0 && ph > 0) {
      const out = new Uint8Array(pw * ph * 4);
      const ox = opts.ox ?? 0, oy = opts.oy ?? 0;
      const mod = (a: number, n: number) => ((a % n) + n) % n;
      for (let j = 0; j < ph; j++) {
        const cy = y0 + j + 0.5 - fy;
        const v = opts.tile ? mod(Math.floor(cy - oy), img.h) : Math.min(img.h - 1, Math.floor((cy * img.h) / h));
        for (let i = 0; i < pw; i++) {
          const cx = x0 + i + 0.5 - fx;
          const u = opts.tile ? mod(Math.floor(cx - ox), img.w) : Math.min(img.w - 1, Math.floor((cx * img.w) / w));
          const s = (v * img.w + u) * 4, d = (j * pw + i) * 4;
          out[d] = img.px[s]!; out[d + 1] = img.px[s + 1]!; out[d + 2] = img.px[s + 2]!; out[d + 3] = img.px[s + 3]!;
        }
      }
      hit = { src: pngDataUrl(pw, ph, out), x: x0, y: y0, w: pw, h: ph };
    }
    cache.set(key, hit);
  }
  return hit && { ...hit, x: hit.x + Math.floor(ax), y: hit.y + Math.floor(ay) };
}
