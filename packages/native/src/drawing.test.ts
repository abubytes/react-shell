// Offscreen drawing: needs no compositor.
import { afterEach, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageSize, measureText, OffscreenSurface, symbols, type DrawContext, type Rgba } from './index.ts';

const rgba = (r: number, g: number, b: number, a = 1): Rgba => ({ r, g, b, a });
const red = rgba(1, 0, 0);
const blue = rgba(0, 0, 1);
const white = rgba(1, 1, 1);

let open: OffscreenSurface[] = [];
afterEach(() => {
  for (const s of open) s.destroy();
  open = [];
});

function surface(width: number, height: number): OffscreenSurface {
  const s = new OffscreenSurface(width, height);
  open.push(s);
  return s;
}

function render(width: number, height: number, draw: (g: DrawContext) => void): OffscreenSurface {
  const s = surface(width, height);
  s.beginFrame();
  draw(s.draw);
  s.endFrame();
  return s;
}

/** Within 2 of the expected 0..255 channels. */
function expectPixel(s: OffscreenSurface, x: number, y: number, r: number, g: number, b: number, a: number) {
  const p = s.getPixel(x, y);
  const ok = [p.r - r, p.g - g, p.b - b, p.a - a].every((d) => Math.abs(d) <= 2);
  expect(ok ? [r, g, b, a] : [p.r, p.g, p.b, p.a]).toEqual([r, g, b, a]);
}

/** Bounding box of pixels with any alpha. */
function inkBounds(s: OffscreenSurface) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.getPixel(x, y).a < 40) continue;
      x0 = Math.min(x0, x), y0 = Math.min(y0, y), x1 = Math.max(x1, x + 1), y1 = Math.max(y1, y + 1);
    }
  }
  return { x0, y0, x1, y1 };
}

test('a new frame is transparent and rounded corners are cut', () => {
  const s = render(60, 40, (g) => g.roundedRect(10, 5, 40, 30, [12, 0, 12, 0], red));
  expectPixel(s, 0, 0, 0, 0, 0, 0);
  expectPixel(s, 30, 20, 255, 0, 0, 255);
  expect(s.getPixel(10, 5).a).toBe(0); // top left, rounded
  expect(s.getPixel(49, 5).a).toBe(255); // top right, square
  expect(s.getPixel(49, 34).a).toBe(0); // bottom right, rounded
  expect(s.getPixel(10, 34).a).toBe(255); // bottom left, square
  s.beginFrame();
  s.endFrame();
  expectPixel(s, 30, 20, 0, 0, 0, 0);
});

test('colours blend as straight alpha', () => {
  const s = render(10, 10, (g) => {
    g.roundedRect(0, 0, 10, 10, 0, rgba(0, 1, 0, 0.5));
  });
  expectPixel(s, 5, 5, 0, 255, 0, 128);
});

test('gradients follow CSS angles and honour every stop', () => {
  const stops = [
    { offset: 0, color: red },
    { offset: 0.5, color: white },
    { offset: 1, color: blue },
  ];
  const right = render(101, 20, (g) => g.linearGradient(0, 0, 101, 20, 0, 90, stops));
  expect(right.getPixel(0, 10).r).toBeGreaterThan(250);
  expect(right.getPixel(0, 10).b).toBeLessThan(5);
  expectPixel(right, 50, 10, 255, 255, 255, 255);
  expect(right.getPixel(100, 10).r).toBeLessThan(5);
  const up = render(20, 100, (g) => g.linearGradient(0, 0, 20, 100, 0, 0, stops));
  expect(up.getPixel(10, 99).r).toBeGreaterThan(250);
  expect(up.getPixel(10, 0).b).toBeGreaterThan(250);
});

