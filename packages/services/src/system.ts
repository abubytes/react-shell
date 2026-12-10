import { useMemo } from 'react';
import { clamp, coalesce, every, nativeIO, onWallClock, superviseLines, type SystemIO } from './runtime.ts';
import { createStore, useService, useStore } from './store.ts';
import type {
  AppEntry,
  AppsService,
  AppsState,
  BatteryState,
  BatteryStatus,
  ClockState,
  NetworkState,
  Service,
  ServiceMode,
  SystemStatsState,
} from './types.ts';

interface SystemServiceOptions {
  mode?: ServiceMode;
  io?: SystemIO;
}

// ── Clock ───────────────────────────────────────────────────────────────────

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const two = (value: number) => String(value).padStart(2, '0');

/** The date as of some day. `Intl` is slow, and a day is long. */
let today = { day: '', date: '', weekday: '' };

export function formatClock(now: Date): ClockState {
  const day = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (today.day !== day) today = { day, date: DATE.format(now), weekday: WEEKDAY.format(now) };
  const timeShort = `${two(now.getHours())}:${two(now.getMinutes())}`;
  return {
    now,
    time: `${timeShort}:${two(now.getSeconds())}`,
    timeShort,
    date: today.date,
    weekday: today.weekday,
    seconds: now.getSeconds(),
  };
}

/** Milliseconds until the next multiple of `intervalMs` on the wall clock. */
export function msUntilNextTick(nowMs: number, intervalMs: number): number {
  return intervalMs - (nowMs % intervalMs);
}

export function createClockService({ intervalMs = 1000 }: { intervalMs?: number } = {}): Service<ClockState> {
  const store = createStore(formatClock(new Date()), () => {
    const tick = () => store.set(formatClock(new Date()));
    tick();
    return onWallClock(tick, intervalMs);
  });
  return { store, dispose: store.dispose };
}

/** The time, ticking exactly on wall-clock multiples of `intervalMs`. */
export function useClock(intervalMs = 1000): ClockState {
  return useStore(useService('clock', () => createClockService({ intervalMs }), String(intervalMs)).store);
}

// ── Battery ─────────────────────────────────────────────────────────────────

const MOCK_BATTERY: BatteryState = { percentage: 87, status: 'Charging', isPresent: true, isMock: true };
const NO_BATTERY: BatteryState = { percentage: 0, status: 'Unknown', isPresent: false, isMock: false };
const BATTERY_STATUSES: readonly string[] = ['Charging', 'Discharging', 'Full', 'Not charging'];

export function readBattery(io: SystemIO, root = '/sys/class/power_supply'): BatteryState | null {
  const batteries = (io.list(root) ?? [])
    .filter((name) => name.startsWith('BAT'))
    .map((name) => ({
      capacity: Number.parseInt(io.read(`${root}/${name}/capacity`) ?? '', 10),
      status: io.read(`${root}/${name}/status`) ?? '',
    }))
    .filter(({ capacity }) => Number.isFinite(capacity));
  if (!batteries.length) return null;
  // With two batteries, the one doing something describes the machine.
  const busy = batteries.find(({ status }) => status === 'Charging' || status === 'Discharging') ?? batteries[0]!;
  const total = batteries.reduce((sum, { capacity }) => sum + capacity, 0);
  return {
    percentage: Math.round(clamp(total / batteries.length, 0, 100)),
    status: BATTERY_STATUSES.includes(busy.status) ? (busy.status as BatteryStatus) : 'Unknown',
    isPresent: true,
    isMock: false,
  };
}

export function createBatteryService(
  { mode = 'native', io = nativeIO, root }: SystemServiceOptions & { root?: string } = {},
): Service<BatteryState> {
  const read = () => (mode === 'native' ? readBattery(io, root) ?? NO_BATTERY : MOCK_BATTERY);
  const store = createStore(read(), () => {
    const update = () => store.set(read());
    update();
    if (mode !== 'native' || !store.get().isPresent) return () => {};
    // udev reports plug/unplug at once; many drivers never announce capacity.
    const stopPolling = every(update, 30_000);
    const stopWatching = io.which('udevadm')
      ? superviseLines(io, ['udevadm', 'monitor', '--udev', '--subsystem-match=power_supply'], () => {}, update)
      : () => {};
    return () => {
      stopPolling();
      stopWatching();
    };
  });
  return { store, dispose: store.dispose };
}

