// Ports of the quickshell/services singletons the bars read. Same sources, same intervals:
// files under state/, the rice's CLIs, /proc, hyprctl. Each store is lazy.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { Config, Machine, iconsPath, statePath } from './env.ts';
import { jsonFile, pollCmd, ticker, runCmd } from './stores.ts';
import { C, arabicDigits } from '../theme.ts';
import { hypr } from './hypr.ts';

// ── Time (Time.qml) ─────────────────────────────────────────────────────────
export interface NextPrayer {
  key: string;
  name_ar: string;
  remaining_sec: number;
}
export interface PrayerRow {
  key: string;
  name_ar: string;
  time: string;
  remaining_sec: number;
  is_passed: boolean;
  is_next: boolean;
}
export const clock = ticker(() => ({ now: new Date() }), 1000);
export const clockMinute = ticker(() => ({ now: new Date() }), 60_000);

export const hijri = pollCmd(
  { text: '' },
  () => (Machine.hijriCli ? [Machine.bun, Machine.hijriCli] : null),
  (out, prev) => {
    try {
      return { text: arabicDigits(JSON.parse(out.trim()).formatted) };
    } catch {
      return prev;
    }
  },
  60_000,
);

function prayerParse(out: string, prev: { next: NextPrayer; prayers: PrayerRow[] }) {
  const p = JSON.parse(out.trim());
  const next = p.next
    ? { key: p.next.prayer || '', name_ar: p.next.prayerAr || '', remaining_sec: Math.max(0, Math.floor((p.next.remainingMs || 0) / 1000)) }
    : prev.next;
  const prayers = Array.isArray(p.prayers)
    ? p.prayers.map((x: any) => ({
        key: x.name,
        name_ar: x.nameAr,
        time: x.time,
        remaining_sec: Math.floor((x.remainingMs || 0) / 1000),
        is_passed: !!x.isPassed,
        is_next: !!x.isNext,
      }))
    : prev.prayers;
  return { next, prayers };
}
const emptyPrayer = { next: { key: '', name_ar: '', remaining_sec: 0 }, prayers: [] as PrayerRow[] };
export const prayer = pollCmd(
  emptyPrayer,
  () => (Machine.prayerCli ? [Machine.bun, Machine.prayerCli] : null),
  prayerParse,
  30_000,
  { env: { LANG: 'C', LC_ALL: 'C', ADHAN_DAYS_BACK: '31', ADHAN_DAYS_AHEAD: '9' } },
);
export const prayerDA = pollCmd(
  emptyPrayer,
  () => (Machine.prayerCli ? [Machine.bun, Machine.prayerCli] : null),
  prayerParse,
  30_000,
  { env: { LANG: 'C', LC_ALL: 'C', TZ: 'Asia/Damascus', ADHAN_LAT: '34.0954', ADHAN_LNG: '36.7679', ADHAN_METHOD: 'MuslimWorldLeague' } },
);

// ── Workstations / policy / bar prefs ───────────────────────────────────────
export interface Workstation {
  id: string;
  label?: string;
  decade: number;
  monitor_role?: string;
  color?: string;
  theme?: { color?: string | null; icon?: string | null };
  workspaces?: unknown;
}
export const workstationsFile = jsonFile(join(statePath, 'workstations.json'), {
  monitors: {} as Record<string, string>,
  workstations: [] as Workstation[],
});
export const slotsFile = jsonFile(join(statePath, 'workstation-slots.json'), {
  assignments: [] as { slot: number; workstation_id: string }[],
  activity_seconds: {} as Record<string, number>,
});
export const policyFile = jsonFile(join(statePath, 'runtime/policy.json'), {
  policy_source: 'none',
  active_timeblock_id: '',
  active_timeblock_label: '',
  policy: null as any,
});
export const extensionModeFile = jsonFile(join(statePath, 'runtime/extension-mode.json'), {
  enabled: false,
  target_id: '',
});
export const topbarPrefs = jsonFile(join(statePath, 'runtime/topbar.json'), {
  window_list_mode: 'icons',
  window_list_mode_main: 'titles',
  show_workstation_name: false,
});

export const baseWorkspace = (id: number) => (id >= 10000 ? id - 10000 : id);
export const decadeOf = (id: number) => Math.floor((baseWorkspace(id) - 1) / 10) * 10 + 1;
export function workstationForWorkspace(list: readonly Workstation[], id: number): Workstation | null {
  const d = decadeOf(id);
  return list.find((w) => Number(w.decade) === d) ?? null;
}
export function monitorNameForRole(monitors: Record<string, string>, role: string): string {
  return monitors[role] || (role === 'laptop' ? Machine.monLaptop : role === 'main' ? Machine.monMain : role === 'info' ? Machine.monInfo : '');
}
export function workspaceAllowed(policy: any, id: number): boolean {
  if (!policy || typeof policy !== 'object' || policy.mode === 'free') return true;
  const ws = policy.workspaces;
  if (!ws || typeof ws !== 'object') return true;
  const listed = (ws.ids || []).some((x: unknown) => Number(x) === baseWorkspace(id));
  return ws.mode === 'exclude' ? !listed : listed;
}

