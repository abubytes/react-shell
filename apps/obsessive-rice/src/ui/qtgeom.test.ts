// tear property tests for the Qt geometry rules the port reproduces by hand (qtgeom.ts) and the
// smooth: false Image sampling built on them (qtimage.ts). Run: bun test apps/obsessive-rice
import { expect } from 'bun:test';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/bun';
import { centred, pinned, qtSnap, qtSpan } from './qtgeom.ts';
import { qtSample, type Rgba } from './qtimage.ts';

// Positions and sizes on a 1/8 px grid, small, so half-pixel edges (the rounding boundary) are common.
const eighth = (min: number, max: number) => gen.int({ min: min * 8, max: max * 8 }).map((n) => n / 8);
// Pixels whose centre lies in [x, x + w), counted the slow way.
const covered = (x: number, w: number) => {
  let n = 0;
  for (let p = Math.floor(x) - 2; p <= Math.ceil(x + w) + 2; p++) if (p + 0.5 >= x && p + 0.5 < x + w) n++;
  return n;
};

propTest(
  'qtSpan covers exactly the pixels whose centres fall in the quad',
  property(eighth(-20, 60), eighth(0, 40), (x, w, cx) => {
    cx.collect(x % 1 === 0.5 ? 'edge on a pixel centre' : 'edge elsewhere');
    const [L, R] = qtSpan(x, w);
    expect(Number.isInteger(L) && Number.isInteger(R)).toBe(true);
    expect(R - L).toBe(covered(x, w));
    if (R > L) {
      expect(L + 0.5).toBeGreaterThanOrEqual(x);
      expect(L - 0.5).toBeLessThan(x);
      expect(R - 0.5).toBeLessThan(x + w);
      expect(R + 0.5).toBeGreaterThanOrEqual(x + w);
    }
  }),
);

// Segments laid end to end (a Row/Repeater of fractional widths, HourBars columns, Grid cells):
// they tile the bar exactly, with no gap and no overlap, and each is floor(w) or ceil(w) wide.
propTest(
  'abutting fractional segments tile the bar exactly',
  property(eighth(-4, 8), gen.array(eighth(0, 30), { minLength: 1, maxLength: 12 }), (x0, widths) => {
    let x = x0;
    let prevR: number | null = null;
    for (const w of widths) {
      const [L, R] = qtSpan(x, w);
      if (prevR !== null) expect(L).toBe(prevR);
      expect(R - L).toBeGreaterThanOrEqual(Math.floor(w));
      expect(R - L).toBeLessThanOrEqual(Math.ceil(w));
      prevR = R;
      x += w;
    }
    expect(prevR! - qtSnap(x0)).toBe(qtSnap(x) - qtSnap(x0));
  }),
);

// The limbo calendar: 7 columns of (gridW - 8) / 7 at x = 1 + i * (w + 1) (Grid spacing 1).
propTest(
  'calendar grid: every gap between snapped cells is exactly the 1px spacing',
  property(gen.int({ min: 60, max: 420 }), (gridW) => {
    const w = (gridW - 8) / 7;
    const spans = Array.from({ length: 7 }, (_, i) => qtSpan(1 + i * (w + 1), w));
    for (let i = 1; i < 7; i++) expect(spans[i]![0] - spans[i - 1]![1]).toBe(1);
    expect(spans[0]![0]).toBe(1);
    expect(spans[6]![1]).toBe(gridW - 1);
  }),
);

propTest(
  'centred / pinned put a whole-pixel box exactly on a fractional point',
  property(eighth(-50, 200), gen.int({ min: 0, max: 60 }), (c, size) => {
    const { at, shift } = centred(c, size);
    expect(Number.isInteger(at)).toBe(true);
    expect(shift).toBeGreaterThanOrEqual(0);
    expect(shift).toBeLessThan(1);
    expect(at + shift + size / 2).toBeCloseTo(c, 9);
    const p = pinned(c);
    expect(p.at + p.shift).toBeCloseTo(c, 9);
  }),
);

// A sw x 1 image whose red channel is the texel index: what each output pixel samples is readable.
const indexed = (sw: number): Rgba => {
  const px = new Uint8Array(sw * 4);
  for (let u = 0; u < sw; u++) px.set([u, 0, 0, 255], u * 4);
  return { w: sw, h: 1, px };
};
const reds = (p: { px: Uint8Array; w: number }) => Array.from({ length: p.w }, (_, i) => p.px[i * 4]!);

propTest(
  'smooth:false stretch: the quad shows qtSpan pixels, texels in order, first to last, same at any whole-pixel offset',
  property(gen.int({ min: 1, max: 40 }), eighth(-6, 6), eighth(1, 50), gen.int({ min: -5, max: 5 }), (sw, ax, w, k) => {
    const img = indexed(sw);
    const p = qtSample(img, ax, 0, w, 1);
    const [L, R] = qtSpan(ax, w);
    expect([p.x, p.w]).toEqual([L, R - L]);
    const u = reds(p);
    for (let i = 1; i < u.length; i++) expect(u[i]!).toBeGreaterThanOrEqual(u[i - 1]!);
    for (const t of u) expect(t).toBeLessThan(sw);
    if (u.length && w >= sw) expect([u[0], u[u.length - 1]]).toEqual([0, sw - 1]);
    const moved = qtSample(img, ax + k, 0, w, 1);
    expect(moved.x).toBe(p.x + k);
    expect(reds(moved)).toEqual(u);
    // at whole pixels and natural size it is a plain copy
    expect(reds(qtSample(img, Math.round(ax), 0, sw, 1))).toEqual(reds({ px: img.px, w: sw }));
  }),
);

propTest(
  'smooth:false tile: the pattern repeats every tile and moves with the grid origin',
  property(gen.int({ min: 1, max: 12 }), eighth(-4, 4), eighth(1, 60), gen.int({ min: -20, max: 20 }), (tile, ax, w, ox) => {
    const img = indexed(tile);
    const u = reds(qtSample(img, ax, 0, w, 1, { tile: true, ox }));
    for (let i = tile; i < u.length; i++) expect(u[i]).toBe(u[i - tile]);
    for (let i = 1; i < u.length; i++) expect(u[i]).toBe((u[i - 1]! + 1) % tile);
    expect(reds(qtSample(img, ax, 0, w, 1, { tile: true, ox: ox + tile }))).toEqual(u);
  }),
);
