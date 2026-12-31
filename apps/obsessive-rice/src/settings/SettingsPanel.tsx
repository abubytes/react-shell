// modules/settings/SettingsPanel.qml (+ PromptDuckPane, BrightnessPane, SettingsToggle,
// SettingsSlider, headset/HeadsetPanel, infoBar/WorkstationNumpad): the info strip's
// full-screen settings page while that screen is on workspace 9010. SETTINGS header,
// four option cells (audio, brightness, chat cover toggle, workstations), then the pane.
// Reads are the QML's (bt-headset.py status, brightnessctl -m, ddcutil getvcp, the
// prompt-duck and infobar JSON); every change goes through act() or a view-state write,
// so a dry run never sets brightness, switches a headset profile or touches PipeWire.
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Surface, Text, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { join } from 'node:path';
import { C, F, withAlpha } from '../theme.ts';
import { iconsPath, machineGet, repoPath, statePath } from '../rice/env.ts';
import { act, jsonFile, patchJson, runCmd } from '../rice/stores.ts';
import { hypr, dispatchLua } from '../rice/hypr.ts';
import { slotsFile, workstationsFile, monitorNameForRole, workstationForWorkspace } from '../rice/services.ts';
import { focusModeFile, toggleFocusMode } from '../rice/limbo.ts';
import { TintIcon } from '../ui/TintIcon.tsx';

const M = (t: string, color: string = C.muted, extra: any = {}) => <Text style={{ color, fontFamily: F.mono, fontSize: F.small, ...extra }}>{t}</Text>;
const Hair = () => <View style={{ height: 1, backgroundColor: C.overlay }} />;
const Note = ({ t }: { t: string }) => <View style={{ height: 36, paddingHorizontal: 10, justifyContent: 'center' }}>{M(t)}</View>;

