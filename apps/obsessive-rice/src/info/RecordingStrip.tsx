// infoBar/RecordingStrip.qml: the 26px slot right above the InfoBar's workspace tabs.
// user intent (2026-12-10) -> mode, elapsed time and a live meter in its OWN slot, so
// nothing moves when a take starts or ends -> the slot is always reserved; only the
// take contents fade (140 ms). The prompt-duck pill sits outside them and always shows.
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { Easing, useAnimatedStyle, useAnimatedValue, withRepeat, withSequence, withTiming } from '@react-shell/animation';
import { join } from 'node:path';
import { C, F, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { Tip } from '../ui/Tip.tsx';
import { jsonFile, patchJson } from '../rice/stores.ts';
import { machineGet, statePath } from '../rice/env.ts';
import { micFlags } from '../rice/services.ts';
import { BAR_COUNT, cancelVoiceNote, recMode, recording, toggleShareMics } from '../rice/recording.ts';

const duckPath = join(statePath, 'prompt-duck.json');
export const duckFile = jsonFile(duckPath, { enabled: true, percent: null as number | null });
const clampPct = (v: number) => Math.max(10, Math.min(90, Math.round(v)));
const SWITCH_MS = 200;

function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function DuckButton() {
  const d = useStore(duckFile, (s) => s.data);
  const [hov, setHov] = useState(false);
  const acc = useRef(0);
  const on = d.enabled !== false;
  const fallback = Number(machineGet('PROMPT_DUCK_PERCENT', '30')) || 30;
  const pct = d.percent == null || !Number.isFinite(Number(d.percent)) ? fallback : clampPct(Number(d.percent));
  const col = on ? C.accent : C.subtext;
  // PromptDuck.qml owns state/prompt-duck.json (writeAdapter); the port writes the same keys.
  return (
    <Tip text={on ? `Other audio drops to ${pct}% while you dictate or talk to the agent (click to turn off)` : 'Prompt duck is off (click to turn on)'}>
      <Pressable
        onPress={() => patchJson(duckPath, { enabled: !on })}
        onHoverChange={setHov}
        // user intent (2026-12-18) -> wheel sets the level in 10% steps (up = louder);
        // touchpad deltas are accumulated so one notch (120 units) is one step.
        onWheel={(e) => {
          acc.current += -e.deltaY * 8; // one wl_pointer wheel notch is 15 units = 120 Qt units
          const steps = acc.current > 0 ? Math.floor(acc.current / 120) : Math.ceil(acc.current / 120);
          if (!steps) return;
          acc.current -= steps * 120;
          patchJson(duckPath, { percent: clampPct(Math.round(pct / 10) * 10 + steps * 10) });
        }}
        style={{ height: 18, paddingHorizontal: 4, borderRadius: 4, borderWidth: 1, borderColor: on ? C.accent : C.overlay, backgroundColor: on ? withAlpha(C.accent, hov ? 0.32 : 0.2) : hov ? 'rgba(255,255,255,0.10)' : 'transparent', flexDirection: 'row', alignItems: 'center', gap: 3 }}
      >
        <T color={col} family="Material Symbols Rounded" size={14}>{on ? 'volume_down' : 'volume_up'}</T>
        <T color={col} family={F.mono} size={10} weight="bold">{on ? `DUCK ${pct}%` : 'DUCK OFF'}</T>
      </Pressable>
    </Tip>
  );
}

function PulseDot({ color, live }: { color: string; live: boolean }) {
  const o = useAnimatedValue(1);
  useEffect(() => {
    if (!live) return;
    o.animate(withRepeat(withSequence(withTiming(0.35, { duration: 600 }), withTiming(1, { duration: 600 })), -1));
    return () => o.animate(withTiming(1, { duration: 0 }));
  }, [live]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }), [o]);
  return <View animatedStyle={st} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />;
}

