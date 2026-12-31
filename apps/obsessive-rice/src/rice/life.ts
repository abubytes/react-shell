// services/Life.qml, the parts shared by the task list and the focus view: the
// life.json projection with queued overrides, attempts, group options, and the
// mutation queue (runtime/life-pending.json -> scripts/life/shell_write.py batch).
// user intent -> clicks never block: enqueue, merge optimistically, flush a moment
// later as one life.db batch. RICE_PORT_DRY_RUN=1: the mutation is only logged
// (life.db is his real data; the sandbox state copy doesn't cover it).
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRY_RUN, shellPath, statePath } from './env.ts';
import { jsonFile, patchJson, runCmd } from './stores.ts';
import { loadQmlJs } from './qmljs.ts';
import { lifeFile, storyOrder, refreshLife } from '../info/TaskList.tsx';

const pendingPath = join(statePath, 'runtime/life-pending.json');
const payloadPath = join(statePath, 'runtime/life-batch-payload.json');
export const pendingFile = jsonFile(pendingPath, { queue: [] as any[] });
const lifePython = process.env.LIFE_PYTHON || 'python3';
const writeScript = join(shellPath, '..', 'scripts/life/shell_write.py');

export function lifeView() {
  const life = lifeFile.get().data as any;
  const queue: any[] = pendingFile.get().data.queue || [];
  const overrides: Record<string, string> = {};
  for (const e of queue) if (e && e.kind === 'task-status' && e.state !== 'failed') overrides[e.page_id] = e.value;
  const tasks = (life.tasks || []).map((t: any) => (overrides[t.id] ? { ...t, status: overrides[t.id] } : t));
  const storiesById: Record<string, any> = {};
  for (const s of life.stories || []) if (s?.id) storiesById[s.id] = s;
  const projects: any[] = life.projects || [];
  const projectsById: Record<string, any> = {};
  for (const p of projects) if (p?.id) projectsById[p.id] = p;
  const ord = storyOrder.get().data as any;
  const groupOpts = { byProject: !!ord.group_project, byStory: ord.group_story !== false, projectsById, projectOrder: projects.map((p) => p.id) };
  const rank = (o: any) => (o.rank == null ? Infinity : Number(o.rank));
  const openAgentOps = (life.agent_ops || []).filter((o: any) => o && o.status !== 'done').sort((a: any, b: any) => rank(a) - rank(b));
  const seen: Record<string, boolean> = {};
  const attempts: any[] = [];
  for (const a of life.task_attempts || []) if (a && !seen[a.id]) { seen[a.id] = true; attempts.push(a); }
  for (const e of queue) if (e && e.kind === 'task-attempt' && e.state !== 'failed' && e.value && !seen[e.value.id]) { seen[e.value.id] = true; attempts.push(e.value); }
  // chore / habit logs with queued done overrides (Life.qml pending*Overrides)
  const choreO: Record<string, boolean> = {}, habitO: Record<string, boolean> = {};
  for (const e of queue) if (e && e.state !== 'failed') { if (e.kind === 'chore-done') choreO[e.page_id] = !!e.value; else if (e.kind === 'habit-done') habitO[e.page_id] = !!e.value; }
  const todayChores = (life.chore_logs || []).map((c: any) => (choreO[c.id] !== undefined ? { ...c, done: choreO[c.id] } : c));
  const todayHabits = (life.habit_logs || []).map((h: any) => (habitO[h.id] !== undefined ? { ...h, done: habitO[h.id] } : h));
  return {
    tasks, storiesById, storyOrder: ord.order ?? [], groupOpts, openAgentOps, attempts, tab: ord.task_tab, groupByProject: !!ord.group_project, groupByStory: ord.group_story !== false,
    todayChores, todayHabits, choreO, habitO,
    events: life.events || [], meals: life.meals || [], gymSessions: life.gym_sessions || [], exercises: life.exercises || [],
  };
}
export const attemptsFor = (taskId: string) => (taskId ? lifeView().attempts.filter((a) => a.task_id === taskId) : []);
export const setGroupByProject = (on: boolean) => patchJson(join(statePath, 'story-order.json'), { group_project: !!on });
export const setGroupByStory = (on: boolean) => patchJson(join(statePath, 'story-order.json'), { group_story: !!on });
export const setTaskPanelTab = (t: string) => patchJson(join(statePath, 'story-order.json'), { task_tab: t });

const newId = () => 'm-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
const readQueue = (): any[] => { try { return JSON.parse(readFileSync(pendingPath, 'utf8')).queue ?? []; } catch { return []; } };
const writeQueue = (q: any[]) => patchJson(pendingPath, { queue: q });

