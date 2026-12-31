// TopBar.qml: one per non-info screen. Left bar (laptop/Drift) and right bar (main)
// share the pills, window list and tint zone, and differ in the right cluster.
import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, Surface, Text, View } from '@react-shell/core';
import { useApps, useIcon, useStore } from '@react-shell/services';
import { C, F, S, luma, zoneColor } from '../theme.ts';
import { T, VSep } from '../ui/common.tsx';
import { BarContext, Hover } from '../ui/HoverPopup.tsx';
import { AiUsagePopup, BatteryPopup, FingerBitePopup, PrayerPopup, ResourcePopup, WeQuotaPopup, WeatherPopup } from './popups.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { iconsPath, shellPath } from '../rice/env.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { dispatchLua, hypr, type HClient } from '../rice/hypr.ts';
import {
  baseWorkspace, batterySummary, decadeOf, power, extensionModeFile, prayer, prayerDA, slotsFile, topbarPrefs,
  workstationForWorkspace, workstationsFile, type Workstation,
} from '../rice/services.ts';
import {
  AiUsageCell, BatteryCell, FingerBiteCell, FocusBlockCell, HijriCell, IdleCell, KeyboardCell,
  MicCell, PrayerCell, PrayerMarker, ResourceCell, WeQuotaCell, WeatherCell,
} from './cells.tsx';
import { TimeClock } from './Clock.tsx';

// Shared with the QML shell, not copied: services/workspaceSlots.js.
const WS = loadQmlJs<any>(`${shellPath}/services/workspaceSlots.js`);

function slotPresentation(w: Workstation | null, slot: number) {
  const entry = WS.slotAt(w ? w.workspaces : null, slot);
  const raw = (entry && (entry.image || entry.icon)) || '';
  const icon = WS.resolveIcon(raw, iconsPath);
  return { label: entry.label || '', iconPrimary: icon.primary as string, iconFallback: icon.fallback as string, tint: WS.shouldTint(entry) as boolean, glyph: WS.displayGlyph(slot, entry.label) as string };
}

const exists = (p: string) => {
  try {
    return !!p && require('node:fs').existsSync(p.replace(/^file:\/\//, ''));
  } catch {
    return false;
  }
};

function Pill({ num, w, slot, iconOnly, active, occupied, stuckLeft }: { num: number; w: Workstation | null; slot: number; iconOnly: boolean; active: boolean; occupied: boolean; stuckLeft: boolean }) {
  const meta = slotPresentation(w, slot);
  const named = meta.label !== '';
  const src = exists(meta.iconPrimary) ? meta.iconPrimary : exists(meta.iconFallback) ? meta.iconFallback : '';
  const soloIcon = iconOnly && src !== '';
  const glyph = meta.glyph !== '' ? meta.glyph : String(((num % 10) + 10) % 10);
  const fg = active ? C.base : C.subtext;
  const onPress = () => dispatchLua(`obs.focus_workspace(${decadeOf(num) + slot - 1}, "top bar")`);
  const icon = (size: number) => (meta.tint ? <TintIcon src={src} color={fg} size={size} /> : <Image src={src} width={size} height={size} />);
  return (
    <Pressable
      onPress={onPress}
      style={{
        height: S.barHeight,
        minWidth: S.barHeight,
        paddingHorizontal: soloIcon || (!named && !stuckLeft) ? 0 : S.padding,
        backgroundColor: active ? C.text : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: soloIcon || (!named && !stuckLeft) ? 'center' : 'flex-start',
      }}
    >
      {soloIcon ? icon(20) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.gap }}>
          {src ? icon(S.icon) : null}
          <T color={fg} family={F.mono} size={named ? F.base : F.large} weight={active ? 'bold' : 'normal'}>{named ? meta.label : glyph}</T>
        </View>
      )}
      {named && !soloIcon ? (
        <View style={{ position: 'absolute', left: 3, top: 1 }}>
          <T color={active ? C.base : occupied ? C.subtext : C.muted} family={F.mono} size={8}>{glyph}</T>
        </View>
      ) : null}
      {occupied ? (
        <View style={{ position: 'absolute', left: named && !soloIcon ? 11 : 3, top: 3, width: 5, height: 5, backgroundColor: active ? C.base : C.subtext }} />
      ) : null}
      {!active ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
    </Pressable>
  );
}

