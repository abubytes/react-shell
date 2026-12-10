import { expect, test } from 'bun:test';
import { clearCaches, measureText } from './index.ts';

const lorem = 'the quick brown fox jumps over the lazy dog';

test('size grows with text, font size and weight', () => {
  const base = measureText(lorem, { size: 14 });
  expect(base.width).toBeGreaterThan(200);
  expect(Number.isInteger(base.width) && Number.isInteger(base.height)).toBe(true);
  expect(measureText(`${lorem}!`, { size: 14 }).width).toBeGreaterThan(base.width);
  expect(measureText(lorem, { size: 28 }).width / base.width).toBeCloseTo(2, 1);
  expect(measureText(lorem, { size: 14, weight: 700 }).width).toBeGreaterThan(base.width);
});

test('an empty string keeps the line height', () => {
  expect(measureText('', { size: 14 })).toEqual({ width: 0, height: measureText('x', { size: 14 }).height });
});

test('wrapping', () => {
  const line = measureText(lorem, { size: 14 });
  const wrapped = measureText(lorem, { size: 14, maxWidth: 100 });
  expect(wrapped.width).toBeLessThanOrEqual(100);
  expect(wrapped.height).toBeGreaterThanOrEqual(line.height * 3 - 3);
  expect(measureText(lorem, { size: 14, maxWidth: 100, maxLines: 2 }).height).toBeLessThanOrEqual(line.height * 2);
  expect(measureText(lorem, { size: 14, maxWidth: line.width })).toEqual(line); // its own width fits
});

test('line height in multiples and pixels', () => {
  expect(measureText('x', { size: 20, lineHeight: 2 }).height).toBe(40);
  expect(measureText('x', { size: 20, lineHeight: 33 }).height).toBe(33);
});

test('letter spacing', () => {
  const plain = measureText('abcd', { size: 14 }).width;
  expect(measureText('abcd', { size: 14, letterSpacing: 5 }).width - plain).toBeGreaterThanOrEqual(15);
});

test('non-ASCII, embedded NULs and bad sizes', () => {
  expect(measureText('日本語 🎉 é', { size: 14 }).width).toBeGreaterThan(40);
  expect(measureText('a\0b', { size: 14 })).toEqual(measureText('ab', { size: 14 }));
  expect(measureText('x', { size: NaN })).toEqual({ width: 0, height: 0 });
  expect(measureText('x', { size: -1 })).toEqual({ width: 0, height: 0 });
});

test('results survive cache eviction and clearing', () => {
  const before = measureText(lorem, { size: 14 });
  for (let i = 0; i < 5000; i++) measureText(`item ${i}`, { size: 14 });
  expect(measureText(lorem, { size: 14 })).toEqual(before);
  clearCaches();
  expect(measureText(lorem, { size: 14 })).toEqual(before);
});

test('letter-spaced text fits the width it was measured at', () => {
  for (const letterSpacing of [0.3, 0.5, 1, 2.5]) {
    for (const text of ['Workspace', 'several words']) {
      const style = { size: 10, weight: 600, letterSpacing };
      const { width, height } = measureText(text, style);
      expect(measureText(text, { ...style, maxWidth: width })).toEqual({ width, height });
      expect(measureText(text, { ...style, maxWidth: width, maxLines: 1 }).width).toBe(width);
    }
  }
});
