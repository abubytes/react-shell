import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createIconService, parseIconTheme } from './icons.ts';
import { nativeIO } from './runtime.ts';

let dir: string;
const file = (path: string, text = 'x') => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
  return join(dir, path);
};
const theme = (dirs: Record<string, string>, inherits = '') =>
  `[Icon Theme]\nName=T\nInherits=${inherits}\nDirectories=${Object.keys(dirs).join(',')}\n` +
  Object.entries(dirs).map(([path, lines]) => `[${path}]\n${lines}\n`).join('');

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rs-icons-'));
  file('icons/Nice/index.theme', theme({ '24/apps': 'Size=24\nType=Fixed', '48/apps': 'Size=48', 'any/apps': 'Size=64\nMinSize=60\nMaxSize=512\nType=Scalable', '48/actions': 'Size=48\nContext=Actions' }, 'Parent'));
  file('icons/Parent/index.theme', theme({ '32/apps': 'Size=32' }, 'Nice,hicolor'));
  file('icons/hicolor/index.theme', theme({ '48x48/apps': 'Size=48', '128x128/apps': 'Size=128' }));
});
afterAll(() => rmSync(dir, { recursive: true }));

const icons = (options = {}) =>
  createIconService({ io: nativeIO, theme: 'Nice', dirs: [join(dir, 'user'), join(dir, 'icons')], pixmaps: [join(dir, 'pixmaps')], ...options });

describe('icon themes', () => {
  test('parses directories and their sizes', () => {
    const parsed = parseIconTheme(theme({ 'a/apps': 'Size=32\nThreshold=4', 'b/apps': 'Size=16\nScale=2\nType=Fixed', 'c/actions': 'Size=9\nContext=Actions', 'd/symbolic': 'Size=9' }, 'X, Y'));
    expect(parsed.inherits).toEqual(['X', 'Y']);
    expect(parsed.dirs).toEqual([
      { path: 'a/apps', size: 32, scale: 1, min: 28, max: 36 },
      { path: 'b/apps', size: 16, scale: 2, min: 16, max: 16 },
    ]);
  });

  test('finds the best size, preferring to shrink', () => {
    const small = file('icons/Nice/24/apps/one.png');
    const large = file('icons/Nice/48/apps/one.png');
    const vector = file('icons/Nice/any/apps/one.svg');
    const service = icons();
    expect(service.lookup('one', 24)).toBe(small);
    expect(service.lookup('one', 36)).toBe(large);
    expect(service.lookup('one', 48)).toBe(large);
    expect(service.lookup('one', 100)).toBe(vector);
    expect(service.lookup('one', 1000)).toBe(vector);
  });

  test('falls back: inherited themes, hicolor, pixmaps, nothing', () => {
    const inherited = file('icons/Parent/32/apps/two.png');
    file('icons/hicolor/48x48/apps/two.png');
    const last = file('icons/hicolor/128x128/apps/three.png');
    const loose = file('pixmaps/four.xpm');
    const service = icons();
    expect(service.lookup('two')).toBe(inherited);
    expect(service.lookup('three')).toBe(last);
    expect(service.lookup('four')).toBe(loose);
    expect(service.lookup('four.xpm')).toBe(loose);
    expect(service.lookup('five')).toBeNull();
    expect(service.lookup('')).toBeNull();
    expect(service.lookup('/some/where.png')).toBe('/some/where.png');
    // An unknown theme still has hicolor.
    expect(icons({ theme: 'None' }).lookup('three')).toBe(last);
  });

  test("a user's icons come first", () => {
    file('icons/hicolor/48x48/apps/six.png');
    const own = file('user/hicolor/48x48/apps/six.svg');
    expect(icons().lookup('six')).toBe(own);
  });

  test('reads the theme from GTK or KDE settings', () => {
    const of = (files: Record<string, string>, env: Record<string, string> = {}) =>
      createIconService({ io: { ...nativeIO, env: (name) => ({ HOME: '/h', ...env })[name], read: (path) => files[path] ?? null }, dirs: [] }).store.get().theme;
    expect(of({})).toBe('Adwaita');
    expect(of({ '/h/.config/gtk-3.0/settings.ini': '[Settings]\ngtk-icon-theme-name = Papirus\n' })).toBe('Papirus');
    expect(of({ '/h/.config/kdeglobals': '[General]\nTheme=no\n[Icons]\nTheme=breeze-dark\n' })).toBe('breeze-dark');
    expect(of({}, { REACT_SHELL_ICON_THEME: 'Mine' })).toBe('Mine');
  });

  test('the mock has none', () => {
    expect(createIconService({ mode: 'mock' }).lookup('one')).toBeNull();
  });
});
