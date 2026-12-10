import { expect, test } from 'bun:test';
import { decodeEvent, EVENT_SIZE, keyName, symbols, type NativeEvent } from './index.ts';

function event(type: number, f: { a?: number; b?: number; x?: number; y?: number; text?: string; code?: number } = {}) {
  // Placed at an offset, so a decoder that ignores byteOffset fails.
  const bytes = new Uint8Array(EVENT_SIZE + 8).subarray(8);
  const v = new DataView(bytes.buffer, 8);
  v.setInt32(0, type, true);
  v.setInt32(4, 7, true);
  v.setInt32(8, f.a ?? 0, true);
  v.setInt32(12, f.b ?? 0, true);
  v.setFloat64(16, f.x ?? 0, true);
  v.setFloat64(24, f.y ?? 0, true);
  v.setUint32(32, 0xfffffff0, true);
  bytes.set(new TextEncoder().encode(f.text ?? ''), 36);
  v.setInt32(68, f.code ?? 0, true);
  return decodeEvent(bytes);
}
const time = 0xfffffff0;

test('the struct size matches the library', () => {
  expect(symbols.rs_event_size()).toBe(EVENT_SIZE);
});

test.each([
  [event(1, { a: 1920, b: 40 }), { type: 'configure', surfaceId: 7, width: 1920, height: 40 }],
  [event(2), { type: 'frame', surfaceId: 7, time }],
  [event(3), { type: 'closed', surfaceId: 7 }],
  [event(4, { x: 1.5, y: -2 }), { type: 'pointer-enter', surfaceId: 7, x: 1.5, y: -2 }],
  [event(5), { type: 'pointer-leave', surfaceId: 7 }],
  [event(6, { x: 3, y: 4 }), { type: 'pointer-motion', surfaceId: 7, x: 3, y: 4, time }],
  [
    event(7, { a: 0x111, b: 1, x: 3, y: 4 }),
    { type: 'pointer-button', surfaceId: 7, x: 3, y: 4, button: 2, code: 0x111, pressed: true, time },
  ],
  [event(8, { x: 0, y: 15 }), { type: 'pointer-axis', surfaceId: 7, deltaX: 0, deltaY: 15, time }],
  [event(10), { type: 'keyboard-enter', surfaceId: 7 }],
  [event(11), { type: 'keyboard-leave', surfaceId: 7 }],
  [event(12), { type: 'outputs-changed', surfaceId: 0 }],
] as [NativeEvent | null, NativeEvent][])('decodes %o', (actual, expected) => {
  expect(actual).toEqual(expected);
});

test('decodes keys', () => {
  expect(event(9, { a: 0xe9, b: 1, x: 1 | 8, y: 1, text: 'é', code: 18 })).toEqual({
    type: 'key', surfaceId: 7, pressed: true, repeat: true, keysym: 0xe9, keycode: 18, key: 'é', text: 'é',
    modifiers: { shift: true, ctrl: false, alt: false, super: true, capsLock: false }, time,
  });
  const release = event(9, { a: 0xff0d, x: 2 | 4 | 16, code: 28 });
  expect(release).toMatchObject({
    pressed: false, repeat: false, key: 'Enter', text: '',
    modifiers: { shift: false, ctrl: true, alt: true, super: false, capsLock: true },
  });
  // All 32 bytes in use: there is no terminator.
  expect(event(9, { text: 'x'.repeat(32), code: 1 })).toMatchObject({ text: 'x'.repeat(32), keycode: 1 });
});

test('unknown types are skipped', () => {
  expect(event(0)).toBeNull();
  expect(event(99)).toBeNull();
});

test('key names', () => {
  expect([0x61, 0x41, 0x20, 0xff1b, 0xff51, 0xffbe, 0xffc9, 0xffb5, 0xfe20, 0x010020ac, 0].map(keyName)).toEqual(
    ['a', 'A', ' ', 'Escape', 'ArrowLeft', 'F1', 'F12', '5', 'Tab', '€', 'Unidentified'],
  );
});