/** Null on machines without a battery. */
export function useBattery(): BatteryState | null {
  const battery = useStore(useService('battery', (mode) => createBatteryService({ mode })).store);
  return battery.isPresent ? battery : null;
}

// ── Network ─────────────────────────────────────────────────────────────────

const MOCK_NETWORK: NetworkState = {
  connected: true,
  type: 'wifi',
  interfaceName: 'wlan0',
  ssid: 'Demo Wi-Fi',
  strength: 82,
  isMock: true,
};
const DISCONNECTED: NetworkState = {
  connected: false,
  type: 'disconnected',
  interfaceName: '',
  ssid: '',
  strength: 0,
  isMock: false,
};
const VIRTUAL_INTERFACE = /^(lo|docker|veth|br-|virbr|vnet|tap|tun|wg|tailscale|zt|dummy|ifb|cni|flannel|cali)/;

/** Read link state from sysfs. Null when sysfs is unavailable. */
export function readNetworkLink(io: SystemIO, root = '/sys/class/net'): NetworkState | null {
  const names = io.list(root);
  if (!names) return null;
  const links = names
    .filter((name) => !VIRTUAL_INTERFACE.test(name))
    .filter((name) => {
      const operstate = io.read(`${root}/${name}/operstate`);
      // Some virtual NICs never report operstate but do report carrier.
      return operstate === 'up' || (operstate === 'unknown' && io.read(`${root}/${name}/carrier`) === '1');
    })
    .map((name) => ({ name, isWifi: io.list(`${root}/${name}`)?.some((file) => file === 'wireless' || file === 'phy80211') ?? false }));
  const link = links.find(({ isWifi }) => !isWifi) ?? links[0];
  if (!link) return DISCONNECTED;
  return {
    connected: true,
    type: link.isWifi ? 'wifi' : 'ethernet',
    interfaceName: link.name,
    ssid: '',
    strength: link.isWifi ? 0 : 100,
    isMock: false,
  };
}

/** Parse `nmcli -t -f ACTIVE,SIGNAL,SSID device wifi list`. */
export function parseNmcliWifi(output: string): { ssid: string; strength: number } | null {
  const match = /^yes:(\d+):(.*)$/m.exec(output);
  return match ? { ssid: match[2]!.replace(/\\(.)/g, '$1'), strength: clamp(Number(match[1]), 0, 100) } : null;
}

/** Link quality from `/proc/net/wireless`, scaled from the usual 0..70. */
export function parseProcWireless(content: string, interfaceName: string): number | null {
  for (const line of content.split('\n')) {
    const [name, , quality] = line.trim().split(/\s+/);
    if (name === `${interfaceName}:`) return Math.round(clamp((Number.parseFloat(quality ?? '') / 70) * 100, 0, 100));
  }
  return null;
}

async function readNetwork(io: SystemIO, root?: string): Promise<NetworkState | null> {
  const link = readNetworkLink(io, root);
  if (link?.type !== 'wifi') return link;
  const output = io.which('nmcli')
    ? await io.exec([
        'nmcli', '-t', '-f', 'ACTIVE,SIGNAL,SSID', 'device', 'wifi', 'list', '--rescan', 'no', 'ifname', link.interfaceName,
      ])
    : null;
  const wifi = output === null ? null : parseNmcliWifi(output);
  const strength = wifi?.strength ?? parseProcWireless(io.read('/proc/net/wireless') ?? '', link.interfaceName);
  return { ...link, ssid: wifi?.ssid ?? '', strength: strength ?? 0 };
}

export function createNetworkService(
  { mode = 'native', io = nativeIO, root }: SystemServiceOptions & { root?: string } = {},
): Service<NetworkState> {
  if (mode === 'mock') {
    const store = createStore(MOCK_NETWORK);
    return { store, dispose: store.dispose };
  }
  const refresh = coalesce(async () => store.set((await readNetwork(io, root)) ?? MOCK_NETWORK), 100);
  const store = createStore(readNetworkLink(io, root) ?? MOCK_NETWORK, () => {
    const stopWatching = io.which('ip')
      ? superviseLines(io, ['ip', 'monitor', 'link', 'address'], refresh.trigger, refresh.trigger)
      : every(refresh.trigger, 10_000);
    // Signal strength has no event source.
    const stopPolling = every(() => {
      if (store.get().type === 'wifi') refresh.trigger();
    }, 15_000);
    refresh.trigger();
    return () => {
      stopWatching();
      stopPolling();
      refresh.cancel();
    };
  });
  return { store, dispose: store.dispose };
}