function Pills({ screenName, activeWs, w, first, iconOnly }: { screenName: string; activeWs: number; w: Workstation | null; first: Workstation | null; iconOnly: boolean }) {
  const clients = useStore(hypr, (s) => s.clients);
  // PillBox.qml flips its Row from anchors.left (named) to horizontalCenter (digit). Qt binds the
  // new horizontalCenter while left is still set, refuses it (left + horizontalCenter conflict),
  // then drops left: the digit stays at the left padding. Every slot starts on the first
  // workstation (Workstations.workstationForWorkspace falls back to list[0] until the active
  // workspace is known), so a slot named there, or named at any time since, keeps its digit left.
  const wasLeft = useRef<boolean[] | null>(null);
  const leftNow = (ws: Workstation | null, i: number) => {
    const m = slotPresentation(ws, i + 1);
    return m.label !== '' && !(iconOnly && (m.iconPrimary || m.iconFallback));
  };
  if (!wasLeft.current && first) wasLeft.current = Array.from({ length: 10 }, (_, i) => leftNow(first, i));
  const occupied = useMemo(() => {
    const set: Record<number, true> = {};
    for (const c of clients) if (c.monitorName === screenName && c.workspace > 0) set[baseWorkspace(c.workspace)] = true;
    return set;
  }, [clients, screenName]);
  const decade = decadeOf(activeWs);
  const base = baseWorkspace(activeWs);
  const out = [];
  for (let i = 0; i < 10; i++) {
    const num = decade + i;
    const label = slotPresentation(w, i + 1).label;
    const active = num === base;
    const occ = occupied[num] === true;
    // Timeline.allowedWorkspaceIds is not ported: every workspace counts as allowed.
    if (!active && !occ && label === '') continue;
    const left = leftNow(w, i);
    if (left && wasLeft.current) wasLeft.current[i] = true;
    const stuckLeft = !left && !!wasLeft.current?.[i];
    out.push(<Pill key={num} num={num} w={w} slot={i + 1} iconOnly={iconOnly} active={active} occupied={occ} stuckLeft={stuckLeft} />);
  }
  return <View style={{ flexDirection: 'row', height: S.barHeight }}>{out}</View>;
}

