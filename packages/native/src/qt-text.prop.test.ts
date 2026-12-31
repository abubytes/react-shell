// tear property: under REACT_SHELL_TEXT_METRICS=qt a line height adds its extra space after
// the line, as Qt does (checked with qml6, markdown and plain): the ink sits exactly where the
// same text without a line height sits. Pango alone splits it above and below.
// The native side reads the env once per process, so this runs on its own:
//   REACT_SHELL_TEXT_METRICS=qt REACT_SHELL_TEXT_HINT=none bun test packages/native/src/qt-text.prop.test.ts
import { afterEach, describe, expect } from 'bun:test';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/bun';
import { OffscreenSurface } from './index.ts';

const qt = process.env.REACT_SHELL_TEXT_METRICS === 'qt';
const white = { r: 1, g: 1, b: 1, a: 1 };
let open: OffscreenSurface[] = [];
afterEach(() => {
  for (const s of open) s.destroy();
  open = [];
});

/** Alpha-weighted ink centroid row and the first inked row. */
function ink(draw: (s: OffscreenSurface) => void) {
  const s = new OffscreenSurface(260, 80);
  open.push(s);
  s.beginFrame();
  draw(s);
  s.endFrame();
  let sum = 0, wy = 0, top = Infinity;
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const a = s.getPixel(x, y).a;
      if (a > 0) top = Math.min(top, y);
      sum += a, wy += a * y;
    }
  return { cy: sum ? wy / sum : NaN, top, sum };
}

describe.skipIf(!qt)('qt text metrics', () => {
  propTest(
    'a line height leaves the first line where it was (extra space after the line)',
    property(
      gen.int({ min: 9, max: 22 }), // font px
      gen.int({ min: 100, max: 200 }), // line height, % of the font size
      gen.int({ min: 0, max: 7 }), // y in eighths of a pixel
      gen.array(gen.constantFrom(...'abgjpqyHMT0123 .'), { minLength: 1, maxLength: 12 }).map((cs) => cs.join('')),
      gen.constantFrom('Inter', 'JetBrains Mono', 'Noto Sans'),
      gen.bool(), // markup
      (size, pct, y8, str, family, markup, cx) => {
        cx.assume(str.trim().length > 0);
        cx.collect(markup ? 'markup' : 'plain');
        const y = 10 + y8 / 8;
        const text = markup ? `\u0001${str.replace(/&/g, '&amp;').replace(/</g, '&lt;')}` : str;
        const style = { size, family };
        const lineHeight = (size * pct) / 100 > 4 ? (size * pct) / 100 : 0;
        const plain = ink((s) => s.draw.text(text, 4, y, white, style));
        const spaced = ink((s) => s.draw.text(text, 4, y, white, { ...style, lineHeight }));
        expect(spaced.sum).toBeGreaterThan(0);
        // same raster, so the same centroid (Pango's half-leading would move it by (L - h) / 2)
        expect(Math.abs(spaced.cy - plain.cy)).toBeLessThan(0.02);
        expect(spaced.top).toBe(plain.top);
      },
    ).cover('markup', 20).cover('plain', 20),
  );
});