// ── AI usage (AiUsage.qml reads the cache file the aww/ai-usage daemon writes) ─
export const aiUsageFile = jsonFile(join(statePath, 'ai-usage.json'), { updated_at: '', providers: {} as Record<string, any> });
export function deepseekPeak(now = new Date()): boolean {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const m = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (m >= 60 && m < 240) || (m >= 360 && m < 600);
}

// ── WE quota (curl to the Tailscale peer, every 5 min) ──────────────────────
export const weQuota = pollCmd(
  { available: false, loading: true, totalRemaining: 0, totalUsed: 0, daysRemaining: 0, raw: null as any },
  () => (Machine.weQuotaEndpoint ? ['curl', '-sS', '--fail', '--connect-timeout', '3', '--max-time', '7', Machine.weQuotaEndpoint] : null),
  (out, prev) => {
    try {
      const d = JSON.parse(out.trim());
      const rem = Number(d.totalRemaining) || 0;
      const used = Number(d.totalUsed) || 0;
      return { available: rem + used > 0, loading: false, totalRemaining: rem, totalUsed: used, daysRemaining: Number(d.daysRemaining) || 0, raw: d };
    } catch {
      return { ...prev, available: false, loading: false };
    }
  },
  5 * 60_000,
);

// ── Weather (open-meteo, every 15 min; the network may be off) ──────────────
const W_SHORT: Record<number, string> = { 0: 'CLR', 1: 'CLR', 2: 'PC', 3: 'OVC', 45: 'FOG', 48: 'FOG', 51: 'DRZ', 53: 'DRZ', 55: 'DRZ', 56: 'ICE', 57: 'ICE', 61: 'RN', 63: 'RN', 65: 'HVY', 66: 'ICE', 67: 'ICE', 71: 'SN', 73: 'SN', 75: 'SN', 77: 'SN', 80: 'SHW', 81: 'SHW', 82: 'HVY', 85: 'SN', 86: 'SN', 95: 'THR', 96: 'THR', 99: 'THR' };
function weatherIcon(code: number, day: boolean): string {
  if (code <= 1) return day ? 'weather-sunny' : 'weather-moon';
  if (code === 2) return day ? 'weather-partly-cloudy-day' : 'weather-partly-cloudy-night';
  if (code === 3) return 'weather-cloudy';
  if (code === 45 || code === 48) return 'weather-fog';
  if (code >= 51 && code <= 57) return 'weather-drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'weather-rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'weather-snow';
  if (code >= 95) return 'weather-thunderstorm';
  return 'weather-cloudy';
}
export const weather = pollCmd(
  { available: false, loading: true, tempC: 0, code: 0, isDay: true },
  () => [
    'curl', '-sS', '--fail', '--connect-timeout', '5', '--max-time', '12',
    `https://api.open-meteo.com/v1/forecast?latitude=${Config.weatherLatitude}&longitude=${Config.weatherLongitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m&timezone=Africa%2FCairo`,
  ],
  (out, prev) => {
    try {
      const c = JSON.parse(out).current;
      return { available: true, loading: false, tempC: Math.round(c.temperature_2m), code: Number(c.weather_code), isDay: c.is_day === 1 };
    } catch {
      return { ...prev, available: prev.available, loading: false };
    }
  },
  15 * 60_000,
);
export function weatherView(w: { available: boolean; code: number; isDay: boolean }) {
  const { code, isDay } = w;
  let color: string = C.subtext;
  if (!w.available) color = C.muted;
  else if (code <= 1) color = isDay ? C.yellow : C.mauve;
  else if (code >= 95) color = C.orange;
  else if (code >= 51 && code <= 86) color = C.blue;
  return { short: W_SHORT[code] ?? 'WX', icon: `${iconsPath}${weatherIcon(code, isDay)}.svg`, color };
}