test('the two-stop gradient symbol draws', () => {
  const s = surface(100, 10);
  s.beginFrame();
  symbols.rs_draw_linear_gradient(null, s.id, 0, 0, 100, 10, 0, 0, 0, 0, 90, 1, 0, 0, 1, 0, 0, 1, 1);
  s.endFrame();
  expect(s.getPixel(2, 5).r).toBeGreaterThan(240);
  expect(s.getPixel(97, 5).b).toBeGreaterThan(240);
});

test('a border stays inside its box', () => {
  const s = render(40, 40, (g) => g.strokeRoundedRect(10, 10, 20, 20, 0, 2, red));
  expectPixel(s, 10, 20, 255, 0, 0, 255);
  expectPixel(s, 11, 20, 255, 0, 0, 255);
  expectPixel(s, 9, 20, 0, 0, 0, 0);
  expectPixel(s, 12, 20, 0, 0, 0, 0);
});

test('shadows fade outwards, follow the offset and spare the box', () => {
  const s = render(120, 120, (g) =>
    g.shadow(40, 40, 40, 40, 8, { offsetY: 10, blur: 20, color: rgba(0, 0, 0, 1) }));
  expect(s.getPixel(60, 60).a).toBe(0); // under the box
  const below = s.getPixel(60, 85).a;
  const far = s.getPixel(60, 100).a;
  expect(below).toBeGreaterThan(far);
  expect(far).toBeGreaterThan(0);
  expect(below).toBeGreaterThan(s.getPixel(60, 35).a); // offset down
  expect(s.getPixel(60, 2).a).toBe(0);
  expect(s.getPixel(30, 70).a).toBe(s.getPixel(89, 70).a); // symmetric
});

test('a big shadow, painted as a rim, looks like one painted whole', () => {
  // A hair of rotation turns the shortcut off without moving any pixel.
  const draw = (angle: number) =>
    render(700, 600, (g) => {
      g.rotate(angle);
      g.shadow(60.3, 50.6, 560.5, 470.2, 18, { offsetX: 4, offsetY: 18, blur: 40, color: rgba(0, 0, 0, 0.6) });
    });
  const [rim, whole] = [draw(0), draw(1e-9)];
  let worst = 0;
  for (let y = 0; y < 600; y++) {
    for (let x = 0; x < 700; x++) worst = Math.max(worst, Math.abs(rim.getPixel(x, y).a - whole.getPixel(x, y).a));
  }
  expect(worst).toBeLessThanOrEqual(3);
  expect(rim.getPixel(340, 300).a).toBe(0);
  expect(rim.getPixel(340, 540).a).toBeGreaterThan(40);
});

test('an opacity group is composited as a whole', () => {
  const s = render(40, 20, (g) => {
    g.pushOpacity(0.5);
    g.roundedRect(0, 0, 30, 20, 0, red);
    g.roundedRect(10, 0, 30, 20, 0, red);
    g.popOpacity();
    g.roundedRect(0, 0, 4, 4, 0, blue);
  });
  expectPixel(s, 5, 10, 255, 0, 0, 128);
  expectPixel(s, 20, 10, 255, 0, 0, 128); // the overlap is no denser
  expectPixel(s, 2, 2, 0, 0, 255, 255); // popped
});

test('clip, transforms and restore nest', () => {
  const s = render(100, 100, (g) => {
    g.save();
    g.clipRoundedRect(0, 0, 50, 50, 0);
    g.translate(20, 20);
    g.scale(2);
    g.roundedRect(0, 0, 40, 40, 0, red); // 20..100 before the clip
    g.restore();
    g.roundedRect(90, 90, 10, 10, 0, blue);
  });
  expectPixel(s, 10, 10, 0, 0, 0, 0);
  expectPixel(s, 45, 45, 255, 0, 0, 255);
  expectPixel(s, 60, 45, 0, 0, 0, 0);
  expectPixel(s, 95, 95, 0, 0, 255, 255);

  const turned = render(100, 100, (g) => {
    g.translate(50, 50);
    g.rotate(Math.PI / 2);
    g.roundedRect(10, -5, 30, 10, 0, red); // now points down
  });
  expectPixel(turned, 50, 75, 255, 0, 0, 255);
  expectPixel(turned, 75, 50, 0, 0, 0, 0);
});

