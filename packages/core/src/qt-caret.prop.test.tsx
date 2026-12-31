// tear property: Qt's TextInput/TextEdit cursor under REACT_SHELL_TEXT_METRICS=qt. For any text and
// caret index: 1px wide, the whole line tall from the line's top, at the measured advance of
// the text before it (a glyph boundary), so it moves right monotonically with the index.
// qtTextMetrics() is read once per process, so this runs on its own:
//   REACT_SHELL_TEXT_METRICS=qt bun test packages/core/src/qt-caret.prop.test.tsx
import { describe, expect } from 'bun:test';
import { useState } from 'react';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/bun';
import { measureText } from './nodes.ts';
import { Input, Surface } from './primitives.tsx';
import { ShellRuntime } from './runtime.ts';
import { FakeBackend, settle, type PaintCall } from './testing.ts';

const qt = process.env.REACT_SHELL_TEXT_METRICS === 'qt';
const FONT = { family: '', size: 12, weight: 400, lineHeight: 0, letterSpacing: 0 };
const one = { maxLines: 1, ellipsize: false, align: 'left' as const };

function Field({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <Surface width={300} height={30}>
      <Input autoFocus value={value} onChangeText={setValue} style={{ height: 26, fontSize: 12, color: '#ffffff' }} />
    </Surface>
  );
}

/** The caret: the last 1-wide fillRect of the latest frame that drew one. */
function caretOf(frames: { calls: PaintCall[] }[]) {
  for (let f = frames.length - 1; f >= 0; f--) {
    const rects = frames[f]!.calls.filter((c) => c[0] === 'fillRect').map((c) => c[1] as { x: number; y: number; width: number; height: number });
    const caret = rects.filter((r) => r.width <= 1.5).at(-1);
    if (caret) return caret;
  }
  return undefined;
}

function textY(frames: { calls: PaintCall[] }[], text: string) {
  for (let f = frames.length - 1; f >= 0; f--) {
    const t = frames[f]!.calls.find((c) => c[0] === 'drawText' && c[1] === text);
    if (t) return t[3] as number;
  }
  return undefined;
}

describe.skipIf(!qt)('qt caret', () => {
  propTest(
    'the caret is 1px x the line, at the prefix advance, monotone in the index',
    property(
      gen.array(gen.constantFrom(...'ilmMW .-_0aé'), { minLength: 0, maxLength: 8 }).map((cs) => cs.join('')),
      gen.int({ min: 0, max: 8 }),
      async (text, k, cx) => {
        const index = Math.min(k, text.length);
        cx.collect(index === 0 ? 'start' : index === text.length ? 'end' : 'middle');
        const backend = new FakeBackend();
        const runtime = new ShellRuntime(backend);
        try {
          runtime.render(<Field initial={text} />);
          await settle();
          await backend.configure();
          await backend.vblank();
          const surface = backend.live[0]!;
          await backend.key(surface, 'Home');
          const xs: number[] = [];
          for (let i = 0; i <= index; i++) {
            if (i > 0) await backend.key(surface, 'ArrowRight');
            await backend.vblank();
            const caret = caretOf(surface.frames);
            expect(caret, 'caret drawn').toBeDefined();
            xs.push(caret!.x);
            const line = Math.ceil(measureText(text || ' ', FONT, one).height);
            expect(caret!.width, 'width').toBe(1);
            expect(caret!.height, 'line height').toBe(line);
            // the line's top: where the input draws its text (the drawText of the same frame)
            const drawn = textY(surface.frames, text);
            if (drawn !== undefined) expect(caret!.y, 'line top').toBe(drawn);
            const prefix = text.slice(0, i);
            expect(caret!.x - xs[0]!, 'glyph boundary').toBeCloseTo(prefix ? measureText(prefix, FONT, one).width : 0, 5);
          }
          for (let i = 1; i < xs.length; i++) expect(xs[i]!, 'monotone').toBeGreaterThanOrEqual(xs[i - 1]!);
        } finally {
          runtime.destroy();
        }
      },
    ).cover('middle', 10),
  );
});
