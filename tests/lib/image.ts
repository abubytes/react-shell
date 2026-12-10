import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Box } from '../../packages/cli/src/hyprland.ts';
import { readPng, writePng, type Image } from './png.ts';

export type { Box } from '../../packages/cli/src/hyprland.ts';
export type Rgb = readonly [number, number, number];

export const ARTIFACTS = join(import.meta.dir, '../../artifacts/e2e');
const GOLDEN_DIR = join(import.meta.dir, '../golden');

// ---------------------------------------------------------------- reading

export function parseHex(hex: string): Rgb {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`not a #rrggbb colour: ${hex}`);
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)];
}

export const toHex = (rgb: Rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** The largest difference in any channel. */
export const colorDistance = (a: Rgb, b: Rgb) => Math.max(...a.map((c, i) => Math.abs(c - b[i]!)));

export function pixelAt(image: Image, x: number, y: number): Rgb {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= image.width || y >= image.height) {
    throw new Error(`pixel ${x},${y} is outside the ${image.width}x${image.height} image`);
  }
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
}

/** Copies out a region. Throws if it isn't entirely inside the image. */
export function crop(image: Image, { x, y, width, height }: Box): Image {
  if (![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 || width < 1 || height < 1 || x + width > image.width || y + height > image.height) {
    throw new Error(`region ${width}x${height}+${x}+${y} does not fit the ${image.width}x${image.height} image`);
  }
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}

/** The most common colour and the share of pixels that have it (alpha ignored). */
export function dominantColor(image: Image): { color: Rgb; fraction: number } {
  const counts = new Map<number, number>();
  let best = 0;
  let bestCount = 0;
  const { data } = image;
  for (let at = 0; at < data.length; at += 4) {
    const key = (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return { color: [best >> 16, (best >> 8) & 255, best & 255], fraction: bestCount / (data.length / 4) };
}

/** The share of pixels differing from the dominant colour by more than `tolerance`. */
export function inkFraction(image: Image, tolerance = 12): number {
  const [r, g, b] = dominantColor(image).color;
  const { data } = image;
  let ink = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (Math.abs(data[at]! - r) > tolerance || Math.abs(data[at + 1]! - g) > tolerance || Math.abs(data[at + 2]! - b) > tolerance) ink++;
  }
  return ink / (data.length / 4);
}

// ---------------------------------------------------------------- diffing

export interface ImageDiff {
  /** Pixels differing by more than the tolerance. */
  pixels: number;
  fraction: number;
  /** Bounds of those pixels, or null if there are none. */
  box: Box | null;
  /** The first image dimmed, with differing pixels in magenta. */
  image: Image;
}

/** `tolerance` is the largest per-channel difference (0-255) that still counts as equal. */
export function diffImages(a: Image, b: Image, tolerance = 4): ImageDiff {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`cannot diff ${a.width}x${a.height} against ${b.width}x${b.height}`);
  }
  const data = new Uint8Array(a.data.length);
  let pixels = 0;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  for (let at = 0; at < data.length; at += 4) {
    let worst = 0;
    for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(a.data[at + c]! - b.data[at + c]!));
    if (worst > tolerance) {
      pixels++;
      const x = (at / 4) % a.width;
      const y = Math.floor(at / 4 / a.width);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      data.set([255, 0, 255, 255], at);
    } else {
      const gray = (a.data[at]! + a.data[at + 1]! + a.data[at + 2]!) / 12;
      data.set([gray, gray, gray, 255], at);
    }
  }
  return {
    pixels,
    fraction: pixels / (data.length / 4),
    box: pixels ? { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } : null,
    image: { width: a.width, height: a.height, data },
  };
}

// ---------------------------------------------------------------- assertions

const percent = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;
const where = ({ x, y, width, height }: Box) => `${width}x${height}+${x}+${y}`;

/** Fails if nearly every pixel of the region has the same colour. */
export function expectRegionNotBlank(image: Image, region: Box, { minInk = 0.005, tolerance = 12 } = {}): void {
  const part = crop(image, region);
  const ink = inkFraction(part, tolerance);
  if (ink < minInk) {
    throw new Error(`region ${where(region)} is blank: ${percent(1 - ink)} is ${toHex(dominantColor(part).color)} (need ${percent(minInk)} of anything else)`);
  }
}

export function expectColorNear(actual: Rgb, expected: Rgb | string, tolerance = 6): void {
  const want = typeof expected === 'string' ? parseHex(expected) : expected;
  const distance = colorDistance(actual, want);
  if (distance > tolerance) throw new Error(`expected a colour near ${toHex(want)}, got ${toHex(actual)} (off by ${distance}, tolerance ${tolerance})`);
}

/** Fails unless `expected` is the most common colour and covers at least `minFraction` of the region. */
export function expectDominantColor(image: Image, region: Box, expected: Rgb | string, { tolerance = 6, minFraction = 0.5 } = {}): void {
  const { color, fraction } = dominantColor(crop(image, region));
  expectColorNear(color, expected, tolerance);
  if (fraction < minFraction) throw new Error(`${toHex(color)} covers only ${percent(fraction)} of ${where(region)}, need ${percent(minFraction)}`);
}

export interface GoldenOptions {
  tolerance?: number;
  /** Share of pixels allowed to differ. */
  maxFraction?: number;
  goldenDir?: string;
  /** Where the actual image and the diff go on failure. */
  outDir?: string;
  update?: boolean;
}

/**
 * Compares against tests/golden/<name>.png. `UPDATE_GOLDEN=1` rewrites the file instead;
 * a missing golden is a failure, so a test can't pass by never having been recorded.
 */
export function expectMatchesGolden(
  image: Image,
  name: string,
  {
    tolerance = 4,
    maxFraction = 0.001,
    goldenDir = GOLDEN_DIR,
    outDir = ARTIFACTS,
    update = !['', '0', undefined].includes(process.env.UPDATE_GOLDEN),
  }: GoldenOptions = {},
): void {
  if (basename(name) !== name) throw new Error(`golden names cannot contain directories: ${name}`);
  const golden = join(goldenDir, `${name}.png`);
  if (update) {
    writePng(golden, image);
    return;
  }
  const actual = join(outDir, `${name}.actual.png`);
  if (!existsSync(golden)) {
    writePng(actual, image);
    throw new Error(`no golden image at ${golden}; inspect ${actual}, then rerun with UPDATE_GOLDEN=1`);
  }
  const expected = readPng(golden);
  if (expected.width !== image.width || expected.height !== image.height) {
    writePng(actual, image);
    throw new Error(`${name}: size is ${image.width}x${image.height}, golden is ${expected.width}x${expected.height}; see ${actual}`);
  }
  const diff = diffImages(expected, image, tolerance);
  if (diff.fraction > maxFraction) {
    writePng(actual, image);
    const diffPath = join(outDir, `${name}.diff.png`);
    writePng(diffPath, diff.image);
    throw new Error(`${name}: ${percent(diff.fraction)} of pixels differ from the golden, within ${where(diff.box!)}; see ${diffPath}`);
  }
}