// ── window list (WindowList.qml) ────────────────────────────────────────────
const MONO = [C.blue, C.mauve, C.teal, C.peach, C.green, C.yellow];
const monoColor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return MONO[h % MONO.length]!;
};
const stableId = (a: string) => a.replace(/\._[0-9a-f]{8,}$/i, '');
function useEntry(appId: string) {
  const { apps } = useApps();
  return useMemo(() => {
    if (!appId) return null;
    const ids = [appId, stableId(appId)].map((x) => x.toLowerCase());
    return (
      apps.find((a) => ids.includes(a.id.toLowerCase().replace(/\.desktop$/, ''))) ??
      apps.find((a) => ids.some((i) => a.id.toLowerCase().endsWith(i) || a.name.toLowerCase() === i)) ??
      null
    );
  }, [apps, appId]);
}
function Chip({ c, mode, labelMax, showText, focused, accent }: { c: HClient; mode: string; labelMax: number; showText: boolean; focused: boolean; accent: string }) {
  const [hovered, setHovered] = useState(false);
  const entry = useEntry(c.cls);
  const showIcon = mode === 'icons' || mode === 'titles' || mode === 'classes';
  const iconFile = useIcon(showIcon ? entry?.icon || stableId(c.cls).toLowerCase() || c.cls : '', 36);
  const classLabel = entry?.name || stableId(c.cls) || '?';
  const label = mode === 'titles' || mode === 'titles_text' ? c.title || classLabel : classLabel;
  const lit = focused || hovered;
  return (
    <Pressable
      onPress={() => dispatchLua(`hl.dsp.focus({ window = "address:0x${c.address}" })`)}
      onHoverChange={setHovered}
      style={{
        height: S.barHeight,
        minWidth: showText ? undefined : S.barHeight,
        paddingHorizontal: showText ? 9 : 0,
        backgroundColor: focused ? C.overlay : hovered ? C.surface : 'rgba(17,17,27,0.84)',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
      }}
    >
      {showIcon ? (
        iconFile ? (
          <Image src={iconFile} width={18} height={18} style={{ opacity: lit ? 1 : 0.72 }} />
        ) : (
          <View style={{ width: 18, height: 18, borderRadius: 4, backgroundColor: monoColor(c.cls), opacity: lit ? 1 : 0.72, alignItems: 'center', justifyContent: 'center' }}>
            <T color={C.base} size={11} weight="bold">{classLabel.charAt(0).toUpperCase()}</T>
          </View>
        )
      ) : null}
      {showText ? (
        <View style={{ maxWidth: showIcon ? labelMax : Math.max(36, labelMax) }}>
          <T color={lit ? C.text : C.subtext} size={F.base} lines={1}>{label}</T>
        </View>
      ) : null}
      {focused ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: accent }} /> : null}
      {c.urgent && !focused ? <View style={{ position: 'absolute', right: 4, top: 4, width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.red }} /> : null}
      {!focused ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
    </Pressable>
  );
}
function WindowList({ activeWs, mode, maxWidth, accent }: { activeWs: number; mode: string; maxWidth: number; accent: string }) {
  const clients = useStore(hypr, (s) => s.clients);
  const activeAddress = useStore(hypr, (s) => s.activeAddress);
  const list = useMemo(() => clients.filter((c) => c.workspace === activeWs), [clients, activeWs]);
  const m = ['icons', 'titles', 'classes', 'titles_text', 'classes_text', 'off'].includes(mode) ? mode : 'icons';
  if (m === 'off' || list.length === 0) return null;
  const showIcon = m === 'icons' || m === 'titles' || m === 'classes';
  const wantText = m !== 'icons';
  const chrome = 9 * 2 + (showIcon ? 18 + 7 : 0);
  const labelMax = wantText ? Math.max(0, Math.min(190, Math.floor(maxWidth / list.length) - chrome)) : 0;
  const showText = wantText && (labelMax >= 56 || !showIcon);
  return (
    <View style={{ flexDirection: 'row', height: S.barHeight }}>
      {list.map((c) => (
        <Chip key={c.address} c={c} mode={m} labelMax={labelMax} showText={showText} focused={c.address === activeAddress} accent={accent} />
      ))}
    </View>
  );
}

function NameTag({ w, extension }: { w: Workstation | null; extension: boolean }) {
  const show = useStore(topbarPrefs, (s) => s.data.show_workstation_name === true);
  const label = w?.label ? String(w.label) : '';
  if (!show || !label) return null;
  const z = zoneColor(w?.theme?.color);
  const light = luma(z) > 0.5;
  const ink = light ? 'black' : 'white';
  const stroke = light ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.6)';
  const text = extension ? `${label} (*)` : label;
  // Qt's Text.Outline paints the text in styleColor at the four 1px offsets, then
  // the text itself on top; the same four copies here give the same soft stroke.
  const copy = (dx: number, dy: number) => (
    <View key={`${dx},${dy}`} style={{ position: 'absolute', left: dx, top: dy }}>
      <T color={stroke} size={F.title} weight="bold" style={{ letterSpacing: 1 }} exact>{text}</T>
    </View>
  );
  return (
    <View>
      {copy(-1, 0)}{copy(1, 0)}{copy(0, -1)}{copy(0, 1)}
      <T color={ink} size={F.title} weight="bold" style={{ letterSpacing: 1 }} exact>{text}</T>
    </View>
  );
}

