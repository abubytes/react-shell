import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  crop, diffImages, dominantColor, expectColorNear, expectDominantColor, expectMatchesGolden, expectRegionNotBlank, inkFraction, parseHex,
  pixelAt, toHex, type Box, type Rgb,
} from './image.ts';
import { decodePng, encodePng, readPng, writePng, type Image } from './png.ts';

const dir = mkdtempSync(join(tmpdir(), 'rs-image-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function solid(width: number, height: number, [r, g, b]: Rgb): Image {
  const data = new Uint8Array(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set([r, g, b, 255], at);
  return { width, height, data };
}

function fill(image: Image, box: Box, color: Rgb): Image {
  const copy = { ...image, data: image.data.slice() };
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) copy.data.set(color, (y * image.width + x) * 4);
  }
  return copy;
}

/** Deterministic noise in all four channels. */
function noise(width: number, height: number): Image {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647) & 255;
  return { width, height, data: Uint8Array.from({ length: width * height * 4 }, next) };
}

/** An independent implementation to check ours against. */
async function ffmpeg(args: string[], input: Uint8Array): Promise<Uint8Array> {
  const proc = Bun.spawn(['ffmpeg', '-v', 'error', ...args], { stdin: new Blob([input as Uint8Array<ArrayBuffer>]), stdout: 'pipe', stderr: 'pipe' });
  const [out, err] = await Promise.all([new Response(proc.stdout).arrayBuffer().then((b) => new Uint8Array(b)), new Response(proc.stderr).text()]);
  if (await proc.exited) throw new Error(err);
  return out;
}
const hasFfmpeg = Bun.which('ffmpeg') !== null;

describe('png', () => {
  test('round-trips, including alpha and 1-pixel images', () => {
    for (const image of [noise(37, 23), noise(1, 1), noise(1, 9), solid(5, 3, [1, 2, 3])]) {
      expect(decodePng(encodePng(image))).toEqual(image);
    }
  });

  test('writes and reads files, creating directories', () => {
    const path = join(dir, 'a/b/noise.png');
    writePng(path, noise(8, 8));
    expect(readPng(path)).toEqual(noise(8, 8));
  });

  test.skipIf(!hasFfmpeg)('decodes every colour type and filter as ffmpeg writes them', async () => {
    const image = noise(41, 17);
    for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255;
    const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '41x17', '-i', '-'];
    const png = ['-f', 'image2pipe', '-c:v', 'png'];
    for (const pred of ['none', 'sub', 'up', 'avg', 'paeth', 'mixed']) {
      for (const format of ['rgba', 'rgb24']) {
        expect(decodePng(await ffmpeg([...raw, ...png, '-pred', pred, '-pix_fmt', format, '-'], image.data))).toEqual(image);
      }
    }
    const rgba = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-'];
    for (const format of ['gray', 'ya8', 'pal8']) {
      const file = await ffmpeg([...raw, ...png, '-pix_fmt', format, '-'], image.data);
      const reference = await ffmpeg(['-f', 'png_pipe', '-i', '-', ...rgba], file);
      expect(decodePng(file).data).toEqual(new Uint8Array(reference));
    }
  });

  test.skipIf(!hasFfmpeg)('writes files ffmpeg can read', async () => {
    const image = noise(20, 10);
    const out = await ffmpeg(['-f', 'png_pipe', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], encodePng(image));
    expect(new Uint8Array(out)).toEqual(new Uint8Array(image.data));
  });

  test('rejects damaged files', () => {
    const good = encodePng(noise(6, 6));
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow('not a PNG');
    expect(() => decodePng(good.slice(0, -20))).toThrow('truncated');
    const flipped = good.slice();
    flipped[45]! ^= 1;
    expect(() => decodePng(flipped)).toThrow('checksum');
  });
});

