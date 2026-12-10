import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

/** 8-bit straight-alpha RGBA, row-major, no padding. */
export interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bytes per pixel by PNG colour type, for 8-bit samples. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Decodes any non-interlaced PNG with 8-bit samples. Throws on anything else or on corruption. */
export function decodePng(file: Uint8Array): Image {
  if (file.length < 8 || SIGNATURE.some((byte, i) => file[i] !== byte)) throw new Error('not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);

  let header: { width: number; height: number; colorType: number } | undefined;
  let palette: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;
  const idat: Uint8Array[] = [];

  for (let at = 8, ended = false; !ended; ) {
    if (at + 12 > file.length) throw new Error('truncated PNG');
    const length = view.getUint32(at);
    if (at + 12 + length > file.length) throw new Error('truncated PNG');
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + length);
    if (crc32(file.subarray(at + 4, at + 8 + length)) !== view.getUint32(at + 8 + length)) {
      throw new Error(`corrupt PNG: bad checksum in ${type}`);
    }
    switch (type) {
      case 'IHDR': {
        const width = view.getUint32(at + 8);
        const height = view.getUint32(at + 12);
        const [depth, colorType, , , interlace] = body.subarray(8);
        if (depth !== 8) throw new Error(`unsupported PNG: ${depth}-bit samples`);
        if (interlace) throw new Error('unsupported PNG: interlaced');
        if (CHANNELS[colorType!] === undefined) throw new Error(`corrupt PNG: colour type ${colorType}`);
        header = { width, height, colorType: colorType! };
        break;
      }
      case 'PLTE':
        palette = body;
        break;
      case 'tRNS':
        transparency = body;
        break;
      case 'IDAT':
        idat.push(body);
        break;
      case 'IEND':
        ended = true;
        break;
    }
    at += 12 + length;
  }
  if (!header) throw new Error('corrupt PNG: no IHDR');

  const { width, height, colorType } = header;
  const bpp = CHANNELS[colorType]!;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length !== (stride + 1) * height) throw new Error('corrupt PNG: wrong amount of pixel data');
  const pixels = unfilter(raw, stride, height, bpp);

  const data = new Uint8Array(width * height * 4);
  for (let from = 0, to = 0; to < data.length; from += bpp, to += 4) {
    const a = pixels[from]!;
    let alpha = 255;
    if (colorType === 3) {
      if (!palette || a * 3 + 2 >= palette.length) throw new Error('corrupt PNG: palette index out of range');
      data.set(palette.subarray(a * 3, a * 3 + 3), to);
      alpha = transparency?.[a] ?? 255;
    } else if (colorType === 0 || colorType === 4) {
      data.fill(a, to, to + 3);
      if (colorType === 4) alpha = pixels[from + 1]!;
      else if (transparency && transparency[1] === a) alpha = 0;
    } else {
      data.set(pixels.subarray(from, from + 3), to);
      if (colorType === 6) alpha = pixels[from + 3]!;
      // For RGB, tRNS names the one transparent colour, as 16-bit samples.
      else if (transparency && [0, 1, 2].every((c) => transparency[c * 2 + 1] === pixels[from + c])) alpha = 0;
    }
    data[to + 3] = alpha;
  }
  return { width, height, data };
}

function unfilter(raw: Uint8Array, stride: number, height: number, bpp: number): Uint8Array {
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    if (filter > 4) throw new Error(`corrupt PNG: filter ${filter}`);
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? out[row + x - bpp]! : 0;
      const up = y > 0 ? out[row + x - stride]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const upLeft = x >= bpp && y > 0 ? out[row + x - stride - bpp]! : 0;
        const p = left + up - upLeft;
        const dl = Math.abs(p - left);
        const du = Math.abs(p - up);
        const dul = Math.abs(p - upLeft);
        predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
      }
      out[row + x] = raw[src + x]! + predicted;
    }
  }
  return out;
}

export function encodePng({ width, height, data }: Image): Uint8Array {
  const stride = width * 4;
  // Filter 2 (Up) costs nothing to apply and suits flat UI well.
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (stride + 1);
    raw[to] = 2;
    for (let x = 0; x < stride; x++) {
      raw[to + 1 + x] = data[y * stride + x]! - (y > 0 ? data[(y - 1) * stride + x]! : 0);
    }
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export const readPng = (path: string): Image => decodePng(readFileSync(path));

export function writePng(path: string, image: Image): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePng(image));
}
