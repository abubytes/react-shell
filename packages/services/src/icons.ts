import { useMemo } from 'react';
import { nativeIO, type SystemIO } from './runtime.ts';
import { createStore, useService } from './store.ts';
import type { IconService, ServiceMode } from './types.ts';

// The freedesktop icon theme specification: https://specifications.freedesktop.org/icon-theme/latest/

interface ThemeDir {
  path: string;
  size: number;
  scale: number;
  min: number;
  max: number;
}

interface Theme {
  inherits: string[];
  dirs: ThemeDir[];
}

/** In order of preference. */
const EXTENSIONS = ['.svg', '.png', '.xpm'];
/** Where an application's icon is never found, and that make up most of a theme. */
const OTHER_CONTEXTS = /^(actions|animations|emblems|emotes|filesystems|international|mimetypes|stock)$/i;
/** Every theme inherits from this in the end. */
const LAST_THEME = 'hicolor';

export function parseIconTheme(index: string): Theme {
  const sections = new Map<string, Map<string, string>>();
  let section: Map<string, string> | undefined;
  for (const rawLine of index.split('\n')) {
    const line = rawLine.trim();
    const heading = /^\[(.+)\]$/.exec(line);
    if (heading) {
      section = new Map();
      sections.set(heading[1]!, section);
      continue;
    }
    const equals = line.indexOf('=');
    if (section && equals > 0 && !line.startsWith('#')) section.set(line.slice(0, equals).trim(), line.slice(equals + 1).trim());
  }
  const list = (key: string) => (sections.get('Icon Theme')?.get(key) ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const dirs: ThemeDir[] = [];
  for (const path of new Set([...list('Directories'), ...list('ScaledDirectories')])) {
    const dir = sections.get(path);
    const size = Number(dir?.get('Size'));
    if (!dir || !size || OTHER_CONTEXTS.test(dir.get('Context') ?? '') || /symbolic/.test(path)) continue;
    const number = (key: string, otherwise: number) => Number(dir.get(key)) || otherwise;
    const type = dir.get('Type') ?? 'Threshold';
    const threshold = number('Threshold', 2);
    const range = { Fixed: [size, size], Scalable: [number('MinSize', size), number('MaxSize', size)] }[type];
    const [min, max] = range ?? [size - threshold, size + threshold];
    dirs.push({ path, size, scale: number('Scale', 1), min: min!, max: max! });
  }
  return { inherits: list('Inherits'), dirs };
}

/** How badly icons from a directory suit a size; 0 is perfect. Shrinking one beats enlarging one. */
function misfit(dir: ThemeDir, size: number): number {
  const [min, max] = [dir.min * dir.scale, dir.max * dir.scale];
  if (size < min) return min - size;
  if (size > max) return (size - max) * 10 + 1000;
  return 0;
}

/** The icon theme chosen in GTK's or KDE's settings, or with $REACT_SHELL_ICON_THEME. */
function configuredTheme(io: SystemIO): string | null {
  const chosen = io.env('REACT_SHELL_ICON_THEME');
  if (chosen) return chosen;
  const config = io.env('XDG_CONFIG_HOME') ?? `${io.env('HOME') ?? ''}/.config`;
  for (const version of ['4.0', '3.0']) {
    const theme = /^gtk-icon-theme-name\s*=\s*"?([^"\n]+)"?/m.exec(io.read(`${config}/gtk-${version}/settings.ini`) ?? '')?.[1];
    if (theme) return theme.trim();
  }
  const kde = /^\[Icons\][^[]*?^Theme\s*=\s*(.+)$/m.exec(io.read(`${config}/kdeglobals`) ?? '')?.[1];
  return kde?.trim() ?? null;
}