test('unbalanced state does not leak into the next frame', () => {
  const s = surface(20, 20);
  s.beginFrame();
  s.draw.popOpacity();
  s.draw.restore();
  s.draw.pushOpacity(0.5);
  s.draw.save();
  s.draw.clipRoundedRect(0, 0, 1, 1);
  s.endFrame();
  s.beginFrame();
  s.draw.roundedRect(0, 0, 20, 20, 0, red);
  s.endFrame();
  expectPixel(s, 10, 10, 255, 0, 0, 255);
});

test('circles, arcs and paths', () => {
  const s = render(120, 40, (g) => {
    g.circle(20, 20, 15, red);
    g.arc(60, 20, 12, 4, 0, Math.PI, blue); // clockwise from 3 o'clock: lower half
    g.fillPath(
      [{ op: 'M', x: 90, y: 5 }, { op: 'L', x: 115, y: 5 }, { op: 'L', x: 115, y: 35 }, { op: 'Z' }], white,
    );
    g.strokePath([{ op: 'M', x: 80, y: 0 }, { op: 'C', x1: 80, y1: 10, x2: 80, y2: 30, x: 80, y: 40 }], 2, red);
    g.strokePath(
      [{ op: 'M', x: 102, y: 20 }, { op: 'A', cx: 100, cy: 20, r: 2, start: 0, end: Math.PI * 2 }], 1, blue,
    );
  });
  expectPixel(s, 20, 20, 255, 0, 0, 255);
  expect(s.getPixel(3, 3).a).toBe(0);
  expectPixel(s, 60, 32, 0, 0, 255, 255);
  expect(s.getPixel(60, 8).a).toBe(0);
  expectPixel(s, 112, 15, 255, 255, 255, 255);
  expect(s.getPixel(92, 30).a).toBe(0);
  expectPixel(s, 80, 20, 255, 0, 0, 255);
});

test('non-finite coordinates do not spoil the rest of the frame', () => {
  const s = render(20, 20, (g) => {
    g.translate(NaN, 0);
    g.roundedRect(NaN, 0, 10, 10, 0, blue);
    g.roundedRect(0, 0, Infinity, 10, 0, blue);
    g.fillPath([{ op: 'M', x: NaN, y: 0 }, { op: 'L', x: 1, y: 1 }], blue);
    g.scale(0);
    g.scale(1e4);
    g.roundedRect(0, 0, 20, 20, 0, red);
  });
  expectPixel(s, 10, 10, 255, 0, 0, 255);
});

test('a damage frame keeps the rest of the picture', () => {
  const s = surface(100, 20);
  s.beginFrame();
  s.draw.roundedRect(0, 0, 100, 20, 0, red);
  s.endFrame();
  expect(s.beginFrameDamage({ x: 40, y: 0, width: 20, height: 20 })).toBe('partial');
  s.draw.roundedRect(0, 0, 100, 20, 0, rgba(0, 0, 1, 0.5)); // would tint everything
  s.endFrame();
  expectPixel(s, 10, 10, 255, 0, 0, 255);
  expectPixel(s, 50, 10, 0, 0, 255, 128); // cleared first
  expectPixel(s, 90, 10, 255, 0, 0, 255);
});

test('a damage frame of several areas keeps what is between them', () => {
  const s = surface(100, 20);
  s.beginFrame();
  s.draw.roundedRect(0, 0, 100, 20, 0, red);
  s.endFrame();
  expect(s.beginFrameDamage([{ x: 0, y: 0, width: 20, height: 20 }, { x: 80, y: 0, width: 20, height: 20 }])).toBe('partial');
  s.draw.roundedRect(0, 0, 100, 20, 0, rgba(0, 0, 1, 1));
  s.endFrame();
  for (const x of [10, 90]) expectPixel(s, x, 10, 0, 0, 255, 255);
  for (const x of [30, 50, 70]) expectPixel(s, x, 10, 255, 0, 0, 255);
});

