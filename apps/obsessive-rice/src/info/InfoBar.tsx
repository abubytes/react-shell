// InfoBar.qml: the 1fr strip's panel. Left column: active timeblock, day grid
// (HourBars hourCols), task list; right: WorkstationsStrip; below: the prompt-duck
// strip and the info-workspace nav. Layout heights follow InfoBar.qml exactly.
import { join } from 'node:path';
import { Image, Pressable, ScrollView, Surface, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, blockColor, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { iconsPath, machineGet, shellPath, statePath } from '../rice/env.ts';
import { jsonFile, act } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { dispatchLua, hypr } from '../rice/hypr.ts';
import { timeline, blockClock } from '../rice/timeline.ts';
import { clock, slotsFile, workstationForWorkspace, workstationsFile, policyFile, workspaceAllowed, monitorNameForRole, type Workstation } from '../rice/services.ts';
import { HourBars, Duration } from './HourBars.tsx';

const StoryRows = loadQmlJs<any>(`${shellPath}/services/storyRows.js`);
const layoutFile = jsonFile(join(statePath, 'infobar.json'), { timeblock: 'compact', show_timeline: false, timeline_height: 180, show_tasks: true });
const lifeFile = jsonFile(join(statePath, 'runtime/life.json'), { tasks: [] as any[], agent_ops: [] as any[] });
const storyOrder = jsonFile(join(statePath, 'story-order.json'), { task_tab: '' });
const duckFile = jsonFile(join(statePath, 'prompt-duck.json'), { enabled: true, percent: null as number | null });
const infoWsFile = jsonFile(join(statePath, 'info-workspaces.json'), { workspaces: [] as any[] });

// ── ActiveTimeblock.qml (block running) ─────────────────────────────────────
function ActiveTimeblock({ showTimer }: { showTimer: boolean }) {
  const tl = useStore(timeline);
  // QML redraws this row per second only for the visible timer; with the timer
  // hidden (timeline shown) its progress follows Timeline.nowMs, which moves per minute.
  useStore(clock, (s) => (showTimer ? s.now.getTime() : 0));
  const b = tl.active;
  if (!b) {
    return (
      <View style={{ height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tl.asleep ? C.blue : C.red }} />
        <T color={C.subtext} family={F.mono} size={F.base} weight="medium">{tl.asleep ? 'sleeping' : 'waste'}</T>
        <T color={tl.asleep ? C.blue : tl.currentWasteMins >= 30 ? C.red : C.muted} family={F.mono} size={F.small}>
          {tl.currentWasteStartMs >= 0 ? Duration.mmss((Date.now() - tl.currentWasteStartMs) / 1000) : 'no block running'}
        </T>
      </View>
    );
  }
  const clk = blockClock(b, showTimer ? Date.now() : tl.nowMs);
  const bleeding = clk.overMs > 0;
  const colour = blockColor(b.color);
  const accent = bleeding ? C.playhead : colour;
  const progress = clk.progress ?? 0;
  return (
    <View style={{ height: 34, flexDirection: 'row' }}>
      <View style={{ width: 4, height: 34, backgroundColor: accent }} />
      <View style={{ flex: 1, height: 34, backgroundColor: withAlpha(accent, 0.08), flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 8, gap: 8, overflow: 'hidden' }}>
        <View style={{ maxWidth: 220 }}>
          <T color={C.text} family={F.mono} size={F.base} weight="bold" lines={1}>{b.label}</T>
        </View>
        <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 3, backgroundColor: withAlpha(accent, 0.22), justifyContent: 'center' }}>
          <T color={C.text} family={F.mono} size={F.small} weight="medium">{b.kind}</T>
        </View>
        {b.unescapable ? <T color={C.red} family={F.mono} size={F.small} weight="medium">forced</T> : null}
        {b.end_rule && b.end_rule !== 'free' ? <T color={C.muted} family={F.mono} size={F.small}>{b.end_rule === 'locked' ? 'locked' : 'early end = emergency'}</T> : null}
        {b.end_rule === 'free' && b.kind === 'break' ? <ActionPill label="end" symbol="■" accent={C.teal} onPress={() => act('timeline end block', ['node', join(shellPath, '..', 'scripts/timeline/timeline.mjs'), 'end', b.id, 'done'])} /> : null}
        {(b.actions || []).map((a: any) => (
          <ActionPill key={a.id || a.label} label={a.label || a.id || 'start'} symbol={a.symbol || '▶'} accent={C.blue} onPress={() => console.log('[dry] action', a.id)} />
        ))}
        <View style={{ flex: 1 }} />
        {showTimer ? <T color={accent} family={F.mono} size={F.base} weight="bold">{bleeding ? '+' + Duration.mmss(clk.overMs / 1000) : Duration.mmss(Math.ceil(clk.leftMs / 1000))}</T> : null}
      </View>
      <View style={{ position: 'absolute', left: 4, right: 0, bottom: 0, height: 4, overflow: 'hidden' }}>
        <View style={{ width: `${Math.min(progress, 1) * 100}%`, height: 4, backgroundColor: colour }} />
      </View>
    </View>
  );
}
function ActionPill({ label, symbol, accent, onPress }: { label: string; symbol: string; accent: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ height: 20, paddingHorizontal: 8, borderRadius: 4, borderWidth: 1, borderColor: accent, backgroundColor: withAlpha(accent, 0.14), flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <T color={accent} family={F.mono} size={F.small} weight="bold">{symbol}</T>
      <T color={accent} family={F.mono} size={F.small} weight="bold">{label}</T>
    </Pressable>
  );
}

