// TaskList.qml: the side panel's task list with its four tabs (work, slots,
// plate, Jilad's ops), the P/S grouping toggles, collapse-all, slot index and
// every row kind (slot, plate, pin, project, story, ungrouped, op, task).
// Rows are built by his own services/storyRows.js, fed the way Life.qml feeds it.
import { join } from 'node:path';
import { useState } from 'react';
import { Image, Pressable, View } from '@react-shell/core';
import { createStore, every, useStore } from '@react-shell/services';
import { C, F, S } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { ListBox } from '../ui/ListBox.tsx';
import { iconsPath, shellPath, statePath } from '../rice/env.ts';
import { act, jsonFile, patchJson, runCmd } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { v4sort } from '../rice/v4sort.ts';
import { timeline } from '../rice/timeline.ts';
import { slotsFile, workstationsFile, type Workstation } from '../rice/services.ts';
import { Hover, SideAnchor } from '../ui/HoverPopup.tsx';
import type { LayoutRect } from '@react-shell/core';
import { TaskDetailPopover } from './TaskDetailPopover.tsx';
import { PlateAdd } from './PlateAdd.tsx';
import { ActionCell } from './ActionCell.tsx';
import { plateNative, setOnPlate, setTaskStatus } from '../rice/life.ts';
import { focusFile, focusFlashes, focusRuns, focusStart, flashColor, flashText } from '../rice/focus.ts';
import { RunStrips, runStripsHeight } from './RunStrips.tsx';

const StoryRows = loadQmlJs<any>(`${shellPath}/services/storyRows.js`);
export const lifeFile = jsonFile(join(statePath, 'runtime/life.json'), { tasks: [] as any[], agent_ops: [] as any[], stories: [] as any[], projects: [] as any[] });
// Life.qml: projection.py rewrites runtime/life.json from life.db at start and every
// 60 s (Config.lifeRefreshIntervalMs), and the reload button runs it now. Same here,
// running only while the list is on screen.
const lifePython = process.env.LIFE_PYTHON || 'python3';
const projection = [lifePython, join(shellPath, '..', 'scripts/life/projection.py'), '--out', join(statePath, 'runtime/life.json')];
let refreshing = false;
export const lifeBusy = createStore({ busy: false });
export async function refreshLife() {
  if (refreshing) return;
  refreshing = true;
  lifeBusy.set({ busy: true });
  await runCmd(projection, { timeoutMs: 60_000 });
  refreshing = false;
  lifeBusy.set({ busy: false });
}
const lifeRefresher = createStore({}, () => {
  void refreshLife();
  return every(() => void refreshLife(), 60_000);
}, 2000);
const pendingFile = jsonFile(join(statePath, 'runtime/life-pending.json'), { queue: [] as any[] });
const orderPath = join(statePath, 'story-order.json');
export const storyOrder = jsonFile(orderPath, {
  task_tab: 'work', order: [] as string[], collapsed: false, open_ids: [] as string[],
  collapsed_slots: [] as number[], folded_heads: [] as string[], group_project: false, group_story: true as boolean | undefined,
});
const OTHER_SLOT = 11;

// ── Life.qml helpers ─────────────────────────────────────────────────────────
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
export function projectSlugsFor(w: any): string[] {
  if (!w) return [];
  const links = w.integrations?.projects ?? w.integrations?.notion ?? {};
  const conf = links.project_slugs ?? links.projects ?? w.project_slugs ?? null;
  if (Array.isArray(conf)) return conf.map(norm).filter(Boolean);
  const one = norm(links.project_slug ?? w.project_slug ?? '');
  return one ? [one] : [];
}
export const matchesW = (t: any, w: any) => {
  const want = projectSlugsFor(w);
  return want.length > 0 && (t?.project_slugs ?? []).map(norm).some((s: string) => want.includes(s));
};
export const matchesPlate = (t: any) => !!t && ((t.project_ids ?? []).length === 0 || (t.project_slugs ?? []).map(norm).includes('plate'));
const normTab = (t: string) => (t === 'inbox' ? 'plate' : t === 'plate' || t === 'slots' || t === 'ops' ? t : 'work');
const unionSlugs = (ws: any[]) => [...new Set(ws.flatMap(projectSlugsFor))];

