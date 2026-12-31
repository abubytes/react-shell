// infoBar/ActiveTimeblock.qml (timeblock "full") and CompactTimeblock.qml ("compact").
// user intent -> the InfoBar never deals cards: `blocks` is [] in both, so the waste
// row shows no start pills (picking a block lives in the dashboard's Hand tab).
import { useState } from 'react';
import { Pressable, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, blockColor, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { clock } from '../rice/services.ts';
import { timeline, blockClock, endBlock, runAction, startBlock } from '../rice/timeline.ts';
import { Duration } from '../rice/painter.ts';

const fmtClock = (mins: number) => {
  const t = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function useBlockNumbers(b: any, nowMins: number, nowMs: number) {
  const clk = b ? blockClock(b, nowMs) : null;
  const elapsedMin = clk ? Math.floor(clk.spentMs / 60000) : 0;
  const plannedMin = b ? b.planned_min : 0;
  return {
    clk,
    elapsedMin,
    plannedMin,
    bleeding: !!clk && clk.overMs > 0,
    progress: clk ? clk.progress ?? 0 : 0,
    endMins: b && clk && clk.planEndMs != null && b.started_at != null ? b.started_at + Math.round((clk.planEndMs - b.start_ms) / 60000) : nowMins + plannedMin,
    remainingSec: clk ? Math.ceil(clk.leftMs / 1000) : 0,
    overshootSec: clk ? Math.floor(clk.overMs / 1000) : 0,
  };
}

function ActionPill({ label, symbol, accent, onPress }: { label: string; symbol: string; accent: string; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ height: 22, paddingHorizontal: 8, borderRadius: 4, borderWidth: 1, borderColor: accent, backgroundColor: withAlpha(accent, hov ? 0.28 : 0.14), flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {symbol ? <T color={accent} family={F.mono} size={F.small} weight="bold">{symbol}</T> : null}
      <T color={accent} family={F.mono} size={F.small} weight="bold">{label}</T>
    </Pressable>
  );
}

export function ActiveTimeblock({ showTimer }: { showTimer: boolean }) {
  const tl = useStore(timeline);
  // Services.TimeDial.nowMs ticks per second; the row re-renders with it.
  const nowMs = useStore(clock, (s) => s.now.getTime());
  const b = tl.active;
  const n = useBlockNumbers(b, tl.nowMins, nowMs);
  if (!b) {
    const sleepSince = tl.sleepBlock && tl.sleepBlock.start_ms != null ? tl.sleepBlock.start_ms : -1;
    return (
      <View style={{ height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tl.asleep ? C.blue : C.red }} />
        <T color={C.subtext} family={F.mono} size={F.base} weight="medium">{tl.asleep ? 'sleeping' : 'waste'}</T>
        <T color={tl.asleep ? C.blue : tl.currentWasteMins >= 30 ? C.red : C.muted} family={F.mono} size={F.small}>
          {tl.asleep && sleepSince >= 0 ? Duration.mmss((nowMs - sleepSince) / 1000) : tl.currentWasteStartMs >= 0 ? Duration.mmss((nowMs - tl.currentWasteStartMs) / 1000) : 'no block running'}
        </T>
      </View>
    );
  }
  const colour = blockColor(b.color);
  const accent = n.bleeding ? C.playhead : colour;
  return (
    <View style={{ height: 34, flexDirection: 'row' }}>
      <View style={{ width: 4, height: 34, backgroundColor: accent }} />
      <View style={{ flex: 1, height: 34, backgroundColor: withAlpha(accent, 0.08), flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, marginLeft: 10, marginRight: 8, marginTop: -2, flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
          <View style={{ maxWidth: 220, flexShrink: 0 }}>
            <T color={C.text} family={F.mono} size={F.base} weight="bold" lines={1} aa="subpixel">{b.label}</T>
          </View>
          <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 3, backgroundColor: withAlpha(accent, 0.22), justifyContent: 'center', flexShrink: 0 }}>
            <T color={C.text} family={F.mono} size={F.small} weight="medium" aa="subpixel">{b.kind}</T>
          </View>
          {b.unescapable ? <T color={C.red} family={F.mono} size={F.small} weight="medium">forced</T> : null}
          {b.end_rule && b.end_rule !== 'free' ? <T color={C.muted} family={F.mono} size={F.small}>{b.end_rule === 'locked' ? 'locked → ' + fmtClock(n.endMins) : 'early end = emergency'}</T> : null}
          {b.end_rule === 'free' && b.kind === 'break' ? <ActionPill label="end" symbol="■" accent={C.teal} onPress={() => endBlock(b.id, 'done')} /> : null}
          {(b.actions || []).map((a: any, i: number) => (
            <ActionPill key={i} label={a.label || a.id || 'start'} symbol={a.symbol || '▶'} accent={C.blue} onPress={() => runAction(a)} />
          ))}
        </View>
        {showTimer ? (
          <View style={{ marginRight: 10, marginTop: -2 }}>
            <T color={accent} family={F.mono} size={F.base} weight="bold">{n.bleeding ? '+' + Duration.mmss(n.overshootSec) : Duration.mmss(n.remainingSec)}</T>
          </View>
        ) : null}
      </View>
      <View style={{ position: 'absolute', left: 4, right: 0, bottom: 0, height: 4, overflow: 'hidden', flexDirection: 'row' }}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(n.progress, 1) * 100}%`, backgroundColor: colour }} />
        {n.bleeding && n.plannedMin > 0 ? (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${Math.min(1, n.plannedMin / Math.max(n.elapsedMin, 1)) * 100}%`, width: `${Math.min(1, (n.elapsedMin - n.plannedMin) / Math.max(n.elapsedMin, 1)) * 100}%`, backgroundColor: C.playhead }} />
        ) : null}
      </View>
    </View>
  );
}

export function CompactTimeblock() {
  const tl = useStore(timeline);
  const nowMs = useStore(clock, (s) => s.now.getTime());
  const b = tl.active;
  const n = useBlockNumbers(b, tl.nowMins, nowMs);
  const H = S.compactBlockHeight;
  if (!b) {
    // blocks: [] -> nothing startable, so "start" is dimmed and inert.
    const startable: any[] = [];
    return (
      <View style={{ height: H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.muted }} />
        <T color={C.subtext} family={F.mono} size={F.small} weight="medium">limbo</T>
        <Pressable disabled={!startable.length} onPress={() => startBlock(startable[0].id)} style={{ opacity: startable.length ? 1 : 0.35 }}>
          <T color={C.green} family={F.mono} size={F.small}>start</T>
        </Pressable>
      </View>
    );
  }
  const colour = blockColor(b.color);
  const accent = n.bleeding ? C.playhead : colour;
  return (
    <View style={{ height: H, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: accent }} />
      <View style={{ flex: 1, marginLeft: 10, marginRight: 8, marginTop: -2 }}>
        <T color={C.text} family={F.mono} size={F.small} weight="bold" lines={1}>{b.label}</T>
      </View>
      <View style={{ marginRight: 8 }}>
        <T color={accent} family={F.mono} size={F.small} weight="bold">{n.bleeding ? '+' + Duration.mmss(n.overshootSec) : Duration.mmss(n.remainingSec)}</T>
      </View>
      <View style={{ position: 'absolute', left: 3, right: 0, bottom: 0, height: 2, overflow: 'hidden' }}>
        <View style={{ width: `${Math.min(n.progress, 1) * 100}%`, height: 2, backgroundColor: colour }} />
      </View>
    </View>
  );
}