export function iconDirs(io: SystemIO): string[] {
  const home = io.env('HOME') ?? '';
  const userData = io.env('XDG_DATA_HOME') ?? `${home}/.local/share`;
  const systemData = (io.env('XDG_DATA_DIRS') ?? '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const data = [userData, ...systemData, '/usr/share', `${userData}/flatpak/exports/share`, '/var/lib/flatpak/exports/share'];
  return [...new Set([`${home}/.icons`, ...data.map((dir) => `${dir.replace(/\/$/, '')}/icons`)])];
}

export interface IconServiceOptions {
  mode?: ServiceMode;
  io?: SystemIO;
  /** Default: the one in GTK's or KDE's settings, else Adwaita. */
  theme?: string;
  /** Where themes are. */
  dirs?: readonly string[];
  /** Where icons without a theme are. */
  pixmaps?: readonly string[];
}

export function createIconService({
  mode = 'native',
  io = nativeIO,
  theme,
  dirs,
  pixmaps = ['/usr/local/share/pixmaps', '/usr/share/pixmaps'],
}: IconServiceOptions = {}): IconService {
  const name = mode === 'mock' ? 'none' : (theme ?? configuredTheme(io) ?? 'Adwaita');
  const store = createStore({ theme: name, isMock: mode === 'mock' });
  const roots = dirs ?? (mode === 'mock' ? [] : iconDirs(io));

  const themes = new Map<string, Theme | null>();
  const listings = new Map<string, ReadonlySet<string>>();
  const found = new Map<string, string | null>();

  function loadTheme(id: string): Theme | null {
    let loaded = themes.get(id);
    if (loaded === undefined) {
      const index = roots.map((root) => io.read(`${root}/${id}/index.theme`)).find((text) => text !== null);
      loaded = index ? parseIconTheme(index) : null;
      themes.set(id, loaded);
    }
    return loaded;
  }

  /** The themes to look in, in order. */
  function chain(): string[] {
    const order: string[] = [];
    const visit = (id: string) => {
      if (order.includes(id) || id === LAST_THEME) return;
      order.push(id);
      for (const parent of loadTheme(id)?.inherits ?? []) visit(parent);
    };
    visit(name);
    return [...order, LAST_THEME];
  }

  function listing(path: string): ReadonlySet<string> {
    let names = listings.get(path);
    if (!names) listings.set(path, (names = new Set(io.list(path) ?? [])));
    return names;
  }

  function inDirectory(path: string, icon: string): string | null {
    const files = listing(path);
    const extension = EXTENSIONS.find((ext) => files.has(icon + ext));
    return extension ? `${path}/${icon}${extension}` : null;
  }

  function search(icon: string, size: number): string | null {
    for (const id of chain()) {
      const theme = loadTheme(id);
      if (!theme) continue;
      // Directories listed twice, as at two scales, keep their order.
      const ranked = theme.dirs.map((dir) => ({ dir, bad: misfit(dir, size) })).sort((a, b) => a.bad - b.bad);
      for (const { dir } of ranked) {
        for (const root of roots) {
          // Themes declare many directories that aren't there.
          if (!listing(`${root}/${id}`).has(dir.path.split('/', 1)[0]!)) continue;
          const file = inDirectory(`${root}/${id}/${dir.path}`, icon);
          if (file) return file;
        }
      }
    }
    for (const path of [...roots, ...pixmaps]) {
      const file = inDirectory(path, icon);
      if (file) return file;
    }
    return null;
  }

  return {
    store,
    dispose: store.dispose,
    lookup(icon, size = 48) {
      if (mode === 'mock' || !icon) return null;
      if (icon.startsWith('/')) return icon;
      const key = `${size} ${icon}`;
      let file = found.get(key);
      if (file === undefined) {
        // The extension doesn't belong, but some have one.
        file = search(icon, size) ?? search(icon.replace(/\.(svg|png|xpm)$/, ''), size);
        found.set(key, file);
      }
      return file;
    },
  };
}

/** The file of an icon from the user's icon theme, for `<Image>`, or null if there is none. `size` in pixels. */
export function useIcon(name: string | undefined, size = 48): string | null {
  const service = useService('icons', (mode) => createIconService({ mode }));
  return useMemo(() => (name ? service.lookup(name, size) : null), [service, name, size]);
}