function slotEntriesOf(assignments: any[], list: Workstation[]) {
  const bySlot: Record<number, string> = {};
  for (const a of assignments || []) {
    const s = Number(a?.slot);
    if (Number.isFinite(s) && s >= 1 && s <= 10) bySlot[s] = a.workstation_id || '';
  }
  const out = [];
  for (let slot = 1; slot <= 10; slot++) {
    const id = bySlot[slot] || '';
    out.push({ slot, workstationId: id, workstation: list.find((w) => w.id === id) ?? null });
  }
  return out;
}

const statusColor = (s: string) =>
  ({ 'in progress': C.blue, todo: C.yellow, done: C.green, blocked: C.red, backlog: C.mauve } as Record<string, string>)[norm(s)] ?? C.subtext;
const rowHeight = (k: string) => (k === 'slot' ? 48 : ['plate', 'pin', 'story', 'ungrouped', 'project'].includes(k) ? 40 : 35);

// ── small widgets ────────────────────────────────────────────────────────────
function ToolIcon({ icon, active, muted, dot, hidden, onPress }: { icon: string; active?: boolean; muted?: boolean; dot?: boolean; hidden?: boolean; onPress?: () => void }) {
  // QML keeps hidden tools in place (opacity 0) so the row does not jump.
  if (hidden) return <View style={{ width: 32, height: 32 }} />;
  return (
    <Pressable onPress={onPress} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? C.overlay : 'transparent' }} className="hover:bg-[#313244]">
      <TintIcon src={`${iconsPath}${icon}`} color={muted ? C.muted : active ? C.accent : C.subtext} size={20} />
      {dot ? <View style={{ position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent }} /> : null}
    </Pressable>
  );
}
function LetterToggle({ letter, active, hidden, onPress }: { letter: string; active: boolean; hidden?: boolean; onPress: () => void }) {
  if (hidden) return <View style={{ width: 32, height: 32 }} />;
  return (
    <Pressable onPress={onPress} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }} className="hover:bg-[#313244]">
      <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: active ? C.accent : C.subtext, backgroundColor: active ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        <T color={active ? C.base : C.subtext} family={F.mono} size={F.small} weight="bold">{letter}</T>
      </View>
    </Pressable>
  );
}
function GlyphBtn({ g, color, onPress, top }: { g: string; color: string; onPress: () => void; top?: boolean }) {
  return (
    // top: the QML Row puts IconButtons at the row's top (title line), not centred
    <Pressable onPress={onPress} style={{ width: S.icon + S.padding, height: S.icon + S.padding, alignItems: 'center', justifyContent: 'center', alignSelf: top ? 'flex-start' : 'auto' }} className="hover:bg-[#313244]">
      <T color={color} family={F.mono} size={F.small}>{g}</T>
    </Pressable>
  );
}
const Line = ({ op = 1 }: { op?: number }) => <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay, opacity: op }} />;