// ---- SettingsToggle / SettingsSlider ----------------------------------------
function Toggle({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <Pressable onPress={onToggle} style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 }}>
      <View style={{ flex: 1 }}>{M(label, C.muted, { fontWeight: 'bold', letterSpacing: 2 })}</View>
      <View style={{ width: 28, height: 16, backgroundColor: checked ? C.red : C.overlay }}>
        <View style={{ position: 'absolute', top: 2, left: checked ? 14 : 2, width: 12, height: 12, backgroundColor: C.text }} />
      </View>
    </Pressable>
  );
}
function Slider({ label, valueText, fill, enabled = true, onSetAt }: { label: string; valueText: string; fill: number; enabled?: boolean; onSetAt: (r: number) => void }) {
  const [hov, setHov] = useState(false);
  const rail = useRef({ x: 0, w: 1 });
  const down = useRef(false);
  const at = (x: number) => onSetAt(Math.max(0, Math.min(1, (x - rail.current.x) / Math.max(1, rail.current.w))));
  return (
    <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', opacity: enabled ? 1 : 0.4 }}>
      <View style={{ width: 96, paddingLeft: 10 }}>{M(label, C.muted, { fontWeight: 'bold', letterSpacing: 2 })}</View>
      <View
        pointerEvents={enabled ? 'auto' : 'none'}
        onLayout={(r) => { rail.current = { x: r.x, w: r.width }; }}
        onHoverChange={setHov}
        onPointerDown={(e) => { down.current = true; at(e.x); }}
        onPointerUp={() => { down.current = false; }}
        onPointerMove={(e) => { if (down.current) at(e.x); }}
        onWheel={(e: any) => { const n = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0; if (n) onSetAt(Math.max(0, Math.min(1, (fill * 100 + n * 5) / 100))); }}
        style={{ flex: 1, height: 6, backgroundColor: hov ? C.border : C.overlay }}
      >
        <View style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` as any, height: 6, backgroundColor: C.subtext }} />
      </View>
      <View style={{ width: 8 }} />
      <View style={{ paddingRight: 10 }}>{M(valueText)}</View>
    </View>
  );
}

// ---- PromptDuck.qml -----------------------------------------------------------
const duckPath = join(statePath, 'prompt-duck.json');
const duckFile = jsonFile(duckPath, { schema_version: 1, enabled: true, percent: null as number | null });
const clampPct = (v: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; };
function PromptDuckPane() {
  const d = useStore(duckFile, (s) => s.data);
  const [pending, setPending] = useState(-1);
  const timer = useRef<any>(null);
  const enabled = d.enabled !== false;
  const fb = Number(machineGet('PROMPT_DUCK_PERCENT', '30'));
  const saved = d.percent == null || !Number.isFinite(Number(d.percent)) ? clampPct(Number.isFinite(fb) ? fb : 30) : clampPct(d.percent);
  const percent = pending >= 0 ? pending : saved;
  // A drag shows its value at once; the file is written once it settles (200 ms).
  const setPercent = (v: number) => { const p = clampPct(v); setPending(p); clearTimeout(timer.current); timer.current = setTimeout(() => { patchJson(duckPath, { percent: p }); setPending(-1); }, 200); };
  return (
    <View>
      <Note t="while you speak a prompt, other sound plays at this level." />
      <Hair />
      <Toggle label="PROMPT DUCK" checked={enabled} onToggle={() => patchJson(duckPath, { enabled: !enabled })} />
      <Hair />
      <Slider label="LEVEL" enabled={enabled} valueText={percent + '%'} fill={percent / 100} onSetAt={(r) => setPercent(r * 100)} />
      <Hair />
    </View>
  );
}

// ---- Headset.qml + HeadsetPanel.qml ------------------------------------------
const CATALOG = [
  { id: 'u2i', mac: 'F4:9D:8A:84:F2:68', label: 'soundcore Life U2i' },
  { id: 'q20i', mac: '84:9D:4B:05:F3:B2', label: 'soundcore Q20i' },
];
const headsetScript = join(repoPath, 'scripts/runtime/bt-headset.py');
export const headset = createStore({ devices: [] as any[] }, () => {
  // `bt-headset.py status` only reads; the QML's start-up `link` is a write and is not run.
  runCmd([headsetScript, 'status'], { timeoutMs: 8000 }).then((out) => { try { headset.set({ devices: JSON.parse(out.trim()).devices || [] }); } catch {} }).catch(() => {});
  return () => {};
});
export const headsetCmd = (args: string[]) => act('headset ' + args.join(' '), [headsetScript, ...args]);
function ModeCell({ label, active, enabled, w, onPress }: { label: string; active: boolean; enabled: boolean; w: number; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable disabled={!enabled} onPress={onPress} onHoverChange={setHov} style={{ width: w, height: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? C.text : hov && enabled ? C.overlay : 'transparent' }}>
      {M(label, active ? C.base : C.subtext, { fontWeight: active ? 'bold' : 'medium' })}
    </Pressable>
  );
}
/** A QML Rectangle's border: drawn over the children, which it does not inset. */
const Frame = ({ color }: { color: string }) => <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: color }} />;
function HeadsetCard({ d, width }: { d: any; width: number }) {
  const on = !!d.connected, audioMode = !!d.hq, micMode = !!d.hfp, muted = !!d.muted, volume = Number(d.volume) || 0;
  const inner = width - 16, volW = inner - 81, railW = Math.max(0, volW - 52);
  return (
    <View style={{ width, backgroundColor: C.surface, padding: 8, gap: 8 }}>
      <Frame color={C.border} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? (micMode ? C.yellow : C.green) : C.muted }} />
        <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontFamily: F.mono, fontSize: F.small, fontWeight: 'bold' }}>{String(d.label || d.id).toUpperCase()}</Text>
        {M(on ? 'on' : 'off', on ? C.green : C.muted)}
      </View>
      {M(d.mac + (d.batteryAvailable ? '  ·  ' + Math.round((d.battery || 0) * 100) + '%' : ''))}
      <View style={{ height: 28, flexDirection: 'row', opacity: on ? 1 : 0.4 }}>
        <ModeCell label="audio" w={inner / 2} active={on && audioMode} enabled={on} onPress={() => headsetCmd(['a2dp', d.id])} />
        <View style={{ width: 1, height: 28, backgroundColor: C.overlay }} />
        <ModeCell label="mic" w={inner / 2 - 1} active={on && micMode} enabled={on} onPress={() => headsetCmd(['hfp', d.id])} />
        <Frame color={C.overlay} />
      </View>
      <View style={{ height: 28, flexDirection: 'row', opacity: on && d.hasSink ? 1 : 0.4 }}>
        <ModeCell label={muted ? 'muted' : 'mute'} w={80} active={muted} enabled={on && !!d.hasSink} onPress={() => act('headset mute', ['true'])} />
        <View style={{ width: 1, height: 28, backgroundColor: C.overlay }} />
        <View style={{ width: volW, height: 28, justifyContent: 'center' }}>
          <View style={{ marginLeft: 8, width: railW, height: 6, backgroundColor: C.overlay }}>
            <View style={{ width: railW * Math.min(1, volume), height: 6, backgroundColor: muted ? C.muted : C.subtext }} />
          </View>
          <View style={{ position: 'absolute', right: 8, top: 0, bottom: 0, justifyContent: 'center' }}>{M(Math.round(Math.min(1, volume) * 100) + '%')}</View>
        </View>
        <Frame color={C.overlay} />
      </View>
      <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: F.small }}>{on ? (micMode ? 'hfp mic' : 'a2dp audio') + ' · alc257 ' + (d.linked ? 'linked' : 'unlinked') + (d.hasMic ? ' · bt source up' : '') : 'not connected'}</Text>
    </View>
  );
}
function HeadsetPanel({ width }: { width: number }) {
  const devs = useStore(headset, (s) => s.devices);
  // roster: the catalog, each merged with the script's report (BT/PipeWire nodes are
  // not visible to the port; volume/mute read 0 like the QML without a sink)
  const roster = CATALOG.map((c) => { const s = devs.find((x: any) => x.id === c.id) || {}; return { id: c.id, mac: c.mac, label: s.alias || c.label, connected: !!s.connected, hq: !!s.hq, hfp: !!s.hfp, linked: !!s.linked, muted: false, volume: 0, hasMic: false, hasSink: false, batteryAvailable: false, battery: 0 }; });
  return (
    <View style={{ flex: 1 }}>
      <Note t="per headset. audio = a2dp (no bt mic). mic = hfp. mute/volume bind the pipewire sink." />
      <Hair />
      <ScrollView style={{ flex: 1 }}>
        <View style={{ padding: 8, gap: 8 }}>{roster.map((d) => <HeadsetCard key={d.id} d={d} width={width - 16} />)}</View>
      </ScrollView>
    </View>
  );
}

// ---- Brightness.qml + BrightnessPane.qml --------------------------------------
const backlight = machineGet('RICE_BACKLIGHT');
const ddcBus = machineGet('RICE_DDC_BUS');
export const brightness = createStore({ laptop: 100, xiaomi: 0, live: false });
export async function refreshBrightness() {
  try { const p = (await runCmd(['brightnessctl', '-d', backlight, '-m'])).trim().split(','); const v = parseInt(String(p[3] || '').replace('%', ''), 10); if (Number.isFinite(v)) brightness.set({ ...brightness.get(), laptop: clampPct(v) }); } catch {}
  if (!ddcBus) return;
  try { const p = (await runCmd(['ddcutil', '--bus', ddcBus, 'getvcp', '10', '--brief'], { timeoutMs: 8000 })).trim().split(/\s+/); const v = parseInt(p[3] || '', 10); if (p.length >= 5 && Number.isFinite(v)) brightness.set({ ...brightness.get(), xiaomi: clampPct(v) }); } catch {}
}
void refreshBrightness(); // Component.onCompleted: root.refresh()
export function setLaptopBrightness(v: number) { const p = clampPct(v); brightness.set({ ...brightness.get(), laptop: p }); act('brightness laptop', ['brightnessctl', '-d', backlight, 'set', p + '%']); }
export function setXiaomiBrightness(v: number) { const p = clampPct(v); brightness.set({ ...brightness.get(), xiaomi: p }); act('brightness xiaomi', ['ddcutil', '--bus', ddcBus, 'setvcp', '10', String(p), '--noverify']); }
function BrightnessPane({ watching }: { watching: boolean }) {
  const b = useStore(brightness, (s) => s);
  const focus = useStore(focusModeFile, (s) => !!s.data.active);
  useEffect(() => { if (!watching) return; const t = setInterval(() => void refreshBrightness(), 5000); return () => clearInterval(t); }, [watching]);
  const setLaptop = (r: number) => setLaptopBrightness(r * 100);
  const setXiaomi = (r: number) => setXiaomiBrightness(r * 100);
  return (
    <View>
      <Note t="two physical panels. xiaomi ddc is shared by the split halves." />
      <Hair />
      <Slider label="LAPTOP" valueText={b.laptop + '%'} fill={b.laptop / 100} onSetAt={setLaptop} />
      <Hair />
      <Slider label="XIAOMI" valueText={b.xiaomi + '%'} fill={b.xiaomi / 100} onSetAt={setXiaomi} />
      <Hair />
      <View style={{ height: 8 }} />
      <Toggle label="FOCUS" checked={focus} onToggle={toggleFocusMode} />
      <Hair />
    </View>
  );
}

// ---- WorkstationNumpad.qml ----------------------------------------------------
function slotEntries(slots: any, list: any[]) {
  const out: { slot: number; workstation: any }[] = [];
  for (const a of slots.assignments || []) {
    const n = Number(a?.slot);
    if (!Number.isFinite(n) || n < 1 || n > 10) continue;
    const w = list.find((x) => x.id === a.workstation_id);
    if (w) out.push({ slot: n, workstation: w });
  }
  return out;
}
function SlotCell({ slot, size, entries, activeId }: { slot: number; size: number; entries: any[]; activeId: string }) {
  const e = entries.find((x) => x.slot === slot);
  const w = e ? e.workstation : null;
  const active = !!w && w.id === activeId;
  const icon = w && w.theme && w.theme.icon ? String(w.theme.icon) : '';
  const color = w && w.theme && w.theme.color ? String(w.theme.color) : '';
  return (
    <Pressable disabled={!w} onPress={() => w && dispatchLua(`obs.focus_workstation("${w.id}", "${String(w.label || w.id).replace(/"/g, '\\"')}")`)} style={{ width: size, height: size, padding: 3 }}>
      <View style={{ flex: 1, backgroundColor: color ? withAlpha(color, 0.1) : 'transparent', borderWidth: active ? 2 : 1, borderColor: active ? C.accent : C.overlay }} />
      {icon ? <Image src={iconsPath + icon} width={size - 16} height={size - 36} fit="contain" style={{ position: 'absolute', left: 8, top: 8 }} /> : null}
      <View style={{ position: 'absolute', left: 8, top: 7 }}>{M(String(slot), w ? C.text : C.muted, { fontWeight: 'bold' })}</View>
      {!w ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.muted, fontSize: 20 }}>—</Text></View> : null}
      {icon ? <View style={{ position: 'absolute', left: 3, right: 3, bottom: 3, height: 24, backgroundColor: withAlpha(C.base, 0.78) }} /> : null}
      {w ? <View style={{ position: 'absolute', left: 8, right: 8, bottom: 6, alignItems: 'center' }}><Text numberOfLines={1} style={{ color: C.text, fontFamily: F.mono, fontSize: F.small, fontWeight: 'bold' }}>{String(w.label || w.id || '')}</Text></View> : null}
    </Pressable>
  );
}
function WorkstationNumpad({ width, height, entries, activeId }: { width: number; height: number; entries: any[]; activeId: string }) {
  const size = Math.max(1, Math.min(width / 3, height / 4.5, 132));
  const row = (slots: number[]) => <View style={{ flexDirection: 'row' }}>{slots.map((s) => (s ? <SlotCell key={s} slot={s} size={size} entries={entries} activeId={activeId} /> : <View key={Math.random()} style={{ width: size, height: size }} />))}</View>;
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      <View>{row([7, 8, 9])}{row([4, 5, 6])}{row([1, 2, 3])}{row([0, 10, 0])}</View>
    </View>
  );
}