test('a shadow redrawn in part, inside or beside its box, looks the same', () => {
  const scene = (g: DrawContext) => {
    g.shadow(30, 30, 60, 40, 10, { offsetX: 0, offsetY: 4, blur: 12, color: rgba(0, 0, 0, 1) });
    g.roundedRect(30, 30, 60, 40, 10, rgba(1, 0, 0, 0.5));
  };
  const whole = render(120, 100, scene);
  const s = render(120, 100, scene);
  for (const [x, y, width, height] of [[45, 32, 20, 30], [31, 45, 50, 10], [32, 32, 10, 10], [85, 60, 30, 30], [0, 0, 9, 9]] as const) {
    s.beginFrameDamage({ x, y, width, height });
    scene(s.draw);
    s.endFrame();
  }
  for (let y = 0; y < 100; y += 3) for (let x = 0; x < 120; x += 3) expect(s.getPixel(x, y)).toEqual(whole.getPixel(x, y));
});

test('the first damage frame is a full one', () => {
  const s = surface(20, 20);
  expect(s.beginFrameDamage({ x: 0, y: 0, width: 1, height: 1 })).toBe('full');
  s.draw.roundedRect(0, 0, 20, 20, 0, red);
  s.endFrame();
  expectPixel(s, 10, 10, 255, 0, 0, 255);
});

test('text ink matches its measurement', () => {
  const style = { size: 20, weight: 600 };
  const { width, height } = measureText('Hamburg', style);
  const s = render(200, 60, (g) => g.text('Hamburg', 20, 10, white, style));
  const ink = inkBounds(s);
  expect(ink.x0).toBeGreaterThanOrEqual(19);
  expect(ink.x1).toBeLessThanOrEqual(20 + width + 1);
  expect(ink.x1 - ink.x0).toBeGreaterThan(width * 0.85);
  expect(ink.y0).toBeGreaterThanOrEqual(10);
  expect(ink.y1).toBeLessThanOrEqual(10 + height + 1);
});

test('text aligns in its box and around its anchor', () => {
  const ink = (style: object, x: number) => inkBounds(render(200, 30, (g) => g.text('wide', x, 4, white, style)));
  expect(ink({ align: 'right', maxWidth: 180 }, 10).x1).toBeGreaterThan(184);
  const boxed = ink({ align: 'center', maxWidth: 200 }, 0);
  expect(Math.abs((boxed.x0 + boxed.x1) / 2 - 100)).toBeLessThan(2);
  const anchored = ink({ align: 'center' }, 100);
  expect(Math.abs((anchored.x0 + anchored.x1) / 2 - 100)).toBeLessThan(2);
  expect(ink({ align: 'right' }, 150).x1).toBeLessThanOrEqual(151);
});

test('ellipsized text stays inside its width', () => {
  const s = render(200, 30, (g) =>
    g.text('a long line that cannot fit', 0, 0, white, { maxWidth: 80, maxLines: 1 }));
  const ink = inkBounds(s);
  expect(ink.x1).toBeLessThanOrEqual(81);
  expect(ink.x1).toBeGreaterThan(50);
  expect(ink.y1).toBeLessThan(22);
});

