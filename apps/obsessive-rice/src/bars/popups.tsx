// The top bar's hover popups, one per QML file in modules/topBar/widgets/*Popup.qml.
import { useEffect, useState, type ReactNode } from 'react';
import { Image, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { join } from 'node:path';
import { C, F, S, arabicDigits, prayerColor, prayerKeyOf } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { iconsPath, statePath } from '../rice/env.ts';
import { jsonFile } from '../rice/stores.ts';
import {
  aiUsageFile, deepseekPeak, disk, power, resources, weQuota, weather, weatherCondition, weatherIcon, weatherView,
  type HourEntry, type PrayerRow,
} from '../rice/services.ts';
import { Config } from '../rice/env.ts';

const Rule = ({ color = C.border, my = 0 }: { color?: string; my?: number }) => <View style={{ height: 1, backgroundColor: color, marginVertical: my }} />;
const Col = ({ gap, children }: { gap: number; children: ReactNode }) => <View style={{ gap }}>{children}</View>;
const Row = ({ gap = 8, children, style }: { gap?: number; children: ReactNode; style?: any }) => <View style={{ flexDirection: 'row', alignItems: 'center', gap, ...style }}>{children}</View>;
const Fill = ({ children, gap = 0 }: { children?: ReactNode; gap?: number }) => <View style={{ flex: 1, minWidth: 0, gap }}>{children}</View>;
const Title = ({ children, family = F.sans, size = F.title }: { children: ReactNode; family?: string; size?: number }) => <T color={C.text} family={family} size={size} weight="bold">{children}</T>;
const pad2 = (n: number) => String(n).padStart(2, '0');

// ── PrayerPopup.qml ─────────────────────────────────────────────────────────
function remainingAr(sec: number) {
  if (sec < 0) return '—';
  const total = Math.floor(sec / 60), h = Math.floor(total / 60), m = total % 60;
  return h > 0 ? arabicDigits(`${h} س `) + arabicDigits(`${m} د`) : arabicDigits(`${m} د`);
}
export function PrayerPopup({ prayers, title = 'مواقيت الصلاة' }: { prayers: PrayerRow[]; title?: string }) {
  return (
    <Col gap={6}>
      <View style={{ alignItems: 'flex-end' }}><T color={C.text} family={F.arabic} size={F.title} weight="bold">{title}</T></View>
      <Rule my={2} />
      {prayers.map((p) => {
        const k = prayerKeyOf(p.key);
        const nameColor = p.is_next ? prayerColor(p.key) : p.is_passed ? C.muted : C.subtext;
        const s = p.is_next ? 1.1 : 0.9;
        return (
          <View key={p.key} style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center', opacity: p.is_passed ? 0.35 : 1 }}>
              {k ? <Image src={`${iconsPath}prayer/${k}.svg`} width={Math.round(20 * s)} height={Math.round(20 * s)} /> : null}
            </View>
            <View style={{ width: 70, alignItems: 'flex-end' }}>
              <T color={nameColor} family={F.arabic} size={F.base + 1} weight={p.is_next ? 'bold' : undefined}>{p.name_ar}</T>
            </View>
            <View style={{ width: 56, alignItems: 'flex-end' }}>
              <T color={p.is_next ? C.text : p.is_passed ? C.muted : C.subtext} family={F.mono} size={F.base + 1} weight={p.is_next ? 'bold' : undefined}>{arabicDigits(p.time)}</T>
            </View>
            <View style={{ flexGrow: 1 }}>
              <T color={p.is_next ? C.accent : C.muted} family={F.arabic} size={F.small}>{p.is_passed ? '' : remainingAr(p.remaining_sec)}</T>
            </View>
          </View>
        );
      })}
    </Col>
  );
}

// ── WeatherPopup.qml ────────────────────────────────────────────────────────
const entryColor = (e: HourEntry) => (e.code <= 1 ? (e.is_day ? C.yellow : C.mauve) : e.code >= 95 ? C.orange : e.code >= 51 && e.code <= 86 ? C.blue : C.subtext);
const DetailRow = ({ label, value }: { label: string; value: string }) => (
  <Row gap={10}><Fill><T color={C.subtext} family={F.sans} size={F.base} lines={1}>{label}</T></Fill><T color={C.text} family={F.mono} size={F.base} weight="medium">{value}</T></Row>
);
export function WeatherPopup() {
  const w = useStore(weather);
  const v = weatherView(w);
  const upd = (() => {
    if (!w.updatedAt) return w.loading ? 'refreshing' : 'not updated yet';
    const d = new Date(w.updatedAt);
    return Number.isFinite(d.getTime()) ? `updated ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : w.updatedAt;
  })();
  return (
    <Col gap={10}>
      <Row gap={10}>
        <TintIcon src={v.icon} color={v.color} size={28} opacity={w.available ? 1 : 0.65} />
        <Fill gap={1}>
          <T color={C.text} family={F.sans} size={F.title} weight="bold" lines={1}>{Config.weatherCity}</T>
          <T color={w.available ? C.subtext : C.red} family={F.sans} size={F.base} lines={1}>{w.available ? weatherCondition(w.code) : w.lastError || 'Weather unavailable'}</T>
        </Fill>
        <T color={w.available ? C.text : C.muted} family={F.mono} size={F.title} weight="bold">{w.available ? `${w.tempC}°` : '--°'}</T>
      </Row>
      <Rule />
      <DetailRow label="Feels" value={w.available ? `${w.feelsLikeC}°` : '--'} />
      <DetailRow label="Humidity" value={w.available ? `${w.humidity}%` : '--'} />
      <DetailRow label="Wind" value={w.available ? `${w.windKmh} km/h` : '--'} />
      <Rule />
      <T color={C.text} family={F.sans} size={F.base} weight="bold" lines={1}>Hourly -12h to +12h</T>
      <Col gap={2}>
        {w.hourly.length === 0 ? <T color={C.muted} family={F.mono} size={F.small} lines={1}>{w.loading ? 'loading hourly weather' : 'hourly weather unavailable'}</T> : null}
        {w.hourly.map((h) => {
          const a = h.current;
          const wt = a ? 'bold' : undefined;
          return (
            <Row key={h.offset} gap={7}>
              <View style={{ width: 3, height: 17, backgroundColor: a ? C.accent : 'transparent' }} />
              <View style={{ width: 30 }}><T color={a ? C.accent : C.muted} family={F.mono} size={F.small} weight={wt}>{h.offset_label}</T></View>
              <View style={{ width: 36 }}><T color={a ? C.text : C.subtext} family={F.mono} size={F.small} weight={wt}>{h.time}</T></View>
              <TintIcon src={`${iconsPath}${weatherIcon(h.code, h.is_day)}.svg`} color={entryColor(h)} size={14} opacity={a ? 1 : 0.85} />
              <View style={{ width: 34 }}><T color={a ? C.text : C.subtext} family={F.mono} size={F.small} weight={a ? 'bold' : 'medium'}>{`${h.tempC}°`}</T></View>
              <Fill><T color={a ? C.text : C.muted} family={F.mono} size={F.small} weight={wt} lines={1}>{h.short_condition}</T></Fill>
            </Row>
          );
        })}
      </Col>
      <T color={C.muted} family={F.mono} size={F.small} lines={1}>{upd}</T>
    </Col>
  );
}

// ── WeQuotaPopup.qml ────────────────────────────────────────────────────────
const gb = (v: unknown) => { const n = Number(v) || 0; const i = Math.floor(n); return `${i}.${String(Math.round((n - i) * 100)).padStart(2, '0')}`; };
const quotaBar = (p: number) => (p >= 0.9 ? C.red : p >= 0.7 ? C.orange : C.accent);
export function WeQuotaPopup() {
  const q = useStore(weQuota);
  const total = q.totalRemaining + q.totalUsed;
  const small = (t: string, c: string = C.subtext, fam: string = F.sans) => <T color={c} family={fam} size={F.small}>{t}</T>;
  return (
    <Col gap={10}>
      <Row>
        <Title>WE Internet</Title>
        <Fill />
        <T color={q.daysRemaining <= 3 ? C.red : C.subtext} family={F.mono} size={F.small} weight="medium">{`${q.daysRemaining}d left`}</T>
      </Row>
      {!q.available && q.lastError ? <T color={C.red} family={F.mono} size={F.small}>{q.lastError}</T> : null}
      {q.available ? (
        <Col gap={6}>
          {q.quotas.map((x: any, i: number) => {
            const t = Number(x.total) || 0;
            const pct = t > 0 ? Math.max(0, Math.min(1, (Number(x.used) || 0) / t)) : 0;
            return (
              <Row key={i}>
                <View style={{ width: 110 }}><T color={C.subtext} family={F.sans} size={F.small} lines={1}>{String(x.name || '')}</T></View>
                <View style={{ flex: 1, height: 4, backgroundColor: C.overlay }}><View style={{ width: `${pct * 100}%`, height: 4, backgroundColor: quotaBar(pct) }} /></View>
                <View style={{ width: 90, alignItems: 'flex-end' }}><T color={C.text} family={F.mono} size={F.small}>{`${gb(x.remaining)}/${Math.round(t)}`}</T></View>
              </Row>
            );
          })}
        </Col>
      ) : null}
      {q.available ? <Rule color={C.overlay} /> : null}
      {q.available ? (
        <Row>
          <T color={C.subtext} family={F.sans} size={F.small} weight="medium">Total</T>
          <Fill />
          <T color={C.text} family={F.mono} size={F.small} weight="medium">{`${gb(q.totalRemaining)}/${Math.round(total)} GB`}</T>
        </Row>
      ) : null}
      {q.available && (q.renewalDate || q.addonExpiryDate) ? <Rule color={C.overlay} /> : null}
      {q.available ? (
        <Col gap={4}>
          {q.renewalDate ? <Row>{small('Plan renewal')}<Fill />{small(q.renewalDate, C.text, F.mono)}</Row> : null}
          {q.addonExpiryDate ? <Row>{small('Top-up expiry')}<Fill />{small(q.addonExpiryDate, C.text, F.mono)}</Row> : null}
        </Col>
      ) : null}
    </Col>
  );
}

// ── BatteryPopup.qml ────────────────────────────────────────────────────────
const fmtSec = (s: number) => { if (!s || s <= 0) return '—'; const t = Math.floor(s / 60), h = Math.floor(t / 60), m = t % 60; return h > 0 ? `${h}h ${m}m` : `${m}m`; };
const pctColor = (p: number) => (p <= 0.2 ? C.red : p <= 0.4 ? C.orange : C.text);
function deviceLabel(d: { isLaptopBattery: boolean; model: string }) {
  if (d.isLaptopBattery) return 'Laptop';
  const m = d.model.toLowerCase();
  if (m.includes('controller') || m.includes('wireless')) return d.model || 'Controller';
  if (m.includes('airpods') || m.includes('buds') || m.includes('headphone')) return d.model || 'Earbuds';
  if (m.includes('mouse')) return d.model || 'Mouse';
  if (m.includes('keyboard')) return d.model || 'Keyboard';
  return d.model || 'Device';
}
export function BatteryPopup() {
  const b = useStore(power);
  const tv = b.charging ? b.timeToFull : b.timeToEmpty;
  return (
    <Col gap={8}>
      <Title>Power</Title>
      {tv > 0 ? (
        <Row>
          <T color={C.subtext} family={F.sans} size={F.base}>{b.charging ? 'Full in' : 'Empty in'}</T>
          <Fill><View style={{ alignItems: 'flex-end' }}><T color={C.text} family={F.mono} size={F.base}>{fmtSec(tv)}</T></View></Fill>
        </Row>
      ) : null}
      {b.devices.length || b.bt.length ? <Rule /> : null}
      {b.devices.length ? <T color={C.muted} family={F.sans} size={F.small} weight="medium">Batteries</T> : null}
      {b.devices.map((d) => (
        <Row key={d.path} gap={10}>
          <Fill><T color={C.subtext} family={F.sans} size={F.base} lines={1}>{deviceLabel(d)}</T></Fill>
          {d.state === 'charging' ? <T color={C.green} size={F.small}>⚡</T> : null}
          <View style={{ minWidth: 38, alignItems: 'flex-end' }}><T color={pctColor(d.percentage)} family={F.mono} size={F.base} weight="medium">{`${Math.round(d.percentage * 100)}%`}</T></View>
        </Row>
      ))}
      {b.bt.length ? <View style={{ marginTop: b.devices.length ? 4 : 0 }}><T color={C.muted} family={F.sans} size={F.small} weight="medium">Bluetooth</T></View> : null}
      {b.bt.map((d, i) => (
        <Row key={i} gap={10}>
          <T color={C.teal} family={F.mono} size={F.small} weight="medium">BT</T>
          <Fill><T color={C.subtext} family={F.sans} size={F.base} lines={1}>{d.name || 'Bluetooth'}</T></Fill>
          <View style={{ minWidth: 38, alignItems: 'flex-end' }}><T color={pctColor(d.battery)} family={F.mono} size={F.base} weight="medium">{`${Math.round(d.battery * 100)}%`}</T></View>
        </Row>
      ))}
      {!b.devices.length && !b.bt.length ? <T color={C.muted} family={F.sans} size={F.small}>No batteries detected</T> : null}
    </Col>
  );
}

// ── ResourcePopup.qml ───────────────────────────────────────────────────────
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const pctTxt = (v: number) => `${Math.round(clamp01(v) * 100)}%`;
const usage = (v: number) => { const p = Math.round(clamp01(v) * 100); return p >= 90 ? C.red : p >= 75 ? C.orange : C.accent; };
function kb(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '0B';
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + 'T';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(n >= 10 * 1024 ** 2 ? 0 : 1) + 'G';
  if (n >= 1024) return (n / 1024).toFixed(n >= 10 * 1024 ? 0 : 1) + 'M';
  return Math.round(n) + 'K';
}
function UsageRow({ label, value, detail, ratio, accent }: { label: string; value: string; detail: string; ratio: number; accent: string }) {
  return (
    <Col gap={4}>
      <Row><Fill><T color={C.subtext} family={F.sans} size={F.base} lines={1}>{label}</T></Fill><T color={C.text} family={F.mono} size={F.base} weight="medium">{value}</T></Row>
      <View style={{ height: 3, backgroundColor: C.overlay }}><View style={{ height: 3, width: `${clamp01(ratio) * 100}%`, backgroundColor: accent }} /></View>
      {detail ? <T color={C.muted} family={F.mono} size={F.small} lines={1}>{detail}</T> : null}
    </Col>
  );
}
export function ResourcePopup() {
  const r = useStore(resources);
  const d = useStore(disk);
  const swapOn = r.swapTotalKb > 0;
  const swapPct = swapOn ? r.swapUsedKb / r.swapTotalKb : 0;
  return (
    <Col gap={10}>
      <Title>Resources</Title>
      <UsageRow label="CPU" value={pctTxt(r.cpu)} detail="Current aggregate load" ratio={r.cpu} accent={usage(r.cpu)} />
      <UsageRow label="Memory" value={pctTxt(r.mem)} detail={`${kb(r.memUsedKb)} apps / ${kb(r.memTotalKb)} total, ${kb(r.memAvailKb)} available`} ratio={r.mem} accent={usage(r.mem)} />
      <UsageRow label="Cache" value={pctTxt(r.reclaimPct)} detail={`${kb(r.reclaimKb)} buff/cache (reclaimable)`} ratio={r.reclaimPct} accent={C.teal} />
      <UsageRow label="Swap" value={swapOn ? pctTxt(swapPct) : 'off'} detail={swapOn ? `${kb(r.swapUsedKb)} used / ${kb(r.swapTotalKb)} total, ${kb(r.swapFreeKb)} free` : 'No swap device reported by /proc/meminfo'} ratio={swapPct} accent={swapOn ? usage(swapPct) : C.muted} />
      <UsageRow label="Disk" value={d.ok ? `${kb(d.freeKb)} free` : 'unavailable'} detail={d.ok ? `${kb(d.usedKb)} used / ${kb(d.totalKb)} total on ${d.mountedOn || Config.resourceDiskPath}` : `df could not read ${Config.resourceDiskPath}`} ratio={d.ok ? d.usedPct : 0} accent={d.ok ? usage(d.usedPct) : C.muted} />
    </Col>
  );
}

// ── FingerBitePopup.qml (reads state/finger-bite.json like FingerBite.qml) ─────
export const fingerBiteFile = jsonFile(join(statePath, 'finger-bite.json'), { running: false, next_check_at: null as string | null });
const HABITS = ['straight back', 'no nail bite', 'no lip bite', 'no plucking — face / head'];
export function FingerBitePopup() {
  const fb = useStore(fingerBiteFile, (s) => s.data);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const due = fb.next_check_at ? Date.parse(fb.next_check_at) || 0 : 0;
  const rem = due > 0 ? Math.round((due - now) / 1000) : -1;
  const fmt = (s: number) => {
    if (s <= 0) return 'due now';
    const m = Math.floor(s / 60), r = s % 60;
    if (m <= 0) return `${r}s`;
    if (m < 60) return `${m}m ${pad2(r)}s`;
    return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`;
  };
  const d = new Date(due);
  return (
    <Col gap={8}>
      <Row><Title family={F.mono} size={F.large}>habits</Title><Fill /><T color={fb.running ? C.green : C.muted} family={F.mono} size={F.small} weight="bold">{fb.running ? 'armed' : 'off'}</T></Row>
      {HABITS.map((h, i) => <T key={h} color={C.muted} family={F.mono} size={F.small}>{`${i + 1}  ${h}`}</T>)}
      <Rule color={C.overlay} />
      <Row><T color={C.subtext} family={F.mono} size={F.base}>next check-in</T><Fill /><T color={C.text} family={F.mono} size={F.base} weight="bold">{!fb.running || rem < 0 ? '—' : fmt(rem)}</T></Row>
      {fb.running && rem >= 0 ? <T color={C.muted} family={F.mono} size={F.small}>{`at ${pad2(d.getHours())}:${pad2(d.getMinutes())}`}</T> : null}
      {!fb.running ? <T color={C.muted} family={F.mono} size={F.small}>answer a check-in to arm it (Super+Alt+B)</T> : null}
    </Col>
  );
}

// ── AiUsagePopup.qml ────────────────────────────────────────────────────────
const money = (n: unknown, d = 2) => (Number.isFinite(Number(n)) && n !== null && n !== undefined ? '$' + Number(n).toFixed(d) : '--');
const pctW = (w: any) => (w && Number.isFinite(Number(w.used_percent)) && w.used_percent !== null ? Math.round(Number(w.used_percent)) + '%' : '--');
const remDays = (w: any) => { if (!w || !w.resets_at) return NaN; const ms = Date.parse(w.resets_at) - Date.now(); return Number.isFinite(ms) ? Math.max(0, ms / 86_400_000) : NaN; };
const remLabel = (w: any) => { const d = remDays(w); if (!Number.isFinite(d)) return w && w.reset_text ? w.reset_text : '--'; if (d < 1) return w.reset_text ? w.reset_text : '<1d'; return `${Math.ceil(d)}d · ${w.reset_text || ''}`; };
function ahead(w: any, cycle: number) {
  if (!w || !cycle) return false;
  const used = Number(w.used_percent), rem = remDays(w);
  if (!Number.isFinite(used) || !Number.isFinite(rem)) return false;
  const elapsed = Math.max(0, cycle - Math.min(cycle, rem));
  return used > Math.max(100 / cycle, (elapsed / cycle) * 100);
}
const high = (w: any) => !!w && Number.isFinite(Number(w.used_percent)) && Number(w.used_percent) >= 75;
function SubRow({ icon, name, headline, detail = '', ok = true, warn = false, tint }: { icon: string; name: string; headline: string; detail?: string; ok?: boolean; warn?: boolean; tint?: string }) {
  return (
    <Col gap={2}>
      <Row>
        <TintIcon src={`${iconsPath}${icon}`} color={tint ?? (ok ? C.text : C.red)} size={S.icon} />
        <Fill><T color={C.subtext} family={F.sans} size={F.small} lines={1}>{name}</T></Fill>
        <T color={!ok ? C.red : warn ? C.orange : C.text} family={F.mono} size={F.small} weight="medium">{headline}</T>
      </Row>
      {ok && detail ? <T color={C.muted} family={F.mono} size={F.small}>{detail}</T> : null}
    </Col>
  );
}
function Lane({ label, value, sub = '', warn = false }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <View>
      <Row>
        <View style={{ width: S.icon + 8, height: 1 }} />
        <Fill><T color={C.subtext} family={F.sans} size={F.small} lines={1}>{label}</T></Fill>
        <T color={warn ? C.orange : C.text} family={F.mono} size={F.small} weight="medium">{value}</T>
      </Row>
      {sub ? <View style={{ marginLeft: S.icon + 8 }}><T color={C.muted} family={F.mono} size={F.small}>{sub}</T></View> : null}
    </View>
  );
}
export function AiUsagePopup() {
  const pv = useStore(aiUsageFile, (s) => s.data.providers ?? {}) as Record<string, any>;
  const none = { ok: false };
  const or = pv.openrouter || none, cl = pv.claude || none, ge = pv.gemini || none, ag = pv.antigravity || none, cu = pv.cursor || none, gr = pv.grok || none, el = pv.elevenlabs || none, oc = pv.opencodego || none;
  const cLane = (n: string) => (!cu.ok ? null : cu.breakdown?.[n] ?? (n === 'total' ? cu.weekly || null : null));
  const aLane = (n: string) => (!ag.ok ? null : ag.breakdown?.[n] ?? (n === 'gemini_5h' ? ag.five_hour || null : n === 'gemini_weekly' ? ag.weekly || null : null));
  const cWarn = ahead(cLane('total'), 30) || ahead(cLane('cursor_models'), 30) || ahead(cLane('other_models'), 30) || ahead(cLane('grokbot'), 7);
  const aWarn = high(aLane('gemini_5h')) || ahead(aLane('gemini_weekly'), 7) || ahead(aLane('argon_weekly'), 7) || high(aLane('claude_gpt_5h')) || ahead(aLane('claude_gpt_weekly'), 7);
  const aDetail = (() => { if (!ag.ok) return ''; const p: string[] = []; const fh = aLane('gemini_5h'); if (fh && fh.reset_text) p.push('5h ' + fh.reset_text); const wk = aLane('gemini_weekly'); if (wk) p.push('7d · ' + remLabel(wk)); return p.join(' · '); })();
  const gDetail = (() => { if (!ge.ok) return ''; const p: string[] = []; if (ge.five_hour && ge.five_hour.reset_text) p.push('5h ' + ge.five_hour.reset_text); if (ge.weekly) p.push('7d · ' + remLabel(ge.weekly)); return p.join(' · '); })();
  const clHead = (() => { const p: string[] = []; if (cl.five_hour) p.push(pctW(cl.five_hour) + ' 5h'); if (cl.weekly) p.push(pctW(cl.weekly) + ' wk'); return (cl.plan ? cl.plan + ' · ' : '') + (p.length ? p.join(' · ') : '--'); })();
  const clLanes: any[] = cl.ok && cl.breakdown ? Object.keys(cl.breakdown).sort().map((k) => cl.breakdown[k]).filter(Boolean) : [];
  const peak = deepseekPeak();
  const elDetail = (() => { if (!el.ok) return ''; const w = el.weekly; return [el.plan || 'free', w ? pctW(w) + ' chars' : '', w ? remLabel(w) : ''].filter((s) => s && s.length).join(' · '); })();
  return (
    <Col gap={8}>
      <Title size={F.large}>Subscriptions</Title>
      <Rule color={C.overlay} />
      <SubRow icon="ai-openrouter.svg" name="OpenRouter" ok={!!or.ok} headline={or.ok ? money(or.credits ? or.credits.balance : NaN) : 'errored'} detail={or.ok && or.credits ? `${money(or.credits.total_usage)} used of ${money(or.credits.total_credits)}` : ''} />
      {cu.ok ? (
        <Col gap={2}>
          <Row>
            <TintIcon src={`${iconsPath}ai-cursor.svg`} color={C.text} size={S.icon} />
            <Fill><T color={C.subtext} family={F.sans} size={F.small} lines={1}>Cursor</T></Fill>
            <T color={cWarn ? C.orange : C.text} family={F.mono} size={F.small} weight="medium">{(cu.plan ? cu.plan + ' · ' : '') + pctW(cLane('total'))}</T>
          </Row>
          <T color={C.muted} family={F.mono} size={F.small}>{`30d cycle · ${remLabel(cLane('total'))}`}</T>
          {cLane('cursor_models') ? <Lane label="Cursor Models" value={pctW(cLane('cursor_models'))} warn={ahead(cLane('cursor_models'), 30)} /> : null}
          {cLane('other_models') ? <Lane label="Other Models" value={pctW(cLane('other_models'))} warn={ahead(cLane('other_models'), 30)} /> : null}
          {cLane('grokbot') ? <Lane label="Grok Bot" value={pctW(cLane('grokbot'))} warn={ahead(cLane('grokbot'), 7)} sub={'weekly · ' + remLabel(cLane('grokbot'))} /> : null}
        </Col>
      ) : <SubRow icon="ai-cursor.svg" name="Cursor" ok={false} headline="errored" />}
      <SubRow icon="ai-grok.svg" name="Grok" ok={!!gr.ok} warn={ahead(gr.weekly, 7)} headline={gr.ok ? (gr.plan ? gr.plan + ' · ' : '') + pctW(gr.weekly) : 'errored'} detail={gr.ok ? `7d cycle · ${remLabel(gr.weekly)}` : ''} />
      <SubRow icon="ai-opencode.svg" name="OpenCode Go" ok={!!oc.ok} headline={oc.ok ? `5h ${pctW(oc.five_hour)} · wk ${pctW(oc.weekly)}` : 'errored'} detail={oc.ok ? 'wk ' + remLabel(oc.weekly) + (oc.breakdown?.monthly ? ` · mo ${pctW(oc.breakdown.monthly)} ${remLabel(oc.breakdown.monthly)}` : '') : ''} />
      <SubRow icon="ai-elevenlabs.svg" name="Scribe" ok={!!el.ok} headline={el.ok ? money(el.credits ? el.credits.total_usage : NaN) : 'errored'} detail={elDetail} />
      {cl.ok ? <SubRow icon="ai-claude.svg" name="Claude" warn={high(cl.five_hour) || ahead(cl.weekly, 7)} headline={clHead} detail={cl.weekly ? `7d · ${remLabel(cl.weekly)}` : ''} /> : null}
      {clLanes.map((w, i) => <Lane key={i} label={w.title || 'scoped'} value={pctW(w) + ' wk'} warn={high(w) || ahead(w, 7)} />)}
      <SubRow icon="ai-gemini.svg" name="Gemini" ok={!!ge.ok} warn={high(ge.five_hour) || ahead(ge.weekly, 7)} headline={ge.ok ? (ge.plan ? ge.plan + ' · ' : '') + pctW(ge.five_hour) + ' 5h · ' + pctW(ge.weekly) + ' wk' : 'errored'} detail={gDetail} />
      {ag.ok ? (
        <Col gap={2}>
          <Row>
            <TintIcon src={`${iconsPath}ai-antigravity.svg`} color={C.text} size={S.icon} />
            <Fill><T color={C.subtext} family={F.sans} size={F.small} lines={1}>Antigravity</T></Fill>
            <T color={aWarn ? C.orange : C.text} family={F.mono} size={F.small} weight="medium">{pctW(aLane('gemini_5h')) + ' 5h · ' + pctW(aLane('gemini_weekly')) + ' wk'}</T>
          </Row>
          {aDetail ? <T color={C.muted} family={F.mono} size={F.small}>{aDetail}</T> : null}
          {aLane('argon_weekly') ? <Lane label="Argon" value={pctW(aLane('argon_weekly')) + ' wk'} warn={ahead(aLane('argon_weekly'), 7)} /> : null}
          {aLane('claude_gpt_5h') || aLane('claude_gpt_weekly') ? <Lane label="Claude / GPT" value={pctW(aLane('claude_gpt_5h')) + ' 5h · ' + pctW(aLane('claude_gpt_weekly')) + ' wk'} warn={high(aLane('claude_gpt_5h')) || ahead(aLane('claude_gpt_weekly'), 7)} /> : null}
        </Col>
      ) : <SubRow icon="ai-antigravity.svg" name="Antigravity" ok={false} headline="errored" />}
      <SubRow icon="ai-deepseek.svg" name="DeepSeek" warn={peak} tint={peak ? C.orange : C.green} headline={peak ? 'peak 2×' : 'off-peak'} detail="UTC weekdays 01–04 and 06–10 · half otherwise" />
    </Col>
  );
}
