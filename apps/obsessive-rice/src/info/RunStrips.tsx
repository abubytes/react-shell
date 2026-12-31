// modules/infoBar/RunStrips.qml: the running tasks as a table, one 26px row per
// FocusSession run: elapsed | / planned | title (marquee on hover) | done fail stop.
// Same component on top of the task list and in the Focus view. Height follows the
// number of runs up to maxHeight, then the rows scroll. The clocks tick once per wall
// second, only while a task runs and the host is live.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { Tip } from '../ui/Tip.tsx';
import { Marquee } from '../ui/Marquee.tsx';
import { ActionCell } from './ActionCell.tsx';
import { Machine, focusFile, focusRuns, focusSend, focusStats, fmtRun } from '../rice/focus.ts';
import { tint } from '../theme.ts';

const STRIP_H = 26;
// JetBrains Mono: every glyph advances 0.6 em (TextMetrics.advanceWidth of "0")
const adv = (px: number) => px * 0.6;

export function runStripsHeight(runs: number, maxHeight: number) {
  return runs > 0 ? Math.min(maxHeight, runs * STRIP_H) : 0;
}

function Strip({ run, tickMs, clockW, planW, planChars, width, live }: { run: any; tickMs: number; clockW: number; planW: number; planChars: number; width: number; live: boolean }) {
  const [hov, setHov] = useState(false);
  const stats = focusStats(run.task_id);
  const elapsed = Machine.elapsedMs(run, tickMs);
  const planned = Number(run.planned_ms) || 0;
  const overPlan = planned > 0 && elapsed > planned;
  const behind = stats.best_ms !== null && elapsed > stats.best_ms;
  const clockTip = 'Time on this run. Blue: on pace. Orange: slower than your best, or over plan.'
    + (stats.best_ms !== null ? '\nBest: ' + fmtRun(stats.best_ms) : '')
    + (stats.total ? '\nEarlier runs: ' + fmtRun(stats.spent_ms) + ' in ' + stats.total : '');
  return (
    <Pressable onHoverChange={setHov} style={{ width, height: STRIP_H, flexDirection: 'row', alignItems: 'center' }}>
      {hov ? <View style={{ position: 'absolute', left: 0, top: 0, width, height: STRIP_H, backgroundColor: C.overlay, opacity: 0.35 }} /> : null}
      <View style={{ position: 'absolute', left: 0, bottom: 0, width, height: 1, backgroundColor: C.overlay, opacity: 0.6 }} />
      <View style={{ width: 10 }} />
      <Tip text={clockTip}>
        <View style={{ width: clockW, alignItems: 'flex-end' }}>
          <T color={behind || overPlan ? C.peach : C.accent} family={F.mono} size={14} weight="bold" lines={1}>{fmtRun(elapsed)}</T>
        </View>
      </Tip>
      {planChars ? <View style={{ width: 6 }} /> : null}
      <View style={{ width: planW, height: STRIP_H, justifyContent: 'center', paddingTop: 2 }}>
        {planned > 0 ? (
          <Tip text="Planned: the task's estimate, or what was left of the block when it started">
            <T color={C.muted} family={F.mono} size={11}>{'/ ' + fmtRun(planned)}</T>
          </Tip>
        ) : null}
      </View>
      <View style={{ flex: 1, marginLeft: 12, marginRight: 8, flexDirection: 'row' }}>
        <Marquee text={run.title || ''} color={C.text} size={12} family={F.mono} weight="bold" scroll={hov && live} fadeColor={hov ? tint(C.base, C.overlay, 0.35) : C.base} />
      </View>
      {/* user intent (owner) -> no tooltips on done / fail; every other icon keeps one */}
      <ActionCell icon="done" divider rowHovered={hov} height={STRIP_H - 1} onPress={() => focusSend('DONE', { task_id: run.task_id })} />
      <ActionCell icon="fail" divider rowHovered={hov} height={STRIP_H - 1} onPress={() => focusSend('FAIL', { task_id: run.task_id })} />
      <ActionCell icon="stop" divider rowHovered={hov} height={STRIP_H - 1} tip="Stop: back to the list, time kept, not counted as a fail" onPress={() => focusSend('STOP', { task_id: run.task_id })} />
    </Pressable>
  );
}

export function RunStrips({ width, maxHeight, live = true }: { width: number; maxHeight: number; live?: boolean }) {
  const runs: any[] = focusRuns(useStore(focusFile, (s) => s.data));
  const [tickMs, setTick] = useState(Date.now());
  useEffect(() => {
    if (!runs.length || !live) return;
    let t: ReturnType<typeof setTimeout>;
    const step = () => { const now = Date.now(); setTick(now); t = setTimeout(step, Math.max(200, 1000 - (now % 1000) + 5)); };
    step();
    return () => clearTimeout(t);
  }, [runs.length, live]);
  if (!runs.length) return null;
  let clockChars = 5, planChars = 0;
  for (const r of runs) {
    clockChars = Math.max(clockChars, fmtRun(Machine.elapsedMs(r, tickMs)).length);
    if (r.planned_ms > 0) planChars = Math.max(planChars, fmtRun(r.planned_ms).length + 2);
  }
  const clockW = Math.ceil(clockChars * adv(14));
  const planW = Math.ceil(planChars * adv(11));
  const h = runStripsHeight(runs.length, maxHeight);
  return (
    <ScrollView style={{ width, height: h }}>
      {runs.map((r: any) => <Strip key={r.task_id} run={r} tickMs={tickMs} clockW={clockW} planW={planW} planChars={planChars} width={width} live={live} />)}
    </ScrollView>
  );
}
