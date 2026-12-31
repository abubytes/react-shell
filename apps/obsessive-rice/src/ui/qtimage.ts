// Qt's `Image { smooth: false }` as the scene graph draws it: the item quad (fractional
// position and size) has no antialiasing, so it covers exactly the device pixels whose
// centres fall inside it, and each covered pixel samples its texel nearest-neighbour at
// that centre. The port blits a pre-scaled bitmap with bilinear filtering at the
// fractional position instead (soft, shifted pixel art). `qtPixelImage` returns the
// exact pixels Qt shows, as a whole-pixel bitmap plus its device origin.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { pngDataUrl } from './png.ts';
import { qtSpan } from './qtgeom.ts';

export type Rgba = { w: number; h: number; px: Uint8Array };

/** 8-bit RGB/RGBA non-interlaced PNG, decoded in process (no blocking subprocess at startup). */
function decodePng(path: string): Rgba | null {
  const buf = readFileSync(path);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat: Uint8Array[] = [];
  while (off + 8 <= buf.length) {
    const len = dv.getUint32(off), tag = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (tag === 'IHDR') { w = dv.getUint32(off + 8); h = dv.getUint32(off + 12); depth = data[8]!; type = data[9]!; interlace = data[12]!; }
    else if (tag === 'IDAT') idat.push(data);
    else if (tag === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || (type !== 6 && type !== 2) || interlace) return null;
  const bpp = type === 6 ? 4 : 3, stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const cur = new Uint8Array(stride), prev = new Uint8Array(stride);
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!, row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp]! : 0, b = prev[i]!, c = i >= bpp ? prev[i - bpp]! : 0;
      let v = row[i]!;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const d = (y * w + x) * 4, s = x * bpp;
      px[d] = cur[s]!; px[d + 1] = cur[s + 1]!; px[d + 2] = cur[s + 2]!; px[d + 3] = bpp === 4 ? cur[s + 3]! : 255;
    }
    prev.set(cur);
  }
  return { w, h, px };
}
/** Integer-ratio area average on premultiplied colour (Qt's smooth sourceSize scale). */
function boxDown(img: Rgba, s: number): Rgba | null {
  if (img.w % s || img.h % s) return null;
  const k = img.w / s, kh = img.h / s;
  if (k !== kh) return null;
  const px = new Uint8Array(s * s * 4), n = k * k;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const o = ((y * k + j) * img.w + x * k + i) * 4, al = img.px[o + 3]!;
      r += img.px[o]! * al; g += img.px[o + 1]! * al; b += img.px[o + 2]! * al; a += al;
    }
    const d = (y * s + x) * 4;
    px[d + 3] = Math.round(a / n);
    if (a) { px[d] = Math.round(r / a); px[d + 1] = Math.round(g / a); px[d + 2] = Math.round(b / a); }
  }
  return { w: s, h: s, px };
}

const decoded = new Map<string, Rgba | null>();
/** Decode a PNG (optionally `sourceSize`: Qt's QImageReader smooth scale = area average). */
function load(path: string, source?: number): Rgba | null {
  const k = `${path}|${source ?? ''}`;
  if (decoded.has(k)) return decoded.get(k)!;
  let out: Rgba | null = null;
  try {
    const img = decodePng(path);
    if (img) out = !source || (img.w === source && img.h === source) ? img : boxDown(img, source);
  } catch {}
  if (!out) out = loadPy(path, source);
  decoded.set(k, out);
  return out;
}
function loadPy(path: string, source?: number): Rgba | null {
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
  return out;
}

export type QtPixels = { src: string; x: number; y: number; w: number; h: number };
export type QtSampleOpts = { tile?: boolean; ox?: number; oy?: number };
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** The device pixels Qt shows for `img` drawn as an Image item at (ax, ay, w, h) with smooth: false:
 * the quad's covered pixels (qtSpan), each sampling its texel nearest at the pixel centre. */
export function qtSample(img: Rgba, ax: number, ay: number, w: number, h: number, opts: QtSampleOpts = {}): { x: number; y: number; w: number; h: number; px: Uint8Array } {
  const [x0, x1] = qtSpan(ax, w);
  const [y0, y1] = qtSpan(ay, h);
  const pw = x1 - x0, ph = y1 - y0;
  const out = new Uint8Array(pw * ph * 4);
  const ox = opts.ox ?? 0, oy = opts.oy ?? 0;
  for (let j = 0; j < ph; j++) {
    const cy = y0 + j + 0.5 - ay;
    const v = opts.tile ? mod(Math.floor(cy - oy), img.h) : Math.min(img.h - 1, Math.floor((cy * img.h) / h));
    for (let i = 0; i < pw; i++) {
      const cx = x0 + i + 0.5 - ax;
      const u = opts.tile ? mod(Math.floor(cx - ox), img.w) : Math.min(img.w - 1, Math.floor((cx * img.w) / w));
      const s = (v * img.w + u) * 4, d = (j * pw + i) * 4;
      out[d] = img.px[s]!; out[d + 1] = img.px[s + 1]!; out[d + 2] = img.px[s + 2]!; out[d + 3] = img.px[s + 3]!;
    }
  }
  return { x: x0, y: y0, w: pw, h: ph, px: out };
}

const cache = new Map<string, QtPixels | null>();
const q = (v: number) => Math.round(v * 1024) / 1024;

/**
 * `ax, ay, w, h`: the Image item's rect in device pixels (fractional). `source`: sourceSize.
 * `tile`: fillMode Image.Tile at the image's natural size, grid starting at the item's
 * (ox, oy); otherwise the picture is stretched over the item. Returns null if nothing shows.
 */
export function qtPixelImage(path: string, ax: number, ay: number, w: number, h: number, opts: { source?: number } & QtSampleOpts = {}): QtPixels | null {
  const fx = q(ax - Math.floor(ax)), fy = q(ay - Math.floor(ay));
  const key = `${path}|${opts.source ?? ''}|${opts.tile ? 1 : 0}|${opts.ox ?? 0}|${opts.oy ?? 0}|${fx}|${fy}|${q(w)}|${q(h)}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    hit = null;
    const img = load(path, opts.source);
    // sampled for the origin (fx, fy) inside pixel (0, 0); moved by floor(ax), floor(ay) below
    if (img) {
      const p = qtSample(img, fx, fy, w, h, opts);
      if (p.w > 0 && p.h > 0) hit = { src: pngDataUrl(p.w, p.h, p.px), x: p.x, y: p.y, w: p.w, h: p.h };
    }
    cache.set(key, hit);
  }
  return hit && { ...hit, x: hit.x + Math.floor(ax), y: hit.y + Math.floor(ay) };
}
