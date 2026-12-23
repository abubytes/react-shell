// infoBar/FocusView.qml: Focus covers the hour bars with the CURRENT block only: the
// original hyper-focus banner (tiled icon, name, panel-wide countdown, progress), the
// main-focus run strip, and the block's tasks one line each (long titles marquee on
// hover). Owner (2026-12-17): compact rows, ▶ ✓ ✗ buttons explained in tooltips, PB
// only as a tiny hint. Strategy: presents rice/focus.ts (focusMachine.js) and sends
// it events; it owns no focus state.
import { useEffect, useState } from 'react';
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
import { focusCan, focusFile, focusSend, focusStats, fmtRun, sessionOf } from '../rice/focus.ts';
import { attemptsFor, lifeView, pendingFile, setGroupByProject, setGroupByStory, setTaskPanelTab } from '../rice/life.ts';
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

function GlyphButton({ glyph, tone, tip, size = 28, onPress, hidden }: { glyph: string; tone: string; tip: string; size?: number; onPress: () => void; hidden?: boolean }) {
  const [hov, setHov] = useState(false);
  const btn = (
    <Pressable disabled={hidden} onPress={onPress} onHoverChange={setHov} style={{ width: size, height: size, borderRadius: 5, borderWidth: 1, borderColor: withAlpha(tone, 0.7), backgroundColor: withAlpha(tone, hov ? 0.3 : 0.12), alignItems: 'center', justifyContent: 'center', opacity: hidden ? 0 : 1 }}>
      <T color={tone} family={F.mono} size={Math.round(size * 0.5)} weight={900}>{glyph}</T>
    </Pressable>
  );
  return tip && !hidden ? <Tip text={tip}>{btn}</Tip> : btn;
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

function TaskRow({ row, canPromote, onPromote, live }: { row: any; canPromote: boolean; onPromote: (t: any) => void; live: boolean }) {
  const [hov, setHov] = useState(false);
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
  const canStart = kind === 'task' && !isDone && canPromote;
  const bg = hov ? C.overlay : withAlpha(C.text, 0.04);
  const hint = st && st.total && st.best_ms !== null ? 'PB ' + fmtRun(st.best_ms) : '';
  const attemptTip = () => {
    const list = attemptsFor(task.id).slice(-6).reverse();
    if (!list.length) return '';
    const lines = list.map((a: any) => { const d = new Date(a.started_at); return (a.outcome === 'done' ? '✓ ' : '✗ ') + fmtRun(a.duration_ms) + '  ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
    return 'Attempts: ' + st.fails + ' failed, ' + st.wins + ' done' + (st.best_ms !== null ? ', best ' + fmtRun(st.best_ms) : '') + '\n' + lines.join('\n');
  };
  return (
    <View onHoverChange={setHov} style={{ height: 28, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ position: 'absolute', left: 8, right: 8, top: 0, bottom: 0, borderRadius: 4, backgroundColor: bg }} />
      <View style={{ marginLeft: 18 }}>
        <Tip text={'Status: ' + (s || 'no status')}>
          <T color={isDone ? C.green : prog ? C.yellow : s === 'blocked' ? C.red : C.subtext} family={F.mono} size={12} weight="bold">{isDone ? '✓' : prog ? '◐' : s === 'blocked' ? '■' : '○'}</T>
        </Tip>
      </View>
      <View style={{ flex: 1, marginLeft: 8, marginRight: hint ? 8 : 4, flexDirection: 'row' }}>
        <Marquee text={task.title || ''} color={isDone ? C.muted : C.text} size={12} family={F.mono} weight="bold" strike={isDone} scroll={hov && live && !isDone} fadeColor={tint(C.base, hov ? C.overlay : C.text, hov ? 1 : 0.04)} />
      </View>
      {hint ? <View style={{ marginRight: 8 }}><Tip text={attemptTip()}><T color={C.muted} family={F.mono} size={10}>{hint}</T></Tip></View> : null}
      <View style={{ marginRight: 13 }}>
        <GlyphButton size={22} hidden={!canStart} glyph="▶" tone={C.green} tip="Main focus: make this the one task and start its timer" onPress={() => onPromote(task)} />
      </View>
    </View>
  );
}

export function FocusView({ width, height, workstation, live = true }: { width: number; height: number; workstation: Workstation | null; live?: boolean }) {
  const tl = useStore(timeline);
  const nowMs = useStore(clock, (s) => (live ? s.now.getTime() : 0)) || Date.now();
  const fsData = useStore(focusFile, (s) => s.data);
  useStore(lifeFile, (s) => s.data);
  useStore(pendingFile, (s) => s.data);
  useStore(storyOrder, (s) => s.data);
  const session = sessionOf(fsData);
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
  let tasks: any[];
  if (fromPins) { const byId: Record<string, any> = {}; for (const t of L.tasks) byId[t.id] = t; tasks = b.task_ids.map((id: string) => byId[id]).filter(Boolean); }
  else tasks = projectSlugsFor(workstation).length ? L.tasks.filter((t: any) => matchesW(t, workstation)) : L.tasks.filter(matchesPlate);
  tasks = tasks.filter((t) => t.status !== 'cancelled');
  tasks = tasks.filter((t) => t.status !== 'done').concat(tasks.filter((t) => t.status === 'done'));

  const run = session.run, result = session.result;
  const showStrip = session.state === 'running' || !!result;
  const runTaskId = run ? run.task_id : result ? result.attempt.task_id : '';
  const runTitle = run ? run.title : result ? result.attempt.task_title : '';
  const runStats = runTaskId ? focusStats(runTaskId) : null;
  const listTasks = tasks.filter((t) => t.id !== runTaskId);
  // user intent (owner: CPU) -> the run clock repaints once per second, only during a run.
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    if (session.state !== 'running' || !live) return;
    let t: ReturnType<typeof setTimeout>;
    const step = () => { const now = Date.now(); setTick(now); const start = run ? run.started_ms : now; t = setTimeout(step, Math.max(200, 1000 - ((now - start) % 1000) + 5)); };
    step();
    return () => clearTimeout(t);
  }, [session.state, live, run?.started_ms]);
  const elapsedMs = run ? Math.max(0, tick - run.started_ms) : result ? result.attempt.duration_ms : 0;
  const runTone = result
    ? (result.attempt.outcome === 'done' ? (result.pb ? C.yellow : C.green) : C.red)
    : runStats && runStats.best_ms !== null && elapsedMs > runStats.best_ms ? C.red : C.green;
  const [stripHov, setStripHov] = useState(false);

  const opsMode = L.tab === 'ops';
  const rows: any[] = opsMode ? L.openAgentOps.map((op: any) => ({ rowType: 'op', id: 'op-' + op.id, op })) : StoryRows.buildRows(listTasks, L.storiesById, L.storyOrder, L.groupOpts);
  const openCount = opsMode ? L.openAgentOps.length : listTasks.filter((t) => t.status !== 'done').length;
  const canPromote = focusCan('PROMOTE');
  const end = clk && clk.planEndMs != null ? new Date(clk.planEndMs) : null;
  const hhmm = end ? String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0') : '';
  const tile = running ? tileSvg(tilePng(Painter.iconFor(running)), width, heroH) : null;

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
      {/* main focus: one compact strip under the banner */}
      {showStrip ? (
        <View onHoverChange={setStripHov} style={{ marginLeft: 8, marginTop: 6, width: width - 16, height: 52, borderRadius: 6, borderWidth: 1, borderColor: withAlpha(runTone, 0.55), backgroundColor: withAlpha(runTone, 0.1), flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ marginLeft: 12 }}>
            <Tip text={result ? (result.attempt.outcome === 'done' ? (result.pb ? 'Done: new personal best' : 'Done') : 'Failed: attempt logged') + (result.prev_best_ms !== null ? ' (best before: ' + fmtRun(result.prev_best_ms) + ')' : '') : 'Main focus timer. Green: faster than your best so far. Red: slower than your best.'}>
              <T color={runTone} family={F.mono} size={30} weight={900}>{fmtRun(elapsedMs)}</T>
            </Tip>
          </View>
          <View style={{ flex: 1, marginLeft: 12, flexDirection: 'row' }}>
            <Marquee text={runTitle || ''} color={C.text} size={13} family={F.mono} weight="bold" scroll={stripHov && live} fadeColor={tint(C.base, runTone, 0.1)} />
          </View>
          {(() => {
            const t = result ? (result.attempt.outcome === 'done' ? (result.pb ? 'PB!' : 'done') : 'failed') : runStats && runStats.best_ms !== null ? 'PB ' + fmtRun(runStats.best_ms) : '';
            return t ? <View style={{ marginLeft: 8, marginRight: 10 }}><T color={result ? runTone : C.muted} family={F.mono} size={10} weight="bold">{t}</T></View> : <View style={{ width: 10 }} />;
          })()}
          <View style={{ flexDirection: 'row', gap: 6, marginRight: 10 }}>
            {/* user intent (owner) -> no tooltips on ✓ / ✗; every other icon keeps one */}
            {session.state === 'running' ? <GlyphButton glyph="✓" tone={C.green} tip="" onPress={() => focusSend('DONE')} /> : null}
            {session.state === 'running' ? <GlyphButton glyph="✗" tone={C.red} tip="" onPress={() => focusSend('FAIL')} /> : null}
            {result ? <GlyphButton glyph="↩" tone={C.subtext} tip="Back to the tasks (happens by itself after a few seconds)" onPress={() => focusSend('DISMISS')} /> : null}
          </View>
        </View>
      ) : null}
      {/* the block's tasks, one line each */}
      <View style={{ flex: 1, marginTop: 4 }}>
        <ScrollView style={{ flex: 1 }}>
          <View style={{ height: 26, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Tip text={opsMode ? "Jilad's own open ops items (agent tasks), apart from yours" : fromPins ? 'Open tasks pinned to this block. ▶ makes one the main focus.' : 'Open tasks of the main workstation (nothing is pinned to this block). ▶ makes one the main focus.'}>
                <T color={C.muted} family={F.mono} size={10} weight="bold" style={{ letterSpacing: 1 }}>{(opsMode ? 'JILAD OPS' : showStrip ? 'OTHER TASKS' : fromPins ? 'BLOCK TASKS' : 'TASKS') + '  ' + openCount}</T>
              </Tip>
            </View>
            <View style={{ flexDirection: 'row', gap: 4, marginRight: 12 }}>
              {!opsMode ? <MiniToggle label="P" on={L.groupByProject} tip={L.groupByProject ? 'Grouped by project (click to stop)' : 'Group tasks by project'} onPress={() => setGroupByProject(!L.groupByProject)} /> : null}
              {!opsMode ? <MiniToggle label="S" on={L.groupByStory} tip={L.groupByStory ? 'Grouped by story (click to stop)' : 'Group tasks by story'} onPress={() => setGroupByStory(!L.groupByStory)} /> : null}
              <MiniToggle icon="bot.svg" on={opsMode} dot={L.openAgentOps.length > 0 && !opsMode} tip={opsMode ? 'Back to your tasks' : "Jilad's ops (agent tasks), apart from yours"} onPress={() => setTaskPanelTab(opsMode ? 'work' : 'ops')} />
            </View>
          </View>
          <View style={{ gap: 2 }}>
            {rows.map((r: any) => (
              <TaskRow key={r.id} row={r} live={live} canPromote={canPromote} onPromote={(t) => focusSend('PROMOTE', { task_id: t.id, title: t.title, block_id: running ? running.id : null })} />
            ))}
          </View>
        </ScrollView>
        {rows.length === 0 ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <T color={C.subtext} family={F.mono} size={12}>{opsMode ? 'no open ops' : 'no tasks for this block'}</T>
          </View>
        ) : null}
      </View>
    </View>
  );
}