export function TopBar({ output, role }: { output: string; role: string }) {
  const monitors = useStore(hypr, (s) => s.monitors);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const prefs = useStore(topbarPrefs, (s) => s.data);
  const ext = useStore(extensionModeFile, (s) => s.data.enabled === true);
  useStore(slotsFile);
  const mon = monitors.find((m) => m.name === output);
  const activeWs = mon?.activeWorkspace || 1;
  const w = workstationForWorkspace(list, activeWs);
  const isLeft = role === 'laptop';
  const accent = (w as any)?.color || C.accent;
  const zone = zoneColor(w?.theme?.color);
  const width = mon?.width ?? 1920;
  const p = useStore(prayer, (s) => s.next);
  const pDA = useStore(prayerDA, (s) => s.next);
  const prayers = useStore(prayer, (s) => s.prayers);
  const prayersDA = useStore(prayerDA, (s) => s.prayers);
  const hasBattery = batterySummary(useStore(power)).has;

  const right = isLeft ? (
    <>
      <VSep />
      <KeyboardCell />
      <VSep />
      <Hover widthHint={320} popup={() => <WeQuotaPopup />}><WeQuotaCell /></Hover>
      <VSep />
      <Hover widthHint={260} popup={() => <WeatherPopup />}><WeatherCell /></Hover>
      <VSep />
      <HijriCell />
      {hasBattery ? <VSep /> : null}
      <Hover popup={() => <BatteryPopup />}><BatteryCell /></Hover>
      <VSep />
      <Hover widthHint={220} popup={() => <FingerBitePopup />}><FingerBiteCell /></Hover>
      <PrayerMarker k={p.key} />
      <Hover popup={() => <PrayerPopup prayers={prayers} title="مواقيت الصلاة" />}><PrayerCell next={p} /></Hover>
      <PrayerMarker k={pDA.key} />
      <Hover popup={() => <PrayerPopup prayers={prayersDA} title="مواقيت الصلاة — دير عطية" />}><PrayerCell next={pDA} place="دير عطية" /></Hover>
    </>
  ) : (
    <>
      <VSep />
      <Hover widthHint={280} popup={() => <AiUsagePopup />}><AiUsageCell /></Hover>
      <VSep />
      <Hover widthHint={310} popup={() => <ResourcePopup />}><ResourceCell /></Hover>
      <FocusBlockCell />
      <VSep />
      <MicCell />
      <VSep />
      <IdleCell />
      <VSep />
      <View style={{ height: S.barHeight, paddingHorizontal: 8, justifyContent: 'center' }}>
        <TimeClock />
      </View>
      <PrayerMarker k={p.key} />
      <Hover popup={() => <PrayerPopup prayers={prayers} />}><PrayerCell next={p} /></Hover>
    </>
  );

  return (
    <BarContext.Provider value={{ output, width }}>
    <Surface
      namespace="obsessive-rice-topbar"
      output={output}
      layer="top"
      anchor={['top', 'left', 'right']}
      height={S.barHeight}
      exclusiveZone={S.barHeight}
    >
      <View style={{ width: '100%', height: S.barHeight, flexDirection: 'row', backgroundColor: C.base }}>
        {/* 1px bottom border, under the cells as in TopBar.qml (pills and the tint zone cover it) */}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
        <Pills screenName={output} activeWs={activeWs} w={w} first={list[0] ?? null} iconOnly={isLeft} />
        <View style={{ width: 6, height: S.barHeight }} />
        <View
          style={{ flex: 1, height: S.barHeight, backgroundColor: zone, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }}
          onClick={isLeft ? () => dispatchLua('obs.cycle_accessory_target()') : undefined}
        >
          <WindowList activeWs={activeWs} mode={isLeft ? prefs.window_list_mode : prefs.window_list_mode_main} maxWidth={width * 0.45} accent={accent} />
          <View style={{ flex: 1 }} />
          {/* TopBar.qml: x = rightCluster.x + aiUsageCell.x (1, after its VSep) - 2 - width - 10 on the main bar */}
          <View style={{ marginRight: isLeft ? 10 : 11 }}>
            <NameTag w={w} extension={isLeft && ext} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', height: S.barHeight }}>{right}</View>
      </View>
    </Surface>
    </BarContext.Provider>
  );
}
