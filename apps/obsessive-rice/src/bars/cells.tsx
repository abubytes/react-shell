// Right-cluster cells of TopBar.qml (widgets/*Indicator.qml, PrayerTime.qml).
import { Image, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, arabicDigits, prayerColor, prayerKeyOf } from '../theme.ts';
import { T as BaseT } from '../ui/common.tsx';

// Bar text is one line laid out at Qt's Text implicitWidth (see TProps.exact).
const T = (p: Parameters<typeof BaseT>[0]) => <BaseT exact {...p} />;
import { TintIcon } from '../ui/TintIcon.tsx';
import { iconsPath } from '../rice/env.ts';
import {
  aiUsageFile, power, batterySummary, deepseekPeak, disk, focusBlock, hijri, idle, keyboard, micFlags, micMute,
  resources, weQuota, weather, weatherView, clockMinute,
} from '../rice/services.ts';

const mono = (size: number = F.small) => ({ family: F.mono, size, weight: 'medium' as const });

export function KeyboardCell() {
  const { label } = useStore(keyboard);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 8, justifyContent: 'center' }}>
      <T color={C.text} {...mono(F.base)}>{label}</T>
    </View>
  );
}

const fmtGB = (v: number) => `${String(Math.floor(v)).padStart(3, ' ')}.${String(Math.round((v - Math.floor(v)) * 100)).padStart(2, '0')}`;
export function WeQuotaCell() {
  const q = useStore(weQuota);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <T color={q.available ? C.text : C.muted} {...mono()}>
        {q.available ? `${fmtGB(q.totalRemaining)} GB` : q.loading ? '...' : '--'}
      </T>
      {q.available ? <View style={{ width: 1, height: F.small, backgroundColor: C.overlay }} /> : null}
      {q.available ? <T color={q.daysRemaining <= 3 ? C.red : C.subtext} {...mono()}>{`${String(q.daysRemaining).padStart(2, ' ')}d`}</T> : null}
    </View>
  );
}

export function WeatherCell() {
  const w = useStore(weather);
  const v = weatherView(w);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <TintIcon src={v.icon} color={v.color} size={S.icon} opacity={w.available ? 1 : 0.65} />
      <T color={w.available ? C.text : C.muted} {...mono()}>{w.available ? `${w.tempC}°` : w.loading ? '...' : '--°'}</T>
      {w.available ? <T color={C.muted} {...mono()}>{v.short}</T> : null}
    </View>
  );
}

export function HijriCell() {
  const { text } = useStore(hijri);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 8, justifyContent: 'center' }}>
      <T color={C.subtext} family={F.arabic} size={F.base + 1}>{text}</T>
    </View>
  );
}

export function BatteryCell() {
  const b = batterySummary(useStore(power));
  if (!b.has) return null;
  // BatteryIndicator.qml's glyph strings are empty in the source, so only the 5px gap shows.
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 0 }} />
      <T color={C.subtext} family={F.mono} size={F.small}>{`${b.primaryPercent}%`}</T>
      {b.extra > 0 ? <T color={C.teal} family={F.mono} size={F.small}>{`+${b.extra}`}</T> : null}
    </View>
  );
}

export function FingerBiteCell() {
  // FingerBite.active lives in the QML shell's memory (its own timer); the port shows idle.
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 4, justifyContent: 'center' }}>
      <TintIcon src={`${iconsPath}alert.svg`} color={C.green} size={14} />
    </View>
  );
}

export function PrayerMarker({ k }: { k: string }) {
  return <View style={{ width: 3, height: S.barHeight, backgroundColor: prayerKeyOf(k) ? prayerColor(k) : C.accent }} />;
}

const hhmm = (sec: number) => {
  const t = Math.max(0, Math.floor(sec / 60));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
export function PrayerCell({ next, place = '' }: { next: { key: string; name_ar: string; remaining_sec: number }; place?: string }) {
  const key = prayerKeyOf(next.key);
  // Row { layoutDirection: RightToLeft } [place, icon, name, remaining] -> drawn reversed.
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', gap: S.gap + 5 }}>
      <T color={C.subtext} family={F.mono} size={F.base} exact>{arabicDigits(hhmm(next.remaining_sec))}</T>
      <T color={key ? prayerColor(key) : C.text} family={F.arabic} size={F.base + 1} exact>{next.name_ar}</T>
      {key ? <Image src={`${iconsPath}prayer/${key}.svg`} width={18} height={18} /> : null}
      {place ? <T color={C.subtext} family={F.arabic} size={F.base - 1} exact>{place}</T> : null}
    </View>
  );
}