test('PNG export', async () => {
  const file = join(tmpdir(), `rs-native-${process.pid}.png`);
  render(8, 8, (g) => g.roundedRect(0, 0, 8, 8, 0, red)).savePng(file);
  expect([...new Uint8Array(await Bun.file(file).arrayBuffer()).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  rmSync(file);
});

test('destroyed surfaces are inert', () => {
  const s = render(8, 8, (g) => g.roundedRect(0, 0, 8, 8, 0, red));
  s.destroy();
  s.destroy();
  s.draw.roundedRect(0, 0, 8, 8, 0, blue);
  s.endFrame();
  expect(s.getPixel(4, 4).a).toBe(0);
  expect(() => s.beginFrame()).toThrow();
  expect(() => new OffscreenSurface(0, 10)).toThrow();
});

test('pictures: scaled, fitted, rounded and cached', () => {
  const path = join(tmpdir(), `rs-picture-${process.pid}.png`);
  // Left half red, right half blue.
  const save = (left: Rgba, right: Rgba) =>
    render(40, 20, (g) => {
      g.roundedRect(0, 0, 20, 20, 0, left);
      g.roundedRect(20, 0, 20, 20, 0, right);
    }).savePng(path);
  try {
    save(red, blue);
    expect(imageSize(path)).toEqual({ width: 40, height: 20 });

    const s = render(400, 100, (g) => {
      expect(g.image(path, 0, 0, 100, 100, 0, 'contain')).toBe(true);
      g.image(path, 100, 0, 100, 100, 0, 'cover');
      g.image(path, 200, 0, 100, 100, 0, 'fill');
      g.image(path, 300, 0, 100, 100, 50, 'cover');
    });
    expectPixel(s, 50, 10, 0, 0, 0, 0); // contain leaves bars
    expectPixel(s, 25, 50, 255, 0, 0, 255);
    expectPixel(s, 75, 50, 0, 0, 255, 255);
    expectPixel(s, 101, 1, 255, 0, 0, 255); // up to the edges
    expectPixel(s, 198, 98, 0, 0, 255, 255);
    expectPixel(s, 225, 5, 255, 0, 0, 255);
    expectPixel(s, 303, 3, 0, 0, 0, 0); // the corner is cut
    expectPixel(s, 320, 50, 255, 0, 0, 255);

    // A new picture in the same file.
    save(white, white);
    expectPixel(render(40, 20, (g) => void g.image(path, 0, 0, 40, 20)), 5, 10, 255, 255, 255, 255);

    expect(imageSize('/no/such.png')).toBeNull();
    expect(imageSize('http://example.com/a.png')).toBeNull();
    const none = render(10, 10, (g) => {
      expect(g.image('/no/such.png', 0, 0, 10, 10)).toBe(false);
      expect(g.image('data:image/png;base64,!!!!', 0, 0, 10, 10)).toBe(false);
      expect(g.image(import.meta.path, 0, 0, 10, 10)).toBe(false);
    });
    expectPixel(none, 5, 5, 0, 0, 0, 0);
  } finally {
    rmSync(path, { force: true });
  }
});

const hasSvg = imageSize('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>') !== null;
test.skipIf(!hasSvg)('SVG pictures are sharp at any size', () => {
  const svg = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="10" fill="red"/><rect x="5" width="5" height="10" fill="blue"/></svg>',
  )}`;
  expect(imageSize(svg)).toEqual({ width: 10, height: 10 });
  const s = render(200, 200, (g) => void g.image(svg, 0, 0, 200, 200));
  expectPixel(s, 99, 100, 255, 0, 0, 255);
  expectPixel(s, 100, 100, 0, 0, 255, 255);
});

const jpeg = Bun.which('ffmpeg') && join(tmpdir(), `rs-picture-${process.pid}.jpg`);
test.skipIf(!jpeg)('JPEG pictures', () => {
  try {
    Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:size=32x16', '-frames:v', '1', jpeg!]);
    expect(imageSize(jpeg!)).toEqual({ width: 32, height: 16 });
    const { r, g, b, a } = render(32, 16, (c) => void c.image(jpeg!, 0, 0, 32, 16)).getPixel(10, 10);
    expect(r).toBeGreaterThan(240);
    expect(g + b).toBeLessThan(20);
    expect(a).toBe(255);
  } finally {
    rmSync(jpeg!, { force: true });
  }
});