describe('regions and colours', () => {
  const red: Rgb = [200, 0, 0];
  const image = fill(solid(20, 10, [10, 10, 10]), { x: 5, y: 2, width: 4, height: 3 }, red);

  test('crop keeps the right pixels and refuses to leave the image', () => {
    const part = crop(image, { x: 5, y: 2, width: 4, height: 3 });
    expect(dominantColor(part)).toEqual({ color: red, fraction: 1 });
    expect(pixelAt(image, 8, 4)).toEqual([200, 0, 0]);
    expect(pixelAt(image, 9, 4)).toEqual([10, 10, 10]);
    expect(() => crop(image, { x: 18, y: 0, width: 3, height: 1 })).toThrow('does not fit');
    expect(() => pixelAt(image, 20, 0)).toThrow('outside');
  });

  test('hex', () => {
    expect(parseHex('#E11d48')).toEqual([0xe1, 0x1d, 0x48]);
    expect(toHex([1, 2, 255])).toBe('#0102ff');
    expect(() => parseHex('red')).toThrow();
  });

  test('ink and blankness', () => {
    expect(inkFraction(image)).toBeCloseTo(12 / 200);
    expectRegionNotBlank(image, { x: 0, y: 0, width: 20, height: 10 });
    expect(() => expectRegionNotBlank(image, { x: 10, y: 0, width: 10, height: 10 })).toThrow('is blank');
    // Compression-level noise is still blank.
    const nearly = fill(solid(20, 10, [10, 10, 10]), { x: 0, y: 0, width: 9, height: 9 }, [14, 12, 11]);
    expect(() => expectRegionNotBlank(nearly, { x: 0, y: 0, width: 20, height: 10 })).toThrow('is blank');
  });

  test('colour assertions', () => {
    expectColorNear([100, 100, 100], [106, 94, 100]);
    expect(() => expectColorNear([100, 100, 100], '#6b6464')).toThrow('off by 7');
    expectDominantColor(image, { x: 5, y: 2, width: 4, height: 3 }, '#c80000');
    expect(() => expectDominantColor(image, { x: 0, y: 0, width: 20, height: 10 }, '#c80000')).toThrow('expected a colour');
    expect(() => expectDominantColor(image, { x: 5, y: 2, width: 5, height: 3 }, '#c80000', { minFraction: 0.9 })).toThrow('covers only');
  });
});

describe('diff', () => {
  const base = solid(10, 10, [50, 50, 50]);

  test('finds and outlines changes past the tolerance', () => {
    const box = { x: 2, y: 3, width: 4, height: 5 };
    expect(diffImages(base, base)).toMatchObject({ pixels: 0, box: null });
    expect(diffImages(base, fill(base, box, [54, 50, 50])).pixels).toBe(0);
    const diff = diffImages(base, fill(base, box, [55, 50, 50]));
    expect(diff).toMatchObject({ pixels: 20, fraction: 0.2, box });
    expect(pixelAt(diff.image, 2, 3)).toEqual([255, 0, 255]);
    expect(pixelAt(diff.image, 0, 0)).toEqual([12, 12, 12]);
  });

  test('refuses images of different sizes', () => {
    expect(() => diffImages(base, solid(10, 11, [0, 0, 0]))).toThrow('cannot diff');
  });
});

describe('golden files', () => {
  const options = { goldenDir: join(dir, 'golden'), outDir: join(dir, 'out'), update: false };
  const image = solid(10, 10, [50, 50, 50]);

  test('missing, recorded, matching, differing', () => {
    expect(() => expectMatchesGolden(image, 'x', options)).toThrow('UPDATE_GOLDEN=1');
    expectMatchesGolden(image, 'x', { ...options, update: true });
    expectMatchesGolden(image, 'x', options);

    const changed = fill(image, { x: 0, y: 0, width: 1, height: 1 }, [255, 0, 0]);
    expect(() => expectMatchesGolden(changed, 'x', options)).toThrow('1.00% of pixels differ');
    expect(existsSync(join(dir, 'out/x.diff.png'))).toBe(true);
    expect(readPng(join(dir, 'out/x.actual.png'))).toEqual(changed);
    expectMatchesGolden(changed, 'x', { ...options, maxFraction: 0.01 });

    expect(() => expectMatchesGolden(solid(9, 10, [0, 0, 0]), 'x', options)).toThrow('size is 9x10');
  });

  test('UPDATE_GOLDEN is read from the environment', () => {
    const { update: _, ...fromEnv } = options;
    const saved = process.env.UPDATE_GOLDEN;
    try {
      for (const off of ['0', '']) {
        process.env.UPDATE_GOLDEN = off;
        expect(() => expectMatchesGolden(image, 'env', fromEnv)).toThrow('no golden');
      }
      process.env.UPDATE_GOLDEN = '1';
      expectMatchesGolden(image, 'env', fromEnv);
      expect(existsSync(join(dir, 'golden/env.png'))).toBe(true);
    } finally {
      if (saved === undefined) delete process.env.UPDATE_GOLDEN;
      else process.env.UPDATE_GOLDEN = saved;
    }
  });

  test('names cannot escape the directory', () => {
    expect(() => expectMatchesGolden(image, '../x', options)).toThrow('directories');
  });
});