// ---- SettingsPanel.qml --------------------------------------------------------
const infobarPath = join(statePath, 'infobar.json');
const infobarFile = jsonFile(infobarPath, { chat_cover: false } as any);
const OPTIONS = [
  { id: 'audio', label: 'AUDIO', icon: 'speaker-2.svg' },
  { id: 'brightness', label: 'BRIGHTNESS', icon: 'brightness-high.svg' },
  { id: 'chatcover', label: 'CHAT COVER', icon: 'eye-off.svg' },
  { id: 'workstations', label: 'WORKSTATIONS', icon: 'workstation.svg' },
];
function OptionCell({ o, w, active, value, onPress }: { o: (typeof OPTIONS)[number]; w: number; active: boolean; value: string; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ width: w, height: 56, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: active ? C.text : hov ? C.surface : 'transparent' }}>
      <TintIcon src={iconsPath + o.icon} color={active ? C.base : C.subtext} size={20} />
      <Text numberOfLines={1} style={{ width: w - 8, textAlign: 'center', color: active ? C.base : C.muted, fontFamily: F.mono, fontSize: 9 }}>{value}</Text>
      {!active ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
    </Pressable>
  );
}
export function SettingsPanel({ output, width, height }: { output: string; width: number; height: number }) {
  const activeWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === output)?.activeWorkspace ?? 0);
  const [opt, setOpt] = useState('audio');
  // the surface is the strip minus the InfoBar's zone above it: lay out in the measured box
  const [pane, setPane] = useState({ w: width, h: 0 });
  const devs = useStore(headset, (s) => s.devices);
  const b = useStore(brightness, (s) => s);
  const chatCover = useStore(infobarFile, (s) => !!s.data.chat_cover);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const roles = useStore(workstationsFile, (s) => s.data.monitors);
  const slots = useStore(slotsFile, (s) => s.data);
  const mainName = monitorNameForRole(roles, 'main');
  const mainWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === mainName)?.activeWorkspace ?? 0);
  if (activeWs !== 9010) return null;
  const activeId = workstationForWorkspace(list, mainWs)?.id ?? '';
  const entries = slotEntries(slots, list);
  const wsValue = entries.find((e) => e.workstation.id === activeId)?.workstation;
  const btKey = devs.filter((d: any) => d.connected).map((d: any) => d.id).sort().join(',');
  const valueOf = (id: string) => (id === 'audio' ? btKey || 'none' : id === 'brightness' ? b.laptop + '·' + b.xiaomi : id === 'workstations' ? (wsValue ? wsValue.label || wsValue.id : '—') : chatCover ? 'on' : 'off');
  const cellW = width / OPTIONS.length;
  return (
    <Surface output={output} namespace="settings" layer="top" anchor={{ top: true, bottom: true, left: true, right: true }} exclusiveZone={0} keyboardInteractivity="none">
      <View style={{ flex: 1, backgroundColor: C.base }}>
        <View style={{ height: 40, backgroundColor: C.surface, justifyContent: 'center', paddingLeft: 10 }}>
          {M('SETTINGS', C.subtext, { fontWeight: 'bold' })}
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
        </View>
        <View style={{ flexDirection: 'row', height: 56 }}>
          {OPTIONS.map((o) => (
            <OptionCell key={o.id} o={o} w={cellW} active={opt === o.id} value={valueOf(o.id)} onPress={() => (o.id === 'chatcover' ? patchJson(infobarPath, { chat_cover: !chatCover }) : setOpt(o.id))} />
          ))}
        </View>
        <Hair />
        <View style={{ flex: 1 }} onLayout={(r) => { if (Math.abs(r.width - pane.w) > 0.5 || Math.abs(r.height - pane.h) > 0.5) setPane({ w: r.width, h: r.height }); }}>
          {opt === 'audio' ? <View style={{ flex: 1 }}><PromptDuckPane /><HeadsetPanel width={pane.w} /></View> : null}
          {opt === 'brightness' ? <BrightnessPane watching /> : null}
          {opt === 'workstations' ? <WorkstationNumpad width={pane.w} height={pane.h} entries={entries} activeId={activeId} /> : null}
        </View>
      </View>
    </Surface>
  );
}