export function useNetwork(): NetworkState {
  return useStore(useService('network', (mode) => createNetworkService({ mode })).store);
}

// ── CPU and memory ──────────────────────────────────────────────────────────

export interface CpuTimes {
  busy: number;
  total: number;
}

/** Aggregate `cpu` line of `/proc/stat`. */
export function parseCpuTimes(procStat: string): CpuTimes | null {
  const match = /^cpu\s+(.+)$/m.exec(procStat);
  if (!match) return null;
  // user nice system idle iowait irq softirq steal; guest time is already in user.
  const times = match[1]!.trim().split(/\s+/).slice(0, 8).map(Number);
  const total = times.reduce((sum, time) => sum + time, 0);
  return { busy: total - (times[3] ?? 0) - (times[4] ?? 0), total };
}

export function cpuPercent(previous: CpuTimes, current: CpuTimes): number {
  const total = current.total - previous.total;
  return total > 0 ? Math.round(clamp(((current.busy - previous.busy) / total) * 100, 0, 100)) : 0;
}

export function parseMemInfo(procMeminfo: string): Pick<SystemStatsState, 'ramPercent' | 'ramUsedBytes' | 'ramTotalBytes'> | null {
  const bytes = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(procMeminfo)?.[1] ?? NaN) * 1024;
  const ramTotalBytes = bytes('MemTotal');
  const ramUsedBytes = ramTotalBytes - bytes('MemAvailable');
  if (!Number.isFinite(ramUsedBytes) || ramTotalBytes <= 0) return null;
  return { ramPercent: Math.round((ramUsedBytes / ramTotalBytes) * 100), ramUsedBytes, ramTotalBytes };
}

const GIB = 1024 ** 3;

function mockStats(timeMs: number): SystemStatsState {
  const wave = (periodSec: number) => Math.sin((timeMs / 1000 / periodSec) * 2 * Math.PI);
  const ramPercent = Math.round(46 + 4 * wave(47));
  return {
    cpuPercent: Math.round(24 + 14 * wave(19) + 6 * wave(7)),
    ramPercent,
    ramUsedBytes: (16 * GIB * ramPercent) / 100,
    ramTotalBytes: 16 * GIB,
    isMock: true,
  };
}

export function createSystemStatsService(
  { mode = 'native', io = nativeIO, intervalMs = 2000 }: SystemServiceOptions & { intervalMs?: number } = {},
): Service<SystemStatsState> {
  let previous: CpuTimes | null = null;

  const read = (): SystemStatsState => {
    const times = mode === 'native' ? parseCpuTimes(io.read('/proc/stat') ?? '') : null;
    const memory = mode === 'native' ? parseMemInfo(io.read('/proc/meminfo') ?? '') : null;
    if (!times || !memory) return mockStats(Date.now());
    // The first sample has nothing to diff against: use the average since boot.
    const cpu = cpuPercent(previous ?? { busy: 0, total: 0 }, times);
    previous = times;
    return { cpuPercent: cpu, ...memory, isMock: false };
  };

  const store = createStore(read(), () => onWallClock(() => store.set(read()), intervalMs));
  return { store, dispose: store.dispose };
}

export function useSystemStats(intervalMs = 2000): SystemStatsState {
  return useStore(
    useService('systemStats', (mode) => createSystemStatsService({ mode, intervalMs }), String(intervalMs)).store,
  );
}

/** One of the stats. Unlike with `useSystemStats`, only a change of this number renders. */
export function useSystemStat(
  stat: 'cpuPercent' | 'ramPercent' | 'ramUsedBytes' | 'ramTotalBytes',
  intervalMs = 2000,
): number {
  const { store } = useService('systemStats', (mode) => createSystemStatsService({ mode, intervalMs }), String(intervalMs));
  return useStore(store, (state) => state[stat]);
}

