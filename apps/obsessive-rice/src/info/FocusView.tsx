// infoBar/FocusView.qml: Focus covers the hour bars with the CURRENT block only: the
// original hyper-focus banner (tiled icon, name, panel-wide countdown, progress), the
// main-focus run strip, and the block's tasks one line each (long titles marquee on
// hover). Owner (2026-12-17): compact rows, ▶ ✓ ✗ buttons explained in tooltips, PB
// only as a tiny hint. Strategy: presents rice/focus.ts (focusMachine.js) and sends
// it events; it owns no focus state.
import { useContext, useState } from 'react';
import { BarContext } from '../ui/HoverPopup.tsx';
import { Image, Pressable, ScrollView, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { parseColor } from '@react-shell/style';
import { join } from 'node:path';
import { C, F, blockColor, tint, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { Tip } from '../ui/Tip.tsx';
import { Marquee } from '../ui/Marquee.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { tileSvg } from '../ui/svgfx.ts';
import { iconsPath, shellPath } from '../rice/env.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { clock, type Workstation } from '../rice/services.ts';
import { timeline, blockClock } from '../rice/timeline.ts';
import { focusFile, focusFlashes, focusRuns, focusStart, focusStats, fmtRun, flashColor, flashText } from '../rice/focus.ts';
import { RunStrips, runStripsHeight } from './RunStrips.tsx';
import { PlateAdd } from './PlateAdd.tsx';
import { ActionCell } from './ActionCell.tsx';
import { attemptsFor, lifeView, pendingFile, plateNative, setGroupByProject, setGroupByStory, setOnPlate, setTaskPanelTab } from '../rice/life.ts';
import { lifeFile, storyOrder, matchesPlate, matchesW, projectSlugsFor } from './TaskList.tsx';
import { Painter, Duration } from '../rice/painter.ts';

const StoryRows = loadQmlJs<any>(`${shellPath}/services/storyRows.js`);
const pixel = (n: string) => `${iconsPath}pixel/${n}.png`;
const tilePng = (n: string) => `${iconsPath}pixel/tile/${n}.png`;
const rgba = (hex: string, a: number) => { const c = parseColor(hex)!; return { r: c.r, g: c.g, b: c.b, a }; };

/** Text.Outline: a 1px outline in `outline` around the glyphs (four offset copies). */
export function OutlineText({ children, color, outline, size, weight, lines, ls }: { children: string; color: string; outline: string; size: number; weight?: any; lines?: number; ls?: number }) {
  const t = (c: string) => <T color={c} family={F.mono} size={size} weight={weight} lines={lines} style={ls ? { letterSpacing: ls } : undefined}>{children}</T>;
  return (
    <View>
      {[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y], i) => (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: x, top: y, right: -x!, bottom: -y! }}>{t(outline)}</View>
      ))}
      {t(color)}
    </View>
  );
}