export function enqueueMutation(kind: string, pageId: string, value: unknown) {
  if (DRY_RUN) { console.log(`[dry-run] life ${kind} ${pageId}`); return true; }
  const queue = readQueue().slice();
  let collapsed = false;
  // attempts are records, never collapsed; other kinds keep only the newest pending value
  for (let i = 0; kind !== 'task-attempt' && i < queue.length; i++) {
    const e = queue[i];
    if (e && e.kind === kind && e.page_id === pageId && e.state === 'pending') { queue[i] = { ...e, value, created_at: new Date().toISOString() }; collapsed = true; break; }
  }
  if (!collapsed) queue.push({ id: newId(), kind, page_id: pageId, value, state: 'pending', created_at: new Date().toISOString(), attempts: 0, last_error: null });
  writeQueue(queue);
  watchLife();
  scheduleFlush();
  return true;
}
function scheduleFlush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flushTimer = null; void tryFlush(); }, 600);
}
const hasPending = () => readQueue().some((e) => e && e.state === 'pending');
// Life.qml reconciles on every reload of life.json (cacheFile.onLoaded), not only
// after its own batch: shell_write.py rewrites the file, and the 30 ms watcher reload
// lands after the batch has exited.
let lifeWatched = false;
function watchLife() {
  if (lifeWatched) return;
  lifeWatched = true;
  lifeFile.subscribe(() => reconcile());
}
async function tryFlush() {
  if (flushing) return;
  const queue = readQueue().slice();
  const pend = queue.filter((e) => e && e.state === 'pending');
  if (!pend.length) return;
  flushing = true;
  const ids = pend.map((e) => e.id);
  writeQueue(queue.map((e) => (e && e.state === 'pending' ? { ...e, state: 'in_flight' } : e)));
  writeFileSync(payloadPath, JSON.stringify({ updates: pend.map((e) => ({ id: e.id, kind: e.kind, page_id: e.page_id, value: e.value })) }));
  const p = Bun.spawn([lifePython, writeScript, '--payload', payloadPath], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
  const out = await new Response(p.stdout).text();
  const code = await p.exited;
  flushing = false;
  const tracked = new Set(ids);
  if (code === 0) {
    let missing: string[] = [];
    try { const j = JSON.parse(out || '{}'); if (Array.isArray(j.missing)) missing = j.missing; } catch {}
    // missing rows drop with their override; the rest stay in flight until the refresh shows them
    writeQueue(readQueue().filter((e) => e && !(tracked.has(e.id) && missing.includes(e.page_id))));
  } else {
    writeQueue(readQueue().flatMap((e) => (!e ? [] : !tracked.has(e.id) ? [e] : (e.attempts || 0) + 1 >= 3 ? [] : [{ ...e, state: 'pending', attempts: (e.attempts || 0) + 1 }])));
  }
  await refreshLife();
  reconcile();
  // Life.qml batchProcess.onExited: clicks made while the batch ran are flushed next
  if (hasPending()) scheduleFlush();
}
function reconcile() {
  // the file as it is now: the store's reload is debounced behind the watcher
  let life: any;
  try { life = JSON.parse(readFileSync(join(statePath, 'runtime/life.json'), 'utf8')); } catch { life = lifeFile.get().data as any; }
  const taskMap: Record<string, any> = {};
  for (const t of life.tasks || []) taskMap[t.id] = t;
  const attemptIds = new Set((life.task_attempts || []).map((a: any) => a?.id));
  const q = readQueue();
  const next = q.filter((e) => {
    if (!e || e.state !== 'in_flight') return !!e;
    if (e.kind === 'task-add') return false;
    if (e.kind === 'task-status') return !!taskMap[e.page_id] && String(taskMap[e.page_id].status) !== String(e.value);
    if (e.kind === 'task-plate') return !!taskMap[e.page_id] && !!taskMap[e.page_id].on_plate !== !!e.value;
    if (e.kind === 'task-attempt') return !(e.value && attemptIds.has(e.value.id));
    if (e.kind === 'chore-done') { const c = (life.chore_logs || []).find((x: any) => x.id === e.page_id); return !!c && !!c.done !== !!e.value; }
    if (e.kind === 'habit-done') { const h = (life.habit_logs || []).find((x: any) => x.id === e.page_id); return !!h && !!h.done !== !!e.value; }
    return true;
  });
  if (next.length !== q.length) writeQueue(next);
  if (!flushing && !flushTimer && hasPending()) scheduleFlush();
}
export const setChoreDone = (id: string, done: boolean) => (id ? enqueueMutation('chore-done', id, !!done) : false);
export const setHabitDone = (id: string, done: boolean) => (id ? enqueueMutation('habit-done', id, !!done) : false);
export const setTaskStatus = (id: string, status: string) => (id ? enqueueMutation('task-status', id, status) : false);
// Life.qml addPlateTasks / setOnPlate / plateNative
const StoryRowsJs = loadQmlJs<any>(join(shellPath, 'services/storyRows.js'));
export function addPlateTasks(text: string): number {
  const titles: string[] = StoryRowsJs.plateLines(text);
  titles.forEach((title, i) => enqueueMutation('task-add', 't-' + Date.now().toString(36) + '-' + i + '-' + Math.floor(Math.random() * 1e9).toString(36), { title }));
  return titles.length;
}
export const setOnPlate = (id: string, on: boolean) => (id ? enqueueMutation('task-plate', id, !!on) : false);
export function plateNative(task: any): boolean {
  if ((task?.project_ids ?? []).length === 0) return true;
  return (task.project_slugs ?? []).map((s: unknown) => String(s ?? '').trim().toLowerCase()).includes('plate');
}
export const logTaskAttempt = (a: any) => (a && a.id && a.task_id ? enqueueMutation('task-attempt', a.task_id, a) : false);