// ── Applications ────────────────────────────────────────────────────────────

const curated = (
  id: string,
  name: string,
  genericName: string,
  exec: string,
  icon: string,
  categories: string[],
  keywords: string[],
): AppEntry => ({ id: `${id}.desktop`, name, genericName, comment: '', exec, icon, categories, keywords, terminal: false });

/** Shown on the web and on machines with no desktop entries. */
export const FALLBACK_APPS: readonly AppEntry[] = [
  curated('terminal', 'Terminal', 'Terminal Emulator', 'kitty', 'utilities-terminal', ['System'], ['shell', 'console', 'command']),
  curated('browser', 'Browser', 'Web Browser', 'firefox', 'web-browser', ['Network'], ['internet', 'www', 'web']),
  curated('files', 'Files', 'File Manager', 'nautilus', 'system-file-manager', ['Utility'], ['folder', 'explorer']),
  curated('code', 'Code', 'Text Editor', 'code', 'text-editor', ['Development'], ['ide', 'programming', 'editor']),
  curated('music', 'Music', 'Music Player', 'rhythmbox', 'multimedia-audio-player', ['Audio'], ['songs', 'player']),
  curated('settings', 'Settings', 'System Settings', 'gnome-control-center', 'preferences-system', ['Settings'], ['preferences', 'control']),
  curated('system-monitor', 'System Monitor', 'Task Manager', 'gnome-system-monitor', 'utilities-system-monitor', ['System'], ['cpu', 'memory', 'process']),
  curated('calculator', 'Calculator', 'Calculator', 'gnome-calculator', 'accessories-calculator', ['Utility'], ['math', 'sum']),
];

const splitList = (value = '') => value.split(';').map((item) => item.trim()).filter(Boolean);

/** Remove field codes such as `%U`; `%%` is a literal percent sign. */
export function cleanExec(exec: string): string {
  return exec
    .replace(/%(.)/g, (_, code: string) => (code === '%' ? '%' : ''))
    .replace(/(^|\s)(""|'')(?=\s|$)/g, '$1')
    .trim();
}

/**
 * Parse a `.desktop` file. Returns null for entries that should not be listed
 * (hidden, not an application, or meant for a different desktop).
 */
export function parseDesktopEntry(id: string, content: string, desktops: readonly string[] = []): AppEntry | null {
  const values = new Map<string, string>();
  let inMainGroup = false;
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('[')) {
      inMainGroup = line === '[Desktop Entry]';
      continue;
    }
    const equals = line.indexOf('=');
    if (!inMainGroup || equals <= 0 || line.startsWith('#')) continue;
    const value = line
      .slice(equals + 1)
      .trim()
      .replace(/\\([sntr\\])/g, (_, code: string) => ({ s: ' ', n: '\n', t: '\t', r: '\r', '\\': '\\' })[code]!);
    values.set(line.slice(0, equals).trim(), value);
  }

  const name = values.get('Name');
  const exec = cleanExec(values.get('Exec') ?? '');
  if (!name || !exec || values.get('Type') !== 'Application') return null;
  if (values.get('NoDisplay') === 'true' || values.get('Hidden') === 'true') return null;
  const onlyShowIn = splitList(values.get('OnlyShowIn'));
  if (onlyShowIn.length && !onlyShowIn.some((desktop) => desktops.includes(desktop))) return null;
  if (splitList(values.get('NotShowIn')).some((desktop) => desktops.includes(desktop))) return null;

  return {
    id,
    name,
    genericName: values.get('GenericName') ?? '',
    comment: values.get('Comment') ?? '',
    exec,
    icon: values.get('Icon') ?? '',
    categories: splitList(values.get('Categories')),
    keywords: splitList(values.get('Keywords')),
    terminal: values.get('Terminal') === 'true',
  };
}