export function RecordingStrip() {
  const dictating = useStore(micFlags, (s) => s.dictating);
  const noman = useStore(recording, (s) => s.noman);
  const startedAt = useStore(recording, (s) => s.startedAt);
  const shareMics = useStore(recording, (s) => s.shareMics);
  const levelsKey = useStore(recording, (s) => s.levels.join(','));
  const levels = levelsKey.split(',').map(Number);
  const live = dictating || noman;
  const mode = recMode(dictating, noman);
  // user intent -> a finished dictation must never flash the Jilad look: keep the last
  // take's mode during the fade-out. user intent (2026-12-19) -> a take that turns from
  // Jilad into dictation fades its colour over 200 ms; a new take shows its colour at once.
  const [shown, setShown] = useState(mode || 'dictate');
  const [fade, setFade] = useState(1);
  const liveMode = useRef(mode);
  useEffect(() => {
    const switching = liveMode.current !== '' && mode !== '' && mode !== liveMode.current;
    liveMode.current = mode;
    if (!mode) return;
    setShown(mode);
    if (!switching) { setFade(1); return; }
    const t0 = Date.now();
    setFade(0);
    const iv = setInterval(() => { const f = Math.min(1, (Date.now() - t0) / SWITCH_MS); setFade(f); if (f >= 1) clearInterval(iv); }, 16);
    return () => clearInterval(iv);
  }, [mode]);
  const dictate = shown === 'dictate';
  const from = dictate ? C.mauve : C.orange;
  const to = dictate ? C.orange : C.mauve;
  const tint = fade >= 1 ? to : mix(from, to, Easing.inOut(Easing.quad)(fade));
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!live) return; const iv = setInterval(() => setNow(Date.now()), 250); setNow(Date.now()); return () => clearInterval(iv); }, [live]);
  const elapsed = live && startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const op = useAnimatedValue(live ? 1 : 0);
  useEffect(() => { op.animate(withTiming(live ? 1 : 0, { duration: 140 })); }, [live]);
  const opSt = useAnimatedStyle(() => ({ opacity: op.value }), [op]);
  const [cancelHov, setCancelHov] = useState(false);
  const [shareHov, setShareHov] = useState(false);
  const [showContents, setShowContents] = useState(live);
  useEffect(() => { if (live) setShowContents(true); else { const t = setTimeout(() => setShowContents(false), 160); return () => clearTimeout(t); } }, [live]);
  const k = dictate ? fade : 1 - fade; // 1 = dictate look
  const xOpacity = 1 - (fade >= 1 ? (dictate ? 1 : 0) : k);
  const clockRight = 8 + (1 - (fade >= 1 ? (dictate ? 1 : 0) : k)) * 22;
  return (
    <View style={{ height: 26, overflow: 'hidden' }}>
      {showContents ? (
        <View animatedStyle={opSt} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: withAlpha(tint, 0.1) }} />
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, height: 1, backgroundColor: withAlpha(tint, 0.55) }} />
          <DuckSpacer />
          <View style={{ marginLeft: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <PulseDot color={tint} live={live} />
            <View>
              <View style={{ opacity: dictate ? 1 - (fade >= 1 ? 0 : 1 - fade) : (fade >= 1 ? 0 : 1 - fade) }}>
                <T color={tint} size={11} weight="bold" style={{ letterSpacing: 1 }}>DICTATE</T>
              </View>
              <View style={{ position: 'absolute', left: 0, top: 0, opacity: dictate ? (fade >= 1 ? 0 : 1 - fade) : fade }}>
                <T color={tint} size={11} weight="bold" style={{ letterSpacing: 1 }}>→ JILAD</T>
              </View>
            </View>
            {/* user intent (2026-12-10) -> one-click "other apps' mics stay open while recording". */}
            <Pressable onPress={toggleShareMics} onHoverChange={setShareHov} style={{ width: 20, height: 18, borderRadius: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: shareHov ? 'rgba(255,255,255,0.12)' : 'transparent' }}>
              <T color={shareMics ? C.green : C.red} family="Material Symbols Rounded" size={15}>{shareMics ? 'headset_mic' : 'mic_off'}</T>
            </Pressable>
          </View>
          <View style={{ flex: 1, marginLeft: 10, marginRight: 10, height: 16, flexDirection: 'row', gap: 2, alignItems: 'center' }}>
            {Array.from({ length: BAR_COUNT }, (_, i) => (
              <View key={i} style={{ flex: 1, height: Math.max(2, (levels[i] || 0) * 16), borderRadius: 9, backgroundColor: tint, opacity: 0.45 + 0.55 * (i / BAR_COUNT) }} />
            ))}
          </View>
          <View style={{ width: 31, marginRight: clockRight, alignItems: 'flex-end' }}>
            <T color={C.text} family="monospace" size={12}>{fmt(elapsed)}</T>
          </View>
          {/* user intent (2026-12-10) -> the X cancels a voice note (kept, not sent). */}
          {xOpacity > 0 ? (
            <Pressable onPress={cancelVoiceNote} onHoverChange={setCancelHov} style={{ position: 'absolute', right: 6, top: 4, width: 18, height: 18, borderRadius: 9, opacity: xOpacity, alignItems: 'center', justifyContent: 'center', backgroundColor: cancelHov ? C.red : 'rgba(255,255,255,0.08)' }}>
              <T color={cancelHov ? C.base : C.subtext} size={11}>✕</T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View style={{ position: 'absolute', left: 6, top: 4 }}><DuckButton /></View>
    </View>
  );
}
// The label starts 8px after the duck pill; a hidden copy of the pill keeps that width.
function DuckSpacer() {
  return <View style={{ marginLeft: 6, opacity: 0 }} pointerEvents="none"><DuckButtonShape /></View>;
}
function DuckButtonShape() {
  const d = useStore(duckFile, (s) => s.data);
  const on = d.enabled !== false;
  const fallback = Number(machineGet('PROMPT_DUCK_PERCENT', '30')) || 30;
  const pct = d.percent == null || !Number.isFinite(Number(d.percent)) ? fallback : clampPct(Number(d.percent));
  return (
    <View style={{ height: 18, paddingHorizontal: 4, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <T family="Material Symbols Rounded" size={14}>{on ? 'volume_down' : 'volume_up'}</T>
      <T family={F.mono} size={10} weight="bold">{on ? `DUCK ${pct}%` : 'DUCK OFF'}</T>
    </View>
  );
}
