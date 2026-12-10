import { describe, expect, test } from 'bun:test';
import { fuzzyMatch, highlightRuns, rankItems } from './fuzzy.ts';
import { followSelection, launcherGlyph, stepSelection } from './launcherModel.ts';

const names = (query: string, ...items: string[]) =>
  rankItems(items.map((name) => ({ name })), query).map((r) => r.item.name);

describe('fuzzyMatch', () => {
  test('finds letters in order and reports where', () => {
    expect(fuzzyMatch('frfx', 'Firefox')?.positions).toEqual([0, 2, 4, 6]);
    expect(fuzzyMatch('xof', 'Firefox')).toBeNull();
    expect(fuzzyMatch('firefoxes', 'Firefox')).toBeNull();
  });

  test('an empty query matches everything neutrally', () => {
    expect(fuzzyMatch('  ', 'Firefox')).toEqual({ score: 0, positions: [] });
    expect(fuzzyMatch('a', '')).toBeNull();
  });

  test('ignores case and accents, keeping indices aligned', () => {
    expect(fuzzyMatch('CAFE', 'Le Café')?.positions).toEqual([3, 4, 5, 6]);
    expect(fuzzyMatch('café', 'Cafe')?.positions).toEqual([0, 1, 2, 3]);
    expect(fuzzyMatch('café', 'Café')?.positions).toEqual([0, 1, 2, 3]);
  });

  test('prefers word starts over earlier stray letters', () => {
    expect(fuzzyMatch('sm', 'System Monitor')?.positions).toEqual([0, 7]);
    expect(fuzzyMatch('vsc', 'Visual Studio Code')?.positions).toEqual([0, 7, 14]);
    expect(fuzzyMatch('go', 'ChromeGo')?.positions).toEqual([6, 7]);
  });

  test('rejects matches scattered through long text', () => {
    expect(fuzzyMatch('abc', `a${'-x'.repeat(20)}b${'x'.repeat(20)}c`)).toBeNull();
  });

  test('copes with regex characters and surrogate pairs', () => {
    expect(fuzzyMatch('c++', 'C++ IDE')?.positions).toEqual([0, 1, 2]);
    expect(fuzzyMatch('🦊', 'x🦊')?.positions).toEqual([1, 2]);
  });
});

describe('rankItems', () => {
  test('orders exact, prefix, word start, then substring', () => {
    expect(names('code', 'Barcode', 'Visual Studio Code', 'Codeium', 'Code')).toEqual([
      'Code',
      'Codeium',
      'Visual Studio Code',
      'Barcode',
    ]);
  });

  test('an unbroken run beats a gappy match', () => {
    expect(names('term', 'The Remote Mixer', 'Terminal')[0]).toBe('Terminal');
  });

  test('a name match beats a match elsewhere', () => {
    const ranked = rankItems(
      [
        { name: 'Firefox', genericName: 'Web Browser' },
        { name: 'Browser' },
      ],
      'browser',
    );
    expect(ranked.map((r) => r.item.name)).toEqual(['Browser', 'Firefox']);
    expect(ranked[1]!.positions).toEqual([]);
  });

  test('searches keywords and the command, but not its path', () => {
    const items = [{ name: 'Files', exec: '/usr/bin/nautilus --new-window', keywords: ['folder'] }];
    expect(rankItems(items, 'naut')).toHaveLength(1);
    expect(rankItems(items, 'fold')).toHaveLength(1);
    expect(rankItems(items, 'usr')).toHaveLength(0);
  });

  test('every word must match, in any order', () => {
    expect(names('monitor sys', 'System Monitor', 'System Settings')).toEqual(['System Monitor']);
    expect(rankItems([{ name: 'System Monitor' }], 'mon sys')[0]!.positions).toEqual([0, 1, 2, 7, 8, 9]);
  });

  test('an empty query keeps the original order, and ties are stable', () => {
    expect(names('  ', 'b', 'a')).toEqual(['b', 'a']);
    expect(names('ab', 'abx', 'aby')).toEqual(['abx', 'aby']);
  });
});

test('highlightRuns partitions the text', () => {
  expect(highlightRuns('Firefox', [0, 1, 4])).toEqual([
    { text: 'Fi', matched: true },
    { text: 're', matched: false },
    { text: 'f', matched: true },
    { text: 'ox', matched: false },
  ]);
  expect(highlightRuns('', [])).toEqual([]);
});

describe('launcher model', () => {
  test('selection wraps, and survives an empty list', () => {
    expect(stepSelection(0, -1, 5)).toBe(4);
    expect(stepSelection(4, 1, 5)).toBe(0);
    expect(stepSelection(3, 1, 0)).toBe(0);
  });

  test('the window follows the selection and stays in range', () => {
    expect(followSelection(0, 6, 7, 20)).toBe(0);
    expect(followSelection(0, 7, 7, 20)).toBe(1);
    expect(followSelection(5, 2, 7, 20)).toBe(2);
    expect(followSelection(0, 19, 7, 20)).toBe(13);
    expect(followSelection(9, 0, 7, 3)).toBe(0);
  });

  test('apps get a glyph where one fits, else a monogram', () => {
    const app = { id: 'x.desktop', name: 'Xyz', icon: '', categories: [] as string[], terminal: false };
    expect(launcherGlyph({ ...app, categories: ['Network', 'WebBrowser'] }).icon).toBe('browser');
    expect(launcherGlyph(app)).toMatchObject({ icon: undefined, monogram: 'X' });
    expect(launcherGlyph({ ...app, name: '' }).monogram).toBe('?');
  });
});
