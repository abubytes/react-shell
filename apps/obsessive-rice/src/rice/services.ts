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

function prayerParse(out: string, prev: { next: NextPrayer; prayers: PrayerRow[]; byDay: Record<string, { key: string; time: string }[]> }) {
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
  // Time.qml prayersByDay: { "yyyy-MM-dd": [{ key, time }] } for ADHAN_DAYS_BACK/AHEAD
  let byDay = prev.byDay;
  if (p.days) { byDay = {}; for (const d in p.days) byDay[d] = p.days[d].map((x: any) => ({ key: x.name, time: x.time })); }
  return { next, prayers, byDay };
}
const emptyPrayer = { next: { key: '', name_ar: '', remaining_sec: 0 }, prayers: [] as PrayerRow[], byDay: {} as Record<string, { key: string; time: string }[]> };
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
  { available: false, loading: true, lastError: '', totalRemaining: 0, totalUsed: 0, daysRemaining: 0, renewalDate: '', addonExpiryDate: '', quotas: [] as any[], updatedAt: '' },
  () => (Machine.weQuotaEndpoint ? ['curl', '-sS', '--fail', '--connect-timeout', '3', '--max-time', '7', Machine.weQuotaEndpoint] : null),
  // WeQuota.qml: a failed fetch keeps the last numbers and only sets lastError.
  (out, prev) => {
    if (!out.trim()) return { ...prev, loading: false, lastError: 'we-quota exit 1' };
    try {
      const d = JSON.parse(out.trim());
      const rem = Number(d.totalRemaining) || 0;
      const used = Number(d.totalUsed) || 0;
      return { available: rem + used > 0, loading: false, lastError: '', totalRemaining: rem, totalUsed: used, daysRemaining: Number(d.daysRemaining) || 0, renewalDate: String(d.renewalDate || ''), addonExpiryDate: String(d.addonExpiryDate || ''), quotas: Array.isArray(d.quotas) ? d.quotas : [], updatedAt: String(d.timestamp || new Date().toISOString()) };
    } catch {
      return { ...prev, loading: false, lastError: 'we-quota parse failed' };
    }
  },
  5 * 60_000,
);