// ── TaskList.qml (plate / work tab, task rows) ──────────────────────────────
const statusColor = (s: string) =>
  ({ 'in progress': C.blue, todo: C.yellow, done: C.green, blocked: C.red, backlog: C.mauve } as Record<string, string>)[String(s || '').trim().toLowerCase()] ?? C.subtext;
function ToolIcon({ icon, active, muted, dot }: { icon: string; active?: boolean; muted?: boolean; dot?: boolean }) {
  return (
    <Pressable style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? C.overlay : 'transparent' }} className="hover:bg-[#313244]">
      <TintIcon src={`${iconsPath}${icon}`} color={muted ? C.muted : active ? C.accent : C.subtext} size={20} />
      {dot ? <View style={{ position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent }} /> : null}
    </Pressable>
  );
}
function GlyphBtn({ g, color, onPress }: { g: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ width: S.icon + S.padding, height: S.icon + S.padding, alignItems: 'center', justifyContent: 'center' }} className="hover:bg-[#313244]">
      <T color={color} family={F.mono} size={F.small}>{g}</T>
    </Pressable>
  );
}
function TaskList({ width, height }: { width: number; height: number }) {
  const life = useStore(lifeFile, (s) => s.data);
  const tab = useStore(storyOrder, (s) => s.data.task_tab);
  const active = useStore(timeline, (s) => s.active);
  const pins: string[] = active?.task_ids?.filter(Boolean) ?? [];
  const plate = (t: any) => (t?.project_ids ?? []).length === 0 || (t?.project_slugs ?? []).map((x: string) => String(x).toLowerCase()).includes('plate');
  // Only the plate view (the one on screen) is ported; other tabs fall back to it.
  const rows: any[] = pins.length ? StoryRows.buildFlatTaskRows(life.tasks.filter((t: any) => pins.includes(t.id))) : StoryRows.buildFlatTaskRows(life.tasks.filter(plate));
  const label = pins.length ? 'BLOCK' : 'PLATE';
  const setStatus = (id: string, status: string) =>
    act(`task ${status}`, ['python3', join(shellPath, '..', 'scripts/life/shell_write.py'), 'task-status', id, status]);
  const plateTab = tab === 'plate' || tab === '' || true;
  return (
    <View style={{ width, height, paddingHorizontal: 4, paddingTop: 4, gap: 2 }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, paddingLeft: 2 }}>
          <T color={C.muted} family={F.mono} size={F.small} weight="bold" style={{ letterSpacing: 2 }}>{label}</T>
        </View>
        <ToolIcon icon="workstation.svg" />
        <ToolIcon icon="apps.svg" />
        <ToolIcon icon="plate.svg" active={plateTab} />
        <ToolIcon icon="bot.svg" dot={(life.agent_ops || []).some((o: any) => !/done|cancel/i.test(String(o.status)))} />
        <ToolIcon icon="arrow-clockwise.svg" />
      </View>
      <ScrollView style={{ width: width - 8, height: height - 38 }}>
        {rows.map((r) => {
          const t = r.task;
          const meta = [t.status || 'no status', t.rank == null || t.rank === '' || !Number.isFinite(Number(t.rank)) ? 'no rank' : 'rank ' + Number(t.rank), t.planned_date || t.due_date || ''].filter(Boolean).join('  ');
          return (
            <View key={r.id} style={{ height: 35, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 3, height: 27, backgroundColor: statusColor(t.status) }} />
              <View style={{ flex: 1, gap: 1 }}>
                <T color={C.text} family={F.mono} size={F.base} lines={1}>{t.title || ''}</T>
                <T color={C.subtext} family={F.mono} size={F.small} lines={1}>{meta}</T>
              </View>
              <GlyphBtn g=">" color={C.blue} onPress={() => setStatus(t.id, 'in progress')} />
              <GlyphBtn g="-" color={C.yellow} onPress={() => setStatus(t.id, 'todo')} />
              <GlyphBtn g="✓" color={C.green} onPress={() => setStatus(t.id, 'done')} />
              <View style={{ width: 8 }} />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ── WorkstationsStrip.qml ───────────────────────────────────────────────────
function WorkstationsStrip({ height, activeId }: { height: number; activeId: string }) {
  const tl = useStore(timeline);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const slots = useStore(slotsFile, (s) => s.data);
  const policy = useStore(policyFile, (s) => s.data.policy);
  // Workstations.sortedList: slotted first by slot, then by activity.
  const slotOf = (id: string) => {
    const a = slots.assignments.find((x) => x.workstation_id === id);
    return a ? Number(a.slot) : null;
  };
  const sorted = list
    .map((w, i) => ({ w, i, slot: slotOf(w.id), act: Number(slots.activity_seconds?.[w.id] ?? 0) }))
    .sort((l, r) => (l.slot != null) !== (r.slot != null) ? (l.slot != null ? -1 : 1) : l.slot != null ? l.slot - r.slot! || l.i - r.i : r.act - l.act || l.i - r.i)
    .map((x) => x.w);
  const allowed = (w: Workstation) => {
    for (let i = 0; i < 10; i++) if (workspaceAllowed(policy, Number(w.decade) + i)) return true;
    return false;
  };
  

  // dayStats: waste today, its share of the waking day, last night's sleep, time awake.
  const awakeMs = tl.asleep || tl.lastWakeMs < 0 ? -1 : tl.nowMs - tl.lastWakeMs;
  const stats = [
    { v: Duration.mins(tl.wasteSinceWakeMins), c: C.red },
    { v: awakeMs > 0 ? String(Math.min(99, Math.round((tl.wasteSinceWakeMins * 60000) / awakeMs * 100))).padStart(2, '0') + '%' : '--%', c: C.red },
    { v: tl.lastSleptMins < 0 ? '--:--' : Duration.mins(tl.lastSleptMins), c: C.blue },
    { v: awakeMs < 0 ? '--:--' : Duration.mins(awakeMs / 60000), c: C.green },
  ];
  const sep = <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />;
  const W = S.infoBarStripWidth;
  return (
    <View style={{ width: W, height }}>
      <View style={{ height: 18, alignItems: 'center', justifyContent: 'center' }}>
        <TintIcon src={`${iconsPath}lock.svg`} color={C.subtext} size={12} />
        {sep}
      </View>
      <View style={{ height: 18, backgroundColor: C.blue }}>{sep}</View>
      {stats.map((s, i) => (
        <View key={i} style={{ height: 20, alignItems: 'center', justifyContent: 'center' }}>
          <T color={s.c} family={F.mono} size={11} weight="bold">{s.v}</T>
          {sep}
        </View>
      ))}
      <View style={{ height: 26, alignItems: 'center', justifyContent: 'center' }}>
        <T color={C.muted} family={F.mono} size={11}>{'\uf0f3'}</T>
        {sep}
      </View>
      <View style={{ height: 22, alignItems: 'center', justifyContent: 'center' }}>
        <T color={C.muted} family={F.mono} size={11}>{'\uf0e0'}</T>
        {sep}
      </View>
      <ScrollView style={{ width: W, flex: 1 }}>
        {sorted.map((w) => {
          const on = w.id === activeId;
          const ok = allowed(w);
          const theme = w.theme?.color || C.accent;
          return (
            <Pressable
              key={w.id}
              onPress={() => ok && dispatchLua(`obs.focus_workstation("${w.id}", "${(w.label || w.id).replace(/"/g, '\\"')}")`)}
              style={{ width: W, height: W, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: !ok ? 'rgba(0,0,0,0.38)' : on ? (w.theme?.color ? withAlpha(theme, 0.35) : C.surface) : 'transparent', borderWidth: on || !ok ? 1 : 0, borderColor: !ok ? C.muted : theme }}
              className={ok && !on ? "hover:bg-[#313244]" : undefined}
            >
              <View style={{ width: W - 4, alignItems: 'center' }}>
                <T color={!ok ? C.muted : on ? C.text : C.subtext} family={F.mono} size={F.small} weight={on ? 'bold' : 'normal'} lines={1} style={{ opacity: ok ? 1 : 0.58 }}>{w.label || w.id}</T>
              </View>
              <T color={ok ? C.subtext : C.muted} family={F.mono} size={9}>—</T>
              {sep}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ── RecordingStrip.qml (idle: the prompt-duck chip) ─────────────────────────
function RecordingStrip() {
  const d = useStore(duckFile, (s) => s.data);
  const on = d.enabled !== false;
  const fallback = Number(machineGet('PROMPT_DUCK_PERCENT', '30')) || 30;
  const pct = d.percent == null || !Number.isFinite(Number(d.percent)) ? fallback : Math.max(10, Math.min(90, Number(d.percent)));
  return (
    <View style={{ height: 26, flexDirection: 'row', alignItems: 'center' }}>
      <Pressable
        onPress={() => act('prompt duck toggle', ['true'])}
        style={{ marginLeft: 6, height: 18, paddingHorizontal: 5, borderRadius: 4, borderWidth: 1, borderColor: on ? C.accent : C.overlay, backgroundColor: on ? withAlpha(C.accent, 0.2) : 'transparent', flexDirection: 'row', alignItems: 'center', gap: 3 }}
      >
        <T color={on ? C.accent : C.subtext} family="Material Symbols Rounded" size={14}>{on ? 'volume_down' : 'volume_up'}</T>
        <T color={on ? C.accent : C.subtext} family={F.mono} size={10} weight="bold">{on ? `DUCK ${pct}%` : 'DUCK OFF'}</T>
      </Pressable>
    </View>
  );
}

// ── InfoWorkspaceNav.qml ────────────────────────────────────────────────────
function InfoWorkspaceNav({ output, width }: { output: string; width: number }) {
  const items = useStore(infoWsFile, (s) => s.data.workspaces).filter((i: any) => Number.isInteger(Number(i.workspace)) && Number(i.workspace) > 0);
  const activeWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === output)?.activeWorkspace ?? 0);
  const n = Math.max(items.length, 1);
  return (
    <View style={{ width, height: S.infoWorkspaceNavHeight }}>
      <View style={{ height: 1, backgroundColor: C.overlay }} />
      <View style={{ flexDirection: 'row', height: S.infoWorkspaceNavHeight - 1 }}>
        {items.map((it: any) => {
          const ws = Number(it.workspace);
          const on = ws === activeWs;
          const raw = String(it.image || it.icon || '');
          const src = raw === '' ? '' : raw.startsWith('/') || raw.includes(':') ? raw : iconsPath + raw;
          return (
            <Pressable key={ws} onPress={() => dispatchLua(`obs.focus_workspace(${ws}, "info sidebar")`)} style={{ width: width / n, height: S.infoWorkspaceNavHeight - 1, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.text : 'transparent' }} className={on ? undefined : "hover:bg-[#181825]"}>
              {src ? (it.image ? <Image src={src} width={S.icon} height={S.icon} /> : <TintIcon src={src} color={on ? C.base : C.subtext} size={S.icon} />) : (
                <T color={on ? C.base : C.subtext} family={F.mono} size={F.large} weight={on ? 'bold' : 'normal'}>{String(((ws % 10) + 10) % 10)}</T>
              )}
              {!on ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const BOTTOM = process.env.RICE_PORT_INFO_BOTTOM === '1';

export function InfoBar({ output, width, screenHeight }: { output: string; width: number; screenHeight: number }) {
  const lay = useStore(layoutFile, (s) => s.data);
  const roles = useStore(workstationsFile, (s) => s.data.monitors);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const mainName = monitorNameForRole(roles, 'main');
  const mainWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === mainName)?.activeWorkspace ?? 0);
  const mainW = workstationForWorkspace(list, mainWs);
  const H = Math.round(screenHeight * 0.5 + S.infoWorkspaceNavHeight);
  const mainPane = H - 26 - S.infoWorkspaceNavHeight;
  const leftW = width - S.infoBarStripWidth - 1;
  const showTimeblock = lay.timeblock !== 'hidden';
  const showTimeline = !!lay.show_timeline;
  const showTasks = lay.show_tasks !== false;
  const tbH = showTimeblock ? 34 : 0;
  const sepCount = (showTimeblock ? 1 : 0) + (showTimeline ? 1 : 0) + (showTasks && showTimeline ? 1 : 0);
  const rest = Math.max(0, mainPane - tbH - sepCount);
  const tlH = !showTimeline ? 0 : !showTasks ? rest : Math.max(0, Math.min(Math.max(120, lay.timeline_height || 180), rest - 96));
  const tasksH = !showTasks ? 0 : showTimeline ? Math.max(0, rest - tlH) : rest;
  const sep = <View style={{ width: leftW, height: 1, backgroundColor: C.overlay }} />;
  return (
    // RICE_PORT_INFO_BOTTOM=1 parks the panel at the screen bottom (no exclusive zone) so the
    // headless comparison can show it whole under the real InfoBar; normal runs anchor top.
    <Surface namespace="obsessive-rice-infobar" output={output} layer={BOTTOM ? 'overlay' : 'top'} anchor={[BOTTOM ? 'bottom' : 'top', 'left', 'right']} height={H} exclusiveZone={BOTTOM ? 0 : H}>
      <View style={{ width, height: H, backgroundColor: C.base }}>
        <View style={{ flexDirection: 'row', height: mainPane }}>
          <View style={{ width: leftW, height: mainPane }}>
            {showTimeblock ? <ActiveTimeblock showTimer={!showTimeline} /> : null}
            {showTimeblock ? sep : null}
            {showTimeline ? <HourBars width={leftW} height={tlH} /> : null}
            {showTimeline && showTasks ? sep : null}
            {showTasks ? <TaskList width={leftW} height={tasksH} /> : null}
          </View>
          <View style={{ width: 1, height: mainPane, backgroundColor: C.overlay }} />
          <WorkstationsStrip height={mainPane} activeId={mainW?.id ?? ''} />
        </View>
        <RecordingStrip />
        <InfoWorkspaceNav output={output} width={width} />
      </View>
    </Surface>
  );
}