function MiniToggle({ label, icon, on, dot, tip, onPress }: { label?: string; icon?: string; on: boolean; dot?: boolean; tip: string; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Tip text={tip}>
      <Pressable onPress={onPress} onHoverChange={setHov} style={{ width: 20, height: 18, borderRadius: 4, borderWidth: 1, borderColor: on ? C.accent : C.border, backgroundColor: on ? C.accent : hov ? C.overlay : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {label ? <T color={on ? C.base : C.subtext} family={F.mono} size={10} weight="bold">{label}</T> : null}
        {icon ? <TintIcon src={iconsPath + icon} color={on ? C.base : C.subtext} size={12} /> : null}
        {dot ? <View style={{ position: 'absolute', right: 2, top: 2, width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.accent }} /> : null}
      </Pressable>
    </Tip>
  );
}

function TaskRow({ row, live, width }: { row: any; live: boolean; width: number }) {
  const [hov, setHov] = useState(false);
  const [plateHov, setPlateHov] = useState(false);
  const kind = row.rowType || '';
  const isHead = kind !== 'task' && kind !== 'op';
  if (isHead) {
    return (
      <View style={{ height: 20, justifyContent: 'flex-end', paddingBottom: 3, paddingLeft: kind === 'project' ? 14 : 20, paddingRight: 14 }}>
        <T color={kind === 'project' ? C.subtext : C.muted} family={F.mono} size={10} weight="bold" lines={1} style={kind === 'project' ? { letterSpacing: 1 } : undefined}>
          {(kind === 'project' ? String(row.title || '').toUpperCase() : '· ' + (row.title || '')) + (row.openCount ? '  ' + row.openCount : '')}
        </T>
      </View>
    );
  }
  const task = kind === 'task' ? row.task : { id: row.op.id, title: row.op.title, status: row.op.status };
  const isDone = task.status === 'done';
  const s = String(task.status || '');
  const prog = s === 'in progress' || s === 'in_progress';
  const st = kind === 'task' ? focusStats(task.id) : null;
  const flash = kind === 'task' ? flashText(task.id) : '';
  const canPlate = kind === 'task' && !isDone && !plateNative(task);
  const canStart = kind === 'task' && !isDone;
  const picked = kind === 'task' && !!task.on_plate;
  const hint = st && st.total && st.best_ms !== null ? 'PB ' + fmtRun(st.best_ms) : '';
  const statsText = flash || hint;
  const attemptTip = () => {
    const list = attemptsFor(task.id).slice(-6).reverse();
    if (!list.length) return '';
    const lines = list.map((a: any) => { const d = new Date(a.started_at); return (a.outcome === 'done' ? '✓ ' : a.outcome === 'stopped' ? '■ ' : '✗ ') + fmtRun(a.duration_ms) + '  ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
    return 'Attempts: ' + st.fails + ' failed, ' + st.wins + ' done, ' + fmtRun(st.spent_ms) + ' in total' + (st.best_ms !== null ? ', best ' + fmtRun(st.best_ms) : '') + '\n' + lines.join('\n');
  };
  return (
    <Pressable onHoverChange={setHov} style={{ width, height: 26, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ position: 'absolute', left: 8, right: 8, top: 0, bottom: 0, backgroundColor: hov ? withAlpha(C.overlay, 0.35) : 'transparent' }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay, opacity: 0.6 }} />
      </View>
      <View style={{ marginLeft: 18 }}>
        <Tip text={'Status: ' + (s || 'no status')}>
          <T color={isDone ? C.green : prog ? C.yellow : s === 'blocked' ? C.red : C.subtext} family={F.mono} size={12} weight="bold">{isDone ? '✓' : prog ? '◐' : s === 'blocked' ? '■' : '○'}</T>
        </Tip>
      </View>
      <View style={{ flex: 1, marginLeft: 8, marginRight: statsText ? 8 : 4, flexDirection: 'row' }}>
        <Marquee text={task.title || ''} color={isDone ? C.muted : C.text} size={12} family={F.mono} weight="bold" strike={isDone} scroll={hov && live && !isDone} fadeColor={C.base} />
      </View>
      {statsText ? <View style={{ marginRight: 8 }}><Tip text={kind === 'task' ? attemptTip() : ''}><T color={flash ? flashColor(task.id) : C.muted} family={F.mono} size={10}>{statsText}</T></Tip></View> : null}
      <View onHoverChange={setPlateHov}>
        <ActionCell icon="plate" hidden={!(canPlate && (picked || hov || plateHov))} lit={picked} height={25} tip={picked ? 'On your plate (click to take it off)' : 'Put it on your plate'} onPress={() => setOnPlate(task.id, !picked)} />
      </View>
      <View style={{ marginRight: 8 }}>
        <ActionCell icon="start" hidden={!canStart} divider rowHovered={hov} height={25} tip="Start this task's timer (others keep running)" onPress={() => focusStart(task)} />
      </View>
    </Pressable>
  );
}

export function FocusView({ width, height, workstation, live = true }: { width: number; height: number; workstation: Workstation | null; live?: boolean }) {
  const { output } = useContext(BarContext);
  const tl = useStore(timeline);
  const nowMs = useStore(clock, (s) => (live ? s.now.getTime() : 0)) || Date.now();
  const fsData = useStore(focusFile, (s) => s.data);
  useStore(lifeFile, (s) => s.data);
  useStore(pendingFile, (s) => s.data);
  useStore(storyOrder, (s) => s.data);
  const runs: any[] = focusRuns(fsData);
  useStore(focusFlashes, (s) => s.byTask);
  const blocks: any[] = tl.timelineBlocks || [];
  const running = blocks.find((b) => b.state === 'running' && b.kind !== 'waste' && b.kind !== 'sleep') ?? null;
  const following = blocks.filter((b) => b.state === 'scheduled' && b.scheduled_at != null && b.kind !== 'waste' && b.kind !== 'sleep').sort((a, b) => a.scheduled_at - b.scheduled_at);
  const next = following[0] ?? null;
  const clk = running && live ? blockClock(running, nowMs) : null;
  const over = !!clk && clk.overMs > 0;
  const blockTone = running ? blockColor(running.color) : C.muted;
  const accent = over ? C.playhead : blockTone;
  const heroH = Math.max(170, Math.min(height * 0.58, 460));
  const clockPx = Math.round(Math.max(56, Math.min((width - 40) / ((over ? 6 : 5) * 0.62), heroH * 0.5)));
  const namePx = Math.round(Math.max(24, Math.min(heroH * 0.13, 54)));

  const L = lifeView();
  const b = running || tl.active;
  const fromPins = !!(b && b.task_ids && b.task_ids.length);
  const plateMode = L.tab === 'plate';
  let tasks: any[];
  if (plateMode) tasks = L.tasks.filter(matchesPlate);
  else if (fromPins) { const byId: Record<string, any> = {}; for (const t of L.tasks) byId[t.id] = t; tasks = b.task_ids.map((id: string) => byId[id]).filter(Boolean); }
  else tasks = projectSlugsFor(workstation).length ? L.tasks.filter((t: any) => matchesW(t, workstation)) : L.tasks.filter(matchesPlate);
  tasks = tasks.filter((t) => t.status !== 'cancelled');
  tasks = tasks.filter((t) => t.status !== 'done').concat(tasks.filter((t) => t.status === 'done'));

  // a running task is a strip on top, not a row; the moment its run ends it is a row again
  const listTasks = tasks.filter((t) => !runs.some((r) => String(r.task_id) === String(t.id)));
  const stripsMax = Math.max(26, (height - heroH) * 0.5);
  const stripsH = runStripsHeight(runs.length, stripsMax);
  const opsMode = L.tab === 'ops';
  const rows: any[] = opsMode ? L.openAgentOps.map((op: any) => ({ rowType: 'op', id: 'op-' + op.id, op })) : StoryRows.buildRows(listTasks, L.storiesById, L.storyOrder, L.groupOpts);
  const openCount = opsMode ? L.openAgentOps.length : listTasks.filter((t) => t.status !== 'done').length;
  const end = clk && clk.planEndMs != null ? new Date(clk.planEndMs) : null;
  const hhmm = end ? String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0') : '';
  const tile = running ? tileSvg(tilePng(Painter.iconFor(running)), width, heroH, 40, true) : null;

  return (
    <View onHoverChange={() => {}} style={{ width, height, backgroundColor: C.base, overflow: 'hidden' }}>
      {/* running block, huge */}
      <View style={{ width, height: heroH, overflow: 'hidden', backgroundColor: withAlpha(accent, running ? 0.2 : 0.04), justifyContent: 'center' }}>
        {tile ? <Image src={tile} width={width} height={heroH} fit="fill" style={{ position: 'absolute', left: 0, top: 0, opacity: 0.3 }} /> : null}
        {running ? <View style={{ position: 'absolute', left: 0, top: 0, width, height: heroH, backgroundGradient: { angleDeg: 180, stops: [{ offset: 0, color: rgba(C.base, 0.1) }, { offset: 0.55, color: rgba(C.base, 0.45) }, { offset: 1, color: rgba(C.base, 0.75) }] } } as any} /> : null}
        {running ? <View style={{ position: 'absolute', left: 0, top: 0, width: 8, height: heroH, backgroundColor: accent }} /> : null}
        {running ? (
          <View style={{ marginLeft: 22, width: width - 34, marginTop: -12, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Image src={pixel(Painter.iconFor(running))} width={namePx} height={namePx} />
              <View style={{ width: width - 34 - namePx - 12 }}>
                <OutlineText color={C.text} outline={C.base} size={namePx} weight={900} lines={1}>{running.label}</OutlineText>
              </View>
            </View>
            <OutlineText color={over ? C.playhead : blockTone} outline={C.base} size={clockPx} weight={900}>
              {!clk ? '' : (over ? '+' : '') + Duration.mmss(over ? clk.overMs / 1000 : clk.leftMs / 1000 + 0.999)}
            </OutlineText>
            <OutlineText color={over ? C.playhead : C.text} outline={C.base} size={Math.round(namePx * 0.5)} weight="bold">
              {!clk ? '' : (over ? 'OVER PLAN' : 'LEFT') + (hhmm ? '  ·  ends ' + hhmm : '')}
            </OutlineText>
          </View>
        ) : (
          <View style={{ alignItems: 'center', gap: 8 }}>
            <T color={C.subtext} family={F.mono} size={namePx} weight={900}>nothing running</T>
            {next ? <T color={C.text} family={F.mono} size={Math.round(namePx * 0.6)} weight="bold">{'next ' + next.label + ' at ' + Painter.fmt(next.scheduled_at)}</T> : null}
          </View>
        )}
        {clk ? (
          <View style={{ position: 'absolute', left: 0, bottom: 0, width, height: 12, backgroundColor: withAlpha(C.text, 0.1) }}>
            <View style={{ width: width * (clk.progress ?? 0), height: 12, backgroundColor: accent }} />
          </View>
        ) : null}
      </View>
      {/* running tasks: a small table under the banner */}
      {stripsH ? <View style={{ marginLeft: 8, marginTop: 6 }}><RunStrips width={width - 16} maxHeight={stripsMax} live={live} /></View> : null}
      {/* plate mode: the add field, above the list */}
      {plateMode ? <View style={{ marginLeft: 8, marginTop: 6 }}><PlateAdd width={width - 16} output={output} /></View> : null}
      {/* the block's tasks, one line each */}
      <View style={{ flex: 1, marginTop: 4 }}>
        <ScrollView style={{ flex: 1 }}>
          <View style={{ height: 26, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Tip text={opsMode ? "Jilad's own open ops items (agent tasks), apart from yours" : plateMode ? 'Everything on your plate. ▶ starts a task; start as many as you want.' : fromPins ? 'Open tasks pinned to this block. ▶ starts a task; start as many as you want.' : 'Open tasks of the main workstation (nothing is pinned to this block). ▶ starts a task; start as many as you want.'}>
                <T color={C.muted} family={F.mono} size={10} weight="bold" style={{ letterSpacing: 1 }}>{(opsMode ? 'JILAD OPS' : plateMode ? 'PLATE' : runs.length ? 'OTHER TASKS' : fromPins ? 'BLOCK TASKS' : 'TASKS') + '  ' + openCount}</T>
              </Tip>
            </View>
            <View style={{ flexDirection: 'row', gap: 4, marginRight: 12 }}>
              {!opsMode ? <MiniToggle label="P" on={L.groupByProject} tip={L.groupByProject ? 'Grouped by project (click to stop)' : 'Group tasks by project'} onPress={() => setGroupByProject(!L.groupByProject)} /> : null}
              {!opsMode ? <MiniToggle label="S" on={L.groupByStory} tip={L.groupByStory ? 'Grouped by story (click to stop)' : 'Group tasks by story'} onPress={() => setGroupByStory(!L.groupByStory)} /> : null}
              <MiniToggle icon="plate.svg" on={plateMode} dot={L.tasks.filter(matchesPlate).length > 0 && !plateMode} tip={plateMode ? "Back to the block's tasks" : 'Your plate: see it, add tasks to it'} onPress={() => setTaskPanelTab(plateMode ? 'work' : 'plate')} />
              <MiniToggle icon="bot.svg" on={opsMode} dot={L.openAgentOps.length > 0 && !opsMode} tip={opsMode ? 'Back to your tasks' : "Jilad's ops (agent tasks), apart from yours"} onPress={() => setTaskPanelTab(opsMode ? 'work' : 'ops')} />
            </View>
          </View>
          <View>
            {rows.map((r: any) => <TaskRow key={r.id} row={r} live={live} width={width} />)}
          </View>
        </ScrollView>
        {rows.length === 0 ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <T color={C.subtext} family={F.mono} size={12}>{opsMode ? 'no open ops' : plateMode ? 'nothing on your plate' : 'no tasks for this block'}</T>
          </View>
        ) : null}
      </View>
    </View>
  );
}