function applicationDirs(io: SystemIO): string[] {
  const home = io.env('HOME') ?? '';
  const userData = io.env('XDG_DATA_HOME') ?? `${home}/.local/share`;
  const systemData = (io.env('XDG_DATA_DIRS') ?? '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const data = [userData, ...systemData, '/usr/share', `${userData}/flatpak/exports/share`, '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop'];
  return [...new Set(data.map((dir) => `${dir.replace(/\/$/, '')}/applications`))];
}

/** Scan directories in priority order; an earlier file shadows later ones of the same id. */
export function scanApps(io: SystemIO, dirs: readonly string[]): AppEntry[] {
  const desktops = (io.env('XDG_CURRENT_DESKTOP') ?? 'Hyprland').split(':');
  const found = new Map<string, AppEntry | null>();
  for (const dir of dirs) {
    for (const file of io.list(dir) ?? []) {
      if (!file.endsWith('.desktop') || found.has(file)) continue;
      const content = io.read(`${dir}/${file}`);
      if (content !== null) found.set(file, parseDesktopEntry(file, content, desktops));
    }
  }
  return [...found.values()]
    .filter((app) => app !== null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** 0 means no match. Both arguments must already be folded. */
function scoreText(text: string, query: string): number {
  if (!text) return 0;
  if (text === query) return 1000;
  const index = text.indexOf(query);
  if (index === 0) return 900 - Math.min(99, text.length - query.length);
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.some((word) => word.startsWith(query))) return 750 - Math.min(99, index);
  if (words.length > 1 && words.map((word) => word[0]).join('').startsWith(query)) return 650;
  if (index > 0) return 500 - Math.min(99, index);
  return 0;
}

/** Letters in order with gaps, e.g. `frfx` in `firefox`. Tighter runs score higher. */
function scoreSubsequence(text: string, query: string): number {
  if (query.length < 2) return 0;
  let best = 0;
  for (let start = text.indexOf(query[0]!); start >= 0; start = text.indexOf(query[0]!, start + 1)) {
    let position = start;
    for (let i = 1; i < query.length && position >= 0; i++) position = text.indexOf(query[i]!, position + 1);
    if (position < 0) break;
    const span = position - start + 1;
    if (span <= query.length * 3) best = Math.max(best, Math.round((query.length / span) * 200));
  }
  return best;
}

/** Fuzzy-search apps, best match first. Every word of the query must match. */
export function filterApps(apps: readonly AppEntry[], query: string): AppEntry[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [...apps];
  return apps
    .map((app) => {
      const name = fold(app.name);
      const details = [app.genericName, ...app.keywords, app.exec.split(/[\s/]+/).find(Boolean) ?? ''].map(fold);
      const extras = [app.comment, ...app.categories].map(fold);
      let score = 0;
      for (const term of terms) {
        const termScore = Math.max(
          scoreText(name, term),
          scoreSubsequence(name, term),
          ...details.map((text) => scoreText(text, term) * 0.5),
          ...extras.map((text) => scoreText(text, term) * 0.25),
        );
        if (termScore === 0) return { app, score: 0 };
        score += termScore;
      }
      return { app, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ app }) => app);
}

const FALLBACK_STATE: AppsState = { apps: FALLBACK_APPS, isMock: true };

export function createAppsService(
  { mode = 'native', io = nativeIO, dirs }: SystemServiceOptions & { dirs?: readonly string[] } = {},
): AppsService {
  const searchDirs = mode === 'native' ? (dirs ?? applicationDirs(io)) : [];
  const scan = (): AppsState => {
    const apps = scanApps(io, searchDirs);
    return apps.length ? { apps, isMock: false } : FALLBACK_STATE;
  };

  const store = createStore(scan(), () => {
    // Package managers touch many files at once; rescan when they settle.
    const rescan = coalesce(async () => store.set(scan()), 500);
    const stops = searchDirs.map((dir) => io.watch(dir, rescan.trigger));
    return () => {
      for (const stop of stops) stop();
      rescan.cancel();
    };
  });

  return {
    store,
    launch(app) {
      if (mode === 'mock') return;
      const command = app.terminal ? `${io.env('TERMINAL') ?? 'xterm'} -e ${app.exec}` : app.exec;
      io.detach(['sh', '-c', command]);
    },
    dispose: store.dispose,
  };
}

export function useApps() {
  const service = useService('apps', (mode) => createAppsService({ mode }));
  const { apps, isMock } = useStore(service.store);
  return useMemo(() => ({ apps, isMock, launch: service.launch }), [service, apps, isMock]);
}