// ── right bar ───────────────────────────────────────────────────────────────
function pct(w: any) {
  const n = Number(w?.used_percent);
  return Number.isFinite(n) ? `${Math.round(Math.max(0, Math.min(100, n)))}%` : '--';
}
function valueColor(w: any, p: any) {
  if (!p || !p.ok) return C.red;
  const n = Number(w?.used_percent);
  if (!w || !Number.isFinite(n)) return C.muted;
  return n >= 90 ? C.red : n >= 75 ? C.orange : C.text;
}
function resetLabel(w: any, unit: 'hours' | 'days') {
  if (!w?.resets_at) return '--';
  const ms = new Date(w.resets_at).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '--';
  if (ms <= 0) return 'now';
  const h = ms / 3_600_000;
  if (unit === 'days') return h / 24 < 1 ? '<1d' : `${Math.ceil(h / 24)}d`;
  return h < 1 ? '<1h' : `${Math.ceil(h)}h`;
}
const remDays = (w: any) => {
  const ms = Date.parse(w?.resets_at) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms / 86_400_000) : NaN;
};
function laneOverPace(w: any, cycle: number) {
  const used = Number(w?.used_percent);
  const rem = remDays(w);
  if (!w || !Number.isFinite(used) || !Number.isFinite(rem)) return false;
  const elapsed = Math.max(0, cycle - Math.min(cycle, rem));
  return used > Math.max(100 / cycle, (elapsed / cycle) * 100);
}
const ProvIcon = ({ icon, p }: { icon: string; p: any }) => (
  <TintIcon src={`${iconsPath}${icon}`} color={p && p.ok ? C.text : C.red} size={Math.round(F.small * 1.15)} />
);
function WinMetric({ w, p, unit }: { w: any; p: any; unit: 'hours' | 'days' }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <T color={C.muted} family={F.mono} size={F.small}>{resetLabel(w, unit)}</T>
      <View style={{ width: 24, alignItems: 'flex-end' }}>
        <T color={valueColor(w, p)} {...mono()}>{pct(w)}</T>
      </View>
    </View>
  );
}
function ProviderGroup({ icon, p }: { icon: string; p: any }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <ProvIcon icon={icon} p={p} />
      {!p || !p.ok || p.five_hour ? <WinMetric w={p?.five_hour} p={p} unit="hours" /> : null}
      <WinMetric w={p?.weekly} p={p} unit="days" />
    </View>
  );
}
const money = (n: unknown) => (Number.isFinite(Number(n)) ? `$${Number(n).toFixed(2)}` : '--');
export function AiUsageCell() {
  const { data } = useStore(aiUsageFile);
  useStore(clockMinute); // reset labels and the DeepSeek peak follow the clock
  const pr = data.providers || {};
  const or = pr.openrouter, cl = pr.claude, ag = pr.antigravity, el = pr.elevenlabs, cu = pr.cursor, gk = pr.grok;
  const balColor = (p: any) => {
    if (!p || !p.ok) return C.red;
    const n = Number(p.credits?.balance);
    return !Number.isFinite(n) ? C.muted : n <= 1 ? C.red : n <= 5 ? C.orange : C.text;
  };
  let scoped: any = null;
  if (cl?.ok && cl.breakdown) {
    for (const k in cl.breakdown) {
      const w = cl.breakdown[k];
      if (w && Number.isFinite(Number(w.used_percent)) && (!scoped || Number(w.used_percent) > Number(scoped.used_percent))) scoped = w;
    }
    if (scoped && !(Number(scoped.used_percent) > (cl.weekly ? Number(cl.weekly.used_percent) : -1))) scoped = null;
  }
  const lane = (n: string) => (cu?.ok ? cu.breakdown?.[n] ?? (n === 'total' ? cu.weekly : null) : null);
  const cursorParts: string[] = [];
  if (laneOverPace(lane('total'), 30)) cursorParts.push(pct(lane('total')));
  if (laneOverPace(lane('cursor_models'), 30)) cursorParts.push('C' + pct(lane('cursor_models')));
  if (laneOverPace(lane('other_models'), 30)) cursorParts.push('O' + pct(lane('other_models')));
  if (laneOverPace(lane('grokbot'), 7)) cursorParts.push('B' + pct(lane('grokbot')));
  const grokOver = gk?.ok && gk.weekly && laneOverPace(gk.weekly, 7);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <ProvIcon icon="ai-openrouter.svg" p={or} />
        <T color={balColor(or)} {...mono()}>{money(or?.credits?.balance)}</T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <ProviderGroup icon="ai-claude.svg" p={cl} />
        {scoped ? <T color={valueColor(scoped, cl)} {...mono()}>{(scoped.title || '?').charAt(0) + pct(scoped)}</T> : null}
      </View>
      <ProviderGroup icon="ai-antigravity.svg" p={ag} />
      {el?.ok ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <ProvIcon icon="ai-elevenlabs.svg" p={el} />
          <T color={C.text} {...mono()}>{money(el.credits?.total_usage)}</T>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <ProvIcon icon="ai-cursor.svg" p={cu} />
        {cursorParts.length ? <T color={C.orange} {...mono()}>{cursorParts.join(' ')}</T> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <ProvIcon icon="ai-grok.svg" p={gk} />
        {grokOver ? <T color={C.orange} {...mono()}>{pct(gk.weekly)}</T> : null}
      </View>
      <ProviderGroup icon="ai-opencode.svg" p={pr.opencodego} />
      <TintIcon src={`${iconsPath}ai-deepseek.svg`} color={deepseekPeak() ? C.orange : C.green} size={Math.round(F.small * 1.15)} />
    </View>
  );
}

function Metric({ label, value, color, w = 24 }: { label: string; value: string; color: string; w?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <T color={C.muted} family={F.mono} size={F.small}>{label}</T>
      <View style={{ width: w, alignItems: 'flex-end' }}>
        <T color={color} {...mono()}>{value}</T>
      </View>
    </View>
  );
}
const fmtKb = (n: number) =>
  !Number.isFinite(n) || n <= 0 ? '0B'
    : n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + 'T'
    : n >= 1024 ** 2 ? (n / 1024 ** 2).toFixed(n >= 10 * 1024 ** 2 ? 0 : 1) + 'G'
    : n >= 1024 ? (n / 1024).toFixed(n >= 10 * 1024 ? 0 : 1) + 'M'
    : Math.round(n) + 'K';
export function ResourceCell() {
  const r = useStore(resources);
  const d = useStore(disk);
  const p = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  const uc = (v: number) => (p(v) >= 90 ? C.red : p(v) >= 75 ? C.orange : C.text);
  const dc = p(d.usedPct) >= 92 ? C.red : p(d.usedPct) >= 82 ? C.orange : C.text;
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Metric label="CPU" value={`${p(r.cpu)}%`} color={uc(r.cpu)} />
      <Metric label="MEM" value={`${p(r.mem)}%`} color={uc(r.mem)} />
      <Metric label="DSK" value={d.ok ? fmtKb(d.freeKb) : '--'} color={d.ok ? dc : C.muted} w={30} />
    </View>
  );
}

export function FocusBlockCell() {
  const { data } = useStore(focusBlock);
  if (!data.text) return null;
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 8, justifyContent: 'center' }}>
      <T color={data.open ? C.green : C.subtext} {...mono()}>{data.text}</T>
    </View>
  );
}

export function MicCell() {
  const { muted } = useStore(micMute);
  const f = useStore(micFlags);
  const color = f.cancelled ? C.red : f.dictating ? C.orange : f.recording ? C.green : muted ? C.muted : C.subtext;
  const op = muted && !f.recording && !f.dictating && !f.cancelled ? 0.65 : 1;
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 7, justifyContent: 'center' }}>
      <TintIcon src={`${iconsPath}${muted ? 'mic-off' : 'mic'}.svg`} color={color} size={S.icon} opacity={op} />
    </View>
  );
}

export function IdleCell() {
  const { seconds } = useStore(idle);
  const s = Math.min(seconds, 99);
  return (
    <View style={{ height: S.barHeight, paddingHorizontal: 4, justifyContent: 'center' }}>
      <T color={seconds >= 10 ? C.subtext : C.muted} {...mono()}>{s < 10 ? `0${s}s` : `${s}s`}</T>
    </View>
  );
}