// ── the panel ────────────────────────────────────────────────────────────────
export function TaskList({ width, height, workstation, mainOutput, output = '' }: { width: number; height: number; workstation: Workstation | null; mainOutput: string; output?: string }) {
  const [listRect, setListRect] = useState<LayoutRect | null>(null);
  useStore(lifeRefresher, () => 0);
  const busy = useStore(lifeBusy, (s) => s.busy);
  const life = useStore(lifeFile, (s) => s.data);
  const pending = useStore(pendingFile, (s) => s.data.queue);
  const ord = useStore(storyOrder, (s) => s.data);
  const active = useStore(timeline, (s) => s.active);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const assigns = useStore(slotsFile, (s) => s.data.assignments);
  const [jump, setJump] = useState<{ index: number; n: number } | null>(null);
  const [hovRow, setHovRow] = useState('');
  const runs: any[] = focusRuns(useStore(focusFile, (s) => s.data));
  useStore(focusFlashes, (s) => s.byTask);

  // Life.qml state
  const overrides: Record<string, string> = {};
  for (const e of pending || []) if (e && e.kind === 'task-status' && e.state !== 'failed') overrides[e.page_id] = e.value;
  const cached: any[] = life.tasks || [];
  const tasks = cached.map((t) => (overrides[t.id] ? { ...t, status: overrides[t.id] } : t));
  const storiesById: Record<string, any> = {};
  for (const s of life.stories || []) if (s?.id) storiesById[s.id] = s;
  const projects: any[] = life.projects || [];
  const projectsById: Record<string, any> = {};
  for (const p of projects) if (p?.id) projectsById[p.id] = p;
  const byStory = ord.group_story !== false;
  const opts = { byProject: !!ord.group_project, byStory, projectsById, projectOrder: projects.map((p) => p.id) };
  const order = ord.order ?? [];
  const collapseActive = !!ord.collapsed && byStory;
  const openIds = ord.open_ids ?? [];
  const shutSlots = ord.collapsed_slots ?? [];
  const folded = ord.folded_heads ?? [];
  const tab = normTab(ord.task_tab);
  const slotEntries = slotEntriesOf(assigns, list);
  const slotted = slotEntries.filter((e) => e.workstation).map((e) => e.workstation);
  // Life.qml sorts with V4's unstable sort; equal ranks come out in its order, not the file's
  const openOps = v4sort((life.agent_ops || []).filter((o: any) => o && o.status !== 'done'), (a: any, b: any) => (a.rank == null ? Infinity : +a.rank) - (b.rank == null ? Infinity : +b.rank));
  const plateCount = cached.filter(matchesPlate).length;
  const hasProject = projectSlugsFor(workstation).length > 0;

  const pins: string[] = (active?.task_ids ?? []).filter(Boolean);
  const opsTab = tab === 'ops';
  const slotsTab = tab === 'slots';
  const blockFocus = pins.length > 0 && !opsTab;
  const plateTab = !blockFocus && !slotsTab && !opsTab && (tab === 'plate' || !hasProject);
  const workTab = !plateTab && !slotsTab && !opsTab;
  const fold = (rows: any[]) => StoryRows.filterFoldedHeads(StoryRows.filterCollapsed(rows, collapseActive, openIds), folded);
  const plateRows = () => StoryRows.buildFlatTaskRows(cached.filter(matchesPlate));
  const otherRows = () => StoryRows.buildOtherProjectRows(tasks, unionSlugs(slotted), 'plate');

  let rows: any[];
  if (opsTab) rows = openOps.map((op: any) => ({ rowType: 'op', id: 'op-' + op.id, op }));
  else if (pins.length) rows = StoryRows.buildPinnedTaskRows(tasks, pins, storiesById, order, opts);
  else if (plateTab) rows = plateRows();
  else if (slotsTab) {
    const withSlugs = slotEntries.map((e) => ({ slot: e.slot, workstationId: e.workstationId, workstation: e.workstation, title: e.workstation ? e.workstation.label || e.workstation.id || '' : '', slugs: projectSlugsFor(e.workstation) }));
    const built = StoryRows.buildSlotRows(cached, storiesById, order, withSlugs, opts);
    const stories = StoryRows.filterCollapsed(StoryRows.filterCollapsedSlots(built, shutSlots), collapseActive, openIds);
    const filtered = stories.concat(StoryRows.filterCollapsedSlots(otherRows(), shutSlots));
    const plate = plateRows();
    rows = !plate.length
      ? StoryRows.filterFoldedHeads(filtered, folded)
      : StoryRows.filterFoldedHeads([{ rowType: 'plate', id: 'plate', title: 'Plate', openCount: plate.length, ungrouped: false, iconKind: 'none' }].concat(plate, filtered), folded);
  } else rows = workstation ? fold(StoryRows.buildRows(cached.filter((t) => matchesW(t, workstation)), storiesById, order, opts)) : [];

  const projectSlug = projectSlugsFor(workstation)[0] ?? '';
  const scopeLabel = opsTab ? 'JILAD' : blockFocus ? 'BLOCK' : plateTab ? 'PLATE' : slotsTab ? 'SLOTS' : projectSlug ? projectSlug.toUpperCase() : 'WORK';
  const projectTaskCount = blockFocus ? pins.length : plateTab ? plateCount : slotsTab
    ? StoryRows.uniqueTasksMatchingSlugs(cached, unionSlugs(slotted)).length
    : tasks.filter((t) => matchesW(t, workstation)).length;

  // slot index: counts per slot (the slacking station counts 0), "+" = unmapped projects
  const slotCounts: Record<number, number> = {};
  for (const e of slotEntries) slotCounts[e.slot] = norm(e.workstationId) === 'slacking' ? 0 : tasks.filter((t) => matchesW(t, e.workstation)).length;
  const otherOpen = otherRows();
  slotCounts[OTHER_SLOT] = otherOpen.length ? otherOpen[0].openCount : 0;
  const slotNums: number[] = [];
  for (let n = 1; n <= OTHER_SLOT; n++) if ((slotCounts[n] || 0) > 0) slotNums.push(n);

  const setOrd = (patch: Record<string, unknown>) => patchJson(orderPath, patch);
  const setTab = (t: string) => setOrd({ task_tab: normTab(t) });
  const toggleIn = (key: string, arr: any[], field: string) => setOrd({ [field]: arr.some((x) => String(x) === key) ? arr.filter((x) => String(x) !== key) : [...arr, key] });
  const storyModeRow = (r: any) => collapseActive && r && r.storyId !== undefined && (r.rowType === 'story' || r.rowType === 'ungrouped');
  const headFolded = (r: any) => (storyModeRow(r) ? !openIds.includes(r.storyId ? String(r.storyId) : 'ungrouped') : !!r?.folded);
  const toggleHead = (r: any) => {
    if (!r) return;
    if (storyModeRow(r)) {
      if (r.folded && r.foldKey) toggleIn(String(r.foldKey), folded, 'folded_heads');
      toggleIn(r.storyId ? String(r.storyId) : 'ungrouped', openIds, 'open_ids');
    } else if (r.foldKey) toggleIn(String(r.foldKey), folded, 'folded_heads');
  };
  const slotShut = (n: number) => shutSlots.some((x) => Number(x) === Number(n));
  const toggleSlot = (n: number) => setOrd({ collapsed_slots: slotShut(n) ? shutSlots.filter((x) => Number(x) !== Number(n)) : [...shutSlots.map(Number), Number(n)] });
  const jumpToSlot = (n: number) => {
    setOrd({ collapsed_slots: shutSlots.filter((x) => Number(x) !== Number(n)) });
    queueMicrotask(() => {
      const i = rows.findIndex((r) => r?.rowType === 'slot' && Number(r.slot) === Number(n));
      if (i >= 0) setJump((j) => ({ index: i, n: (j?.n ?? 0) + 1 }));
    });
  };
  // task status writes go to life.db through the batch writer: a real effect, so dry-run in tests
  const setStatus = (id: string, status: string) => setTaskStatus(id, status);
  const pendingPlate: Record<string, boolean> = {};
  for (const e of pending || []) if (e && e.kind === 'task-plate' && e.state !== 'failed') pendingPlate[e.page_id] = !!e.value;
  const startTask = (t: any) => focusStart(t);

  const listW = width - 8;
  const idxH = slotsTab && !blockFocus ? 24 : 0;
  const addH = plateTab ? 28 + 2 : 0;
  const runsMax = Math.max(26, (height - 36) * 0.6);
  const runsH = runStripsHeight(runs.length, runsMax);
  const stripsH = runsH ? runsH + 2 : 0;
  const bodyH = Math.max(0, height - 4 - 32 - 2 - (idxH ? idxH + 2 : 0) - addH - stripsH);
  const showEmpty = opsTab ? openOps.length === 0 : !slotsTab && !blockFocus && projectTaskCount === 0 && !busy;
  const emptyText = opsTab ? 'no open Jilad ops' : plateTab ? 'nothing on your plate' : slotsTab ? 'no tasks in slots' : 'no tasks for ' + projectSlug;

  const renderRow = (i: number) => {
    const r = rows[i];
    const kind = r?.rowType ?? '';
    const h = rowHeight(kind);
    const isHeader = kind === 'story' || kind === 'ungrouped' || kind === 'project';
    if (kind === 'plate' || kind === 'pin') {
      return (
        <Pressable onPress={() => kind === 'plate' && toggleHead(r)} style={{ width: listW, height: h, backgroundColor: C.surface, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8 }}>
          <T color={C.text} size={F.large} weight="semibold" style={{ letterSpacing: 1 }}>{kind === 'pin' ? 'BLOCK' : (r.folded ? '▸ ' : '') + 'PLATE'}</T>
          <T color={C.subtext} family={F.mono} size={F.base} weight="bold">{String(r.openCount ?? 0)}</T>
          <Line />
        </Pressable>
      );
    }
    if (kind === 'slot') {
      const shut = slotShut(r.slot);
      const name = r.label ? String(r.label) : String(r.title || '').replace(/^\d+\s+/, '');
      return (
        <Pressable onPress={() => toggleSlot(r.slot)} style={{ width: listW, height: h, backgroundColor: C.surface, flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 8, gap: 10 }}>
          <View style={{ width: 32, height: 32, borderWidth: 1, borderColor: shut ? C.muted : C.text, backgroundColor: shut ? 'transparent' : C.overlay, alignItems: 'center', justifyContent: 'center' }}>
            <T color={shut ? C.muted : C.text} family={F.mono} size={F.title} weight="bold">{r.glyph ? String(r.glyph) : Number.isFinite(Number(r.slot)) ? String(r.slot) : ''}</T>
          </View>
          <View style={{ flex: 1 }}>
            <T color={shut ? C.muted : C.text} size={F.large} weight="semibold" lines={1}>{`${name}  ${r.openCount ?? 0}`}</T>
          </View>
          <Line />
        </Pressable>
      );
    }
    if (isHeader) {
      const nested = kind !== 'project' && r.projectId !== undefined;
      const arrows = kind === 'story' && !ord.collapsed;
      const ik = r.iconKind || 'none';
      const title = r.title || (r.ungrouped ? 'Ungrouped' : 'Story');
      return (
        <Pressable onPress={() => toggleHead(r)} style={{ width: listW, height: h, flexDirection: 'row', alignItems: 'center', paddingLeft: nested ? 14 : 2, gap: 6 }}>
          <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
            {ik === 'file' && r.iconPath ? <Image src={r.iconPath} width={22} height={22} fit="cover" />
              : ik === 'emoji' && r.iconEmoji ? <T size={16}>{r.iconEmoji}</T>
              : (
                <View style={{ width: 22, height: 22, borderRadius: 4, backgroundColor: C.overlay, alignItems: 'center', justifyContent: 'center' }}>
                  <T color={C.accent} family={F.mono} size={F.base} weight="bold">{String(r.title || (r.ungrouped ? 'U' : 'S')).charAt(0) || '·'}</T>
                </View>
              )}
          </View>
          <View style={{ flex: 1 }}>
            <T color={kind === 'project' ? C.accent : C.text} size={F.large} weight="semibold" lines={1}>
              {(headFolded(r) ? '▸ ' : '') + (kind === 'project' ? title.toUpperCase() : title) + '  ' + (r.openCount ?? 0)}
            </T>
          </View>
          {/* ▲▼ reorder stories: a write to story-order.json via Life.moveStory (view state) */}
          {arrows ? <GlyphBtn g="▲" color={C.subtext} onPress={() => moveStory(r.id, -1)} /> : null}
          {arrows ? <GlyphBtn g="▼" color={C.subtext} onPress={() => moveStory(r.id, 1)} /> : null}
          {arrows ? <View style={{ width: 2 }} /> : null}
          <Line op={0.7} />
        </Pressable>
      );
    }
    if (kind === 'op') {
      const o = r.op;
      const meta = [String(o.status || '').replace('_', ' '), o.env || '', String(o.kind || '').replace(/_/g, ' '), o.rank != null ? 'rank ' + o.rank : ''].filter(Boolean).join('  ');
      return (
        <Pressable onPress={() => o.thread_link && act('open thread link', ['xdg-open', o.thread_link])} style={{ width: listW, height: h, flexDirection: 'row', alignItems: 'center', paddingLeft: 8, gap: 5 }}>
          <View style={{ width: 3, height: h - 10, backgroundColor: statusColor(String(o.status).replace('_', ' ')), opacity: 0.7 }} />
          <View style={{ flex: 1, gap: 1 }}>
            <T color={C.text} family={F.mono} size={F.base} lines={1}>{o.title || ''}</T>
            <T color={C.subtext} family={F.mono} size={F.small} lines={1}>{meta}</T>
          </View>
          {o.thread_link ? <T color={C.accent} family={F.mono} size={F.small}>thread ↗</T> : null}
          {o.thread_link ? <View style={{ width: 6 }} /> : null}
          <Line />
        </Pressable>
      );
    }
    if (kind === 'task') {
      const t = r.task;
      const missing = !!t.missing;
      const st = overrides[t.id] ?? t.status;
      const rank = t.rank == null || t.rank === '' || !Number.isFinite(Number(t.rank)) ? 'no rank' : 'rank ' + Number(t.rank);
      const running = runs.some((x: any) => String(x.task_id) === String(t.id));
      const meta = missing ? 'not in life.db' : [flashText(t.id), running ? 'running' : '', st || 'no status', rank, t.planned_date || t.due_date || ''].filter(Boolean).join('  ');
      const metaColor = running ? C.accent : flashColor(t.id);
      const onPlate = t.id in pendingPlate ? pendingPlate[t.id] : !!t.on_plate;
      const rh = hovRow === t.id;
      const cellH = h - 1;
      const row = (
        <Pressable onHoverChange={(on: boolean) => setHovRow((cur) => (on ? t.id : cur === t.id ? '' : cur))} style={{ width: listW, height: h, flexDirection: 'row', alignItems: 'center' }}>
          {overrides[t.id] ? <View style={{ position: 'absolute', left: 10, top: 5, width: 4, height: 4, borderRadius: 2, backgroundColor: C.subtext, opacity: 0.55 }} /> : null}
          <View style={{ width: 3, height: h - 8, backgroundColor: statusColor(st) }} />
          <View style={{ width: 7 }} />
          <View style={{ flex: 1, gap: 1 }}>
            <T color={C.text} family={F.mono} size={F.base} lines={1}>{t.title || ''}</T>
            <T color={metaColor} family={F.mono} size={F.small} lines={1}>{meta}</T>
          </View>
          {!missing && !plateNative(t) ? <ActionCell icon="plate" divider rowHovered={rh} lit={onPlate} height={cellH} tip={onPlate ? 'On your plate (click to take it off)' : 'Put it on your plate'} onPress={() => setOnPlate(t.id, !onPlate)} /> : null}
          {!missing ? <ActionCell icon="start" hidden={running} divider rowHovered={rh} height={cellH} tip="Start this task's timer (others keep running)" onPress={() => startTask(t)} /> : null}
          {!missing ? <ActionCell icon="progress" divider rowHovered={rh} height={cellH} tip="Mark in progress" onPress={() => setStatus(t.id, 'in progress')} /> : null}
          {!missing ? <ActionCell icon="todo" divider rowHovered={rh} height={cellH} tip="Back to todo" onPress={() => setStatus(t.id, 'todo')} /> : null}
          {!missing ? <ActionCell icon="done" divider rowHovered={rh} height={cellH} onPress={() => setStatus(t.id, 'done')} /> : null}
          <Line />
        </Pressable>
      );
      if (missing) return row;
      // TaskList.qml: the detail popover opens to the left of the list, 360 wide
      return (
        <Hover widthHint={360} side="left" openMs={120} closeMs={250} popup={() => <TaskDetailPopover task={t} workstation={workstation} />}>
          {row}
        </Hover>
      );
    }
    return <View style={{ width: listW, height: h }} />;
  };

  function moveStory(id: string, delta: number) {
    const scope = slotsTab ? slotted : workstation ? [workstation] : [];
    const visible = StoryRows.visibleStoryIds(rows);
    void scope;
    setOrd({ order: StoryRows.moveStoryInOrder(order, visible, id, delta) });
  }

  return (
    <View style={{ width, height, paddingHorizontal: 4, paddingTop: 4, gap: 2 }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, paddingLeft: 2 }}>
          <T color={C.muted} family={F.mono} size={F.small} weight="bold" lines={1} style={{ letterSpacing: 2 }}>{scopeLabel}</T>
        </View>
        <LetterToggle letter="P" active={!!ord.group_project} hidden={plateTab || opsTab} onPress={() => setOrd({ group_project: !ord.group_project })} />
        <LetterToggle letter="S" active={byStory} hidden={plateTab || opsTab} onPress={() => setOrd({ group_story: !byStory })} />
        <ToolIcon icon={ord.collapsed ? 'arrow-expand-all.svg' : 'arrow-collapse-all.svg'} hidden={plateTab || opsTab || blockFocus || !byStory} onPress={() => setOrd({ collapsed: !ord.collapsed })} />
        <ToolIcon icon="workstation.svg" active={workTab} hidden={blockFocus} onPress={() => setTab('work')} />
        <ToolIcon icon="apps.svg" active={slotsTab} hidden={blockFocus} onPress={() => setTab('slots')} />
        <ToolIcon icon="plate.svg" active={plateTab} hidden={blockFocus} dot={plateCount > 0 && !plateTab} onPress={() => setTab('plate')} />
        <ToolIcon icon="bot.svg" active={opsTab} dot={openOps.length > 0 && !opsTab} onPress={() => setTab(opsTab ? 'work' : 'ops')} />
        <ToolIcon icon="arrow-clockwise.svg" muted={busy} onPress={() => void refreshLife()} />
      </View>
      {idxH ? (
        <View style={{ height: idxH, flexDirection: 'row' }}>
          {slotNums.map((n) => (
            <Pressable key={n} onPress={() => jumpToSlot(n)} style={{ flex: 1, height: idxH, alignItems: 'center', justifyContent: 'center' }} className="hover:bg-[#313244]">
              <T color={(slotCounts[n] || 0) <= 0 ? C.red : slotShut(n) ? C.muted : C.text} family={F.mono} size={F.small} weight="bold">{n === OTHER_SLOT ? '+' : String(n)}</T>
            </Pressable>
          ))}
        </View>
      ) : null}
      {runsH ? <RunStrips width={width - 8} maxHeight={runsMax} /> : null}
      {plateTab ? <PlateAdd width={width - 8} output={output} /> : null}
      <View style={{ width: listW, height: bodyH }} onLayout={setListRect}>
        <SideAnchor.Provider value={{ output: mainOutput, centerY: listRect ? listRect.y + listRect.height / 2 : 0, topInset: S.barHeight, screenH: 1440 }}>
        <ListBox width={listW} height={bodyH} heights={rows.map((r) => rowHeight(r?.rowType ?? ''))} render={renderRow} scopeKey={[tab, blockFocus, plateTab, workstation?.id ?? ''].join('|')} jump={jump} />
        </SideAnchor.Provider>
        {showEmpty ? (
          <View style={{ position: 'absolute', left: 0, top: 0 }}>
            <T color={C.subtext} family={F.mono} size={F.base}>{emptyText}</T>
          </View>
        ) : null}
      </View>
    </View>
  );
}