// ── Weather: services/Weather.qml (open-meteo through curl every 15 min) ───────
const W_SHORT: Record<number, string> = { 0: 'CLR', 1: 'CLR', 2: 'PC', 3: 'OVC', 45: 'FOG', 48: 'FOG', 51: 'DRZ', 53: 'DRZ', 55: 'DRZ', 56: 'ICE', 57: 'ICE', 61: 'RN', 63: 'RN', 65: 'HVY', 66: 'ICE', 67: 'ICE', 71: 'SN', 73: 'SN', 75: 'SN', 77: 'SN', 80: 'SHW', 81: 'SHW', 82: 'HVY', 85: 'SN', 86: 'SN', 95: 'THR', 96: 'THR', 99: 'THR' };
const W_LONG: Record<number, string> = { 0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunder hail', 99: 'Thunder hail' };
export const weatherCondition = (code: number) => W_LONG[code] ?? 'Weather';
export const weatherShort = (code: number) => W_SHORT[code] ?? 'WX';
export function weatherIcon(code: number, day: boolean): string {
  if (code === 0 || code === 1) return day ? 'weather-sunny' : 'weather-moon';
  if (code === 2) return day ? 'weather-partly-cloudy-day' : 'weather-partly-cloudy-night';
  if (code === 3) return 'weather-cloudy';
  if (code === 45 || code === 48) return 'weather-fog';
  if (code >= 51 && code <= 57) return 'weather-drizzle';
  if (code >= 61 && code <= 67) return 'weather-rain';
  if (code >= 71 && code <= 86) return 'weather-snow';
  if (code >= 95) return 'weather-thunderstorm';
  return 'temperature';
}
export interface HourEntry { time: string; offset: number; offset_label: string; tempC: number; code: number; is_day: boolean; short_condition: string; icon_name: string; current: boolean }
const asInt = (v: unknown, fb: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : fb);
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function hourlyWindow(currentTime: string, h: any): HourEntry[] {
  if (!h || !Array.isArray(h.time)) return [];
  const center = new Date(currentTime || Date.now());
  if (!Number.isFinite(center.getTime())) return [];
  center.setMinutes(0, 0, 0);
  const out: HourEntry[] = [];
  h.time.forEach((t: string, i: number) => {
    const d = new Date(t);
    if (!Number.isFinite(d.getTime())) return;
    const offset = Math.round((d.getTime() - center.getTime()) / 3_600_000);
    if (offset < -12 || offset > 12) return;
    const code = asInt(h.weather_code?.[i], 0);
    const day = Number(h.is_day?.[i] ?? (d.getHours() >= 6 && d.getHours() < 18 ? 1 : 0)) === 1;
    out.push({ time: hhmm(d), offset, offset_label: offset === 0 ? 'now' : offset > 0 ? `+${offset}h` : `${offset}h`, tempC: asInt(h.temperature_2m?.[i], 0), code, is_day: day, short_condition: weatherShort(code), icon_name: weatherIcon(code, day), current: offset === 0 });
  });
  return out.sort((a, b) => a.offset - b.offset);
}
const W0 = { available: false, loading: true, lastError: '', updatedAt: '', tempC: 0, feelsLikeC: 0, humidity: 0, windKmh: 0, code: 0, isDay: true, hourly: [] as HourEntry[] };
export const weather = pollCmd(
  W0,
  () => [
    'curl', '-sS', '--fail', '--connect-timeout', '3', '--max-time', '7', '--compressed',
    `https://api.open-meteo.com/v1/forecast?latitude=${Config.weatherLatitude}&longitude=${Config.weatherLongitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,is_day&timezone=Africa%2FCairo&past_days=1&forecast_days=2`,
  ],
  (out, prev, code) => {
    if (code !== 0) return { ...prev, loading: false, lastError: `weather exit ${code}` };
    try {
      const data = JSON.parse(out);
      const c = data.current || {};
      const tempC = asInt(c.temperature_2m, prev.tempC);
      const updatedAt = String(c.time || new Date().toISOString());
      return { available: true, loading: false, lastError: '', updatedAt, tempC, feelsLikeC: asInt(c.apparent_temperature, tempC), humidity: asInt(c.relative_humidity_2m, prev.humidity), windKmh: asInt(c.wind_speed_10m, prev.windKmh), code: asInt(c.weather_code, 0), isDay: Number(c.is_day ?? 1) === 1, hourly: hourlyWindow(updatedAt, data.hourly || {}) };
    } catch {
      return { ...prev, loading: false, lastError: 'weather parse failed' };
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
  return { short: weatherShort(code), icon: `${iconsPath}${weatherIcon(code, isDay)}.svg`, color };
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
// ResourceUsage.qml: used = total - free - (buffers + cached + sreclaimable - shmem).
function readMem() {
  const m: Record<string, number> = {};
  for (const line of readFileSync('/proc/meminfo', 'utf8').split('\n')) {
    const x = /^(\w+):\s+(\d+)/.exec(line);
    if (x) m[x[1]!] = Number(x[2]);
  }
  const g = (k: string) => m[k] ?? 0;
  const totalKb = g('MemTotal');
  const reclaimKb = Math.max(0, g('Buffers') + g('Cached') + g('SReclaimable') - g('Shmem'));
  const usedKb = Math.max(0, totalKb - g('MemFree') - reclaimKb);
  const swapTotalKb = g('SwapTotal');
  const swapFreeKb = g('SwapFree');
  return {
    mem: totalKb > 0 ? usedKb / totalKb : 0, memUsedKb: usedKb, memTotalKb: totalKb, memAvailKb: g('MemAvailable'),
    reclaimKb, reclaimPct: totalKb > 0 ? reclaimKb / totalKb : 0,
    swapTotalKb, swapFreeKb, swapUsedKb: Math.max(0, swapTotalKb - swapFreeKb),
  };
}
export const resources = ticker(() => ({ cpu: readCpu(), ...readMem() }), 3000);
export const disk = pollCmd(
  { ok: false, freeKb: 0, usedKb: 0, totalKb: 0, usedPct: 0, mountedOn: '' },
  () => ['df', '-kP', Config.resourceDiskPath],
  (out) => {
    const f = out.trim().split('\n').find((l) => !l.startsWith('Filesystem'))?.trim().split(/\s+/);
    const total = Number(f?.[1]), used = Number(f?.[2]), free = Number(f?.[3]);
    if (!f || f.length < 6 || !(total > 0) || !Number.isFinite(used) || !Number.isFinite(free)) return { ok: false, freeKb: 0, usedKb: 0, totalKb: 0, usedPct: 0, mountedOn: '' };
    return { ok: true, freeKb: free, usedKb: used, totalKb: total, usedPct: used / total, mountedOn: f.slice(5).join(' ') };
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
export const keyboard = createStore({ label: 'EN', keymapName: '' }, () => {
  const read = async () => {
    try {
      const kbs = JSON.parse(await runCmd(['hyprctl', '-j', 'devices'])).keyboards || [];
      const kb = kbs.find((k: any) => k.main) ?? kbs[0];
      const n = String(kb?.active_keymap || '').toLowerCase();
      keyboard.set({ label: n.includes('arabic') ? 'AR' : n.includes('german') ? 'DE' : 'EN', keymapName: String(kb?.active_keymap || '') });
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
// ── Battery: services/Battery.qml (UPower devices + BlueZ batteries) ─────────
// QML follows UPower over D-Bus; here `upower --monitor` lines trigger a coalesced
// `upower -d` re-read, and connected BlueZ devices come from bluetoothctl.
export interface PowerDevice { path: string; model: string; type: string; isLaptopBattery: boolean; percentage: number; state: string; timeToEmpty: number; timeToFull: number }
export interface BtBattery { name: string; battery: number }
const toSec = (v: string | undefined) => {
  const m = /([\d.]+)\s*(second|minute|hour|day)/.exec(v ?? '');
  if (!m) return 0;
  return Number(m[1]) * ({ second: 1, minute: 60, hour: 3600, day: 86400 } as Record<string, number>)[m[2]!]!;
};
export function parseUpowerDump(out: string): { display: PowerDevice | null; devices: PowerDevice[] } {
  const devices: PowerDevice[] = [];
  let display: PowerDevice | null = null;
  for (const block of out.split(/\n(?=Device: )/)) {
    const path = /^Device: (\S+)/.exec(block)?.[1];
    if (!path) continue;
    const f = (k: string) => new RegExp(`^\\s+${k}:\\s+(.*)$`, 'm').exec(block)?.[1]?.trim();
    const type = /^  (\S+)\s*$/m.exec(block)?.[1] ?? '';
    const d: PowerDevice = {
      path, type, model: f('model') ?? '',
      isLaptopBattery: type === 'battery' && f('power supply') === 'yes',
      percentage: (parseFloat(f('percentage') ?? '0') || 0) / 100,
      state: f('state') ?? '', timeToEmpty: toSec(f('time to empty')), timeToFull: toSec(f('time to full')),
    };
    if (path.endsWith('/DisplayDevice')) { display = d; continue; }
    if (f('present') === 'no' || type === 'line-power') continue;
    devices.push(d);
  }
  return { display, devices };
}
const B0 = { available: false, percent: -1, charging: false, timeToEmpty: 0, timeToFull: 0, devices: [] as PowerDevice[], bt: [] as BtBattery[] };
export const power = createStore(B0, () => {
  let pending: ReturnType<typeof setTimeout> | null = null;
  const read = async () => {
    const { display, devices } = parseUpowerDump(await runCmd(['upower', '-d'], { timeoutMs: 5000 }));
    const bt: BtBattery[] = [];
    const conn = await runCmd(['bluetoothctl', 'devices', 'Connected'], { timeoutMs: 3000 });
    for (const line of conn.split('\n')) {
      const m = /^Device (\S+) (.*)$/.exec(line.trim());
      if (!m) continue;
      const info = await runCmd(['bluetoothctl', 'info', m[1]!], { timeoutMs: 3000 });
      const pct = /Battery Percentage: \S+ \((\d+)\)/.exec(info)?.[1];
      if (pct) bt.push({ name: m[2]!, battery: Number(pct) / 100 });
    }
    const avail = !!display && display.type === 'battery' && display.isLaptopBattery;
    power.set({
      available: avail, percent: avail ? Math.round(display!.percentage * 100) : -1, charging: avail && display!.state === 'charging',
      timeToEmpty: avail ? display!.timeToEmpty : 0, timeToFull: avail ? display!.timeToFull : 0, devices, bt,
    });
  };
  const kick = () => { if (!pending) pending = setTimeout(() => { pending = null; void read(); }, 200); };
  const mon = Bun.spawn(['upower', '--monitor'], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
  (async () => { for await (const _ of mon.stdout as any) kick(); })().catch(() => {});
  const slow = setInterval(kick, 60_000); // bluetooth battery levels have no upower event
  void read();
  return () => { mon.kill(); clearInterval(slow); if (pending) clearTimeout(pending); };
});
export function batterySummary(b: typeof B0) {
  const peripherals = b.devices.filter((d) => !d.isLaptopBattery);
  const has = b.available || b.devices.length > 0 || b.bt.length > 0;
  const primaryPercent = b.available ? b.percent : b.devices.length ? Math.round(b.devices[0]!.percentage * 100) : b.bt.length ? Math.round(b.bt[0]!.battery * 100) : -1;
  return { has, primaryPercent, primaryCharging: b.available ? b.charging : false, extra: Math.max(peripherals.length, b.bt.length) };
}

// ── Focus blocker status file ───────────────────────────────────────────────
export const focusBlock = jsonFile('/run/focus-block/status.json', { text: '', open: false }, 15_000);