// ── Resources (/proc every 3 s, df every 30 s) ──────────────────────────────
let lastCpu: number[] | null = null;
function readCpu(): number {
  const l = readFileSync('/proc/stat', 'utf8').split('\n')[0]!.trim().split(/\s+/).slice(1).map(Number);
  const idle = l[3]! + (l[4] ?? 0);
  const total = l.reduce((a, b) => a + b, 0);
  const prev = lastCpu;
  lastCpu = [idle, total];
  if (!prev) return 0;
  const dt = total - prev[1]!;
  return dt > 0 ? 1 - (idle - prev[0]!) / dt : 0;
}
function readMem() {
  const m: Record<string, number> = {};
  for (const line of readFileSync('/proc/meminfo', 'utf8').split('\n')) {
    const x = /^(\w+):\s+(\d+)/.exec(line);
    if (x) m[x[1]!] = Number(x[2]);
  }
  const total = m.MemTotal ?? 1;
  return { mem: (total - (m.MemAvailable ?? 0)) / total };
}
export const resources = ticker(() => ({ cpu: readCpu(), ...readMem() }), 3000);
export const disk = pollCmd(
  { ok: false, freeKb: 0, usedPct: 0 },
  () => ['df', '-kP', Config.resourceDiskPath],
  (out, prev) => {
    const f = out.trim().split('\n')[1]?.split(/\s+/);
    if (!f) return prev;
    const total = Number(f[1]);
    const used = Number(f[2]);
    return { ok: true, freeKb: Number(f[3]), usedPct: total ? used / total : 0 };
  },
  30_000,
);

// ── Idle seconds (/tmp/idle_timestamp written by the idle daemon) ───────────
export const idle = ticker(() => {
  let last = NaN;
  try {
    last = parseFloat(readFileSync('/tmp/idle_timestamp', 'utf8'));
  } catch {}
  const s = Number.isFinite(last) && last > 0 ? Math.max(0, Math.floor(Date.now() / 1000 - last)) : 0;
  return { seconds: s };
}, 1000);

// ── Mic: default source mute (wpctl) + recording flags in /tmp ──────────────
const flag = (p: string) => {
  try {
    return readFileSync(p, 'utf8').trim();
  } catch {
    return '';
  }
};
export const micFlags = ticker(() => {
  const r = flag('/tmp/cardgen-recording');
  const d = flag('/tmp/dictate-recording');
  return { recording: r === '1', dictating: d === '1', cancelled: r.startsWith('cancel') || d.startsWith('cancel') };
}, 1000);
export const micMute = pollCmd(
  { muted: false },
  () => ['wpctl', 'get-volume', '@DEFAULT_AUDIO_SOURCE@'],
  (out) => ({ muted: /MUTED/.test(out) }),
  2000,
);

// ── Keyboard layout (hyprctl devices + activelayout events) ─────────────────
export const keyboard = createStore({ label: 'EN' }, () => {
  const read = async () => {
    try {
      const kbs = JSON.parse(await runCmd(['hyprctl', '-j', 'devices'])).keyboards || [];
      const kb = kbs.find((k: any) => k.main) ?? kbs[0];
      const n = String(kb?.active_keymap || '').toLowerCase();
      keyboard.set({ label: n.includes('arabic') ? 'AR' : n.includes('german') ? 'DE' : 'EN' });
    } catch {}
  };
  void read();
  // activelayout arrives as an 'other' event; the hypr store refreshes on it, so re-read then.
  let last = hypr.get();
  const unsub = hypr.subscribe(() => {
    const s = hypr.get();
    if (s !== last) last = s;
  });
  const t = setInterval(read, 5000);
  return () => {
    unsub();
    clearInterval(t);
  };
}, 2000);

// ── Battery (UPower in QML; here the kernel's power_supply files) ───────────
export const battery = ticker(() => {
  try {
    const dir = '/sys/class/power_supply';
    const names: string[] = require('node:fs').readdirSync(dir);
    const bat = names.find((n) => n.startsWith('BAT'));
    if (!bat) return { present: false, percent: -1, charging: false };
    const cap = Number(readFileSync(`${dir}/${bat}/capacity`, 'utf8'));
    const st = readFileSync(`${dir}/${bat}/status`, 'utf8').trim();
    return { present: true, percent: cap, charging: st === 'Charging' };
  } catch {
    return { present: false, percent: -1, charging: false };
  }
}, 30_000);

// Peripheral batteries (headsets, mice) the QML gets from UPower: `upower -e` lists them;
// everything but the laptop battery, line power and the display device counts.
export const peripheralBatteries = pollCmd(
  { count: 0 },
  () => ['upower', '-e'],
  (out) => ({ count: out.split('\n').filter((l) => l.includes('/devices/') && !/battery_BAT|line_power|DisplayDevice/.test(l)).length }),
  60_000,
);

// ── Focus blocker status file ───────────────────────────────────────────────
export const focusBlock = jsonFile('/run/focus-block/status.json', { text: '', open: false }, 15_000);
