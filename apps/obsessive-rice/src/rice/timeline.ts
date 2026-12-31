// Port of the read side of services/Timeline.qml. The rules are the rice's own
// services/timeline/core.mjs, imported as-is (shared with the CLI and the QML shell).
// Side effects of the QML service (sounds, runtime sync, Anki start) are NOT ported:
// the port only reads the projection that the QML shell / CLI keep up to date.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { DRY_RUN, repoPath, shellPath, statePath } from './env.ts';
import { act, jsonFile } from './stores.ts';
import { dispatchLua } from './hypr.ts';
import { onWallClock } from '@react-shell/services';

export const Core: any = await import(join(shellPath, 'services/timeline/core.mjs'));

const projection = jsonFile(join(statePath, 'runtime/timeline.json'), {
  generated_at: '', origin: '', from: '', to: '', lockout: false,
  blocks: [] as any[], pool: [] as any[], waste_tags: [] as any[], summary: {} as any, bank: {} as any, wallets: {} as any,
});

export interface TimelineState {
  loaded: boolean;
  lockout: boolean;
  nowMs: number;
  anchorMs: number;
  nowMins: number;
  today: string;
  active: any | null;
  asleep: boolean;
  sleepBlock: any | null;
  timelineBlocks: any[];
  blocks: any[];
  pool: any[];
  nowTag: string;
  currentWasteStartMs: number;
  currentWasteMins: number;
  wasteSinceWakeMins: number;
  wasteMins: number;
  lastWakeMs: number;
  lastSleptMins: number;
  wallets: any;
  bank: any;
  summary: any;
  rangeStartMins: number;
  rangeEndMins: number;
}

function derive(p: any, wall: number): TimelineState {
  const generated = Core.toMs(p.generated_at) ?? 0;
  const nowMs = Math.max(Math.floor(wall / 60000) * 60000, generated);
  const anchorMs = Core.midnightMs(Core.dayOf(wall));
  const toMins = (ms: number | null | undefined) => (ms == null ? null : Math.round((ms - anchorMs) / 60000));
  const nowMins = Math.floor((nowMs - anchorMs) / 60000);
  const today = Core.dayOf(nowMs);
  const originMs = Core.toMs(p.origin) ?? -1;
  // Timeline.qml: show from wantFromMs (3 days back at launch), never before the file's `from`;
  // takeBlocks() drops blocks that ended before it.
  const fileFromMs = Core.toMs(p.from) ?? nowMs - 3 * Core.DAY_MS;
  const wantFromMs = Core.midnightMs(Core.dayOf(wall)) - 3 * Core.DAY_MS;
  const windowFromMs = Math.max(fileFromMs, wantFromMs);
  const raw: any[] = (p.blocks ?? []).filter((b: any) => {
    const end = Core.toMs(b.ended_at);
    return end == null || end > windowFromMs;
  });
  const windowToMs = Core.toMs(p.to) ?? nowMs + Core.DAY_MS;
  const checkpointMs = Core.midnightMs(today) - Core.DAY_MS;
  const isHistory = (b: any) => {
    const end = Core.toMs(b.ended_at);
    return end != null && end < checkpointMs;
  };
  const viewOf = (e: any) => {
    const v: any = {};
    for (const k of Core.BLOCK_FIELDS) v[k] = e[k] ?? null;
    v.actions = e.actions ?? [];
    v.task_ids = e.task_ids ?? [];
    v.max_min = typeof e.max_min === 'number' && e.max_min > 0 ? e.max_min : null;
    v.escaped = !!e.escaped;
    v.unescapable = !!e.unescapable;
    v.outcome = e.outcome ?? null;
    v.state = e.state;
    v.started_at = e.state === 'scheduled' ? null : toMins(e.start);
    v.scheduled_at = e.state === 'scheduled' ? toMins(e.start) : null;
    v.ended_at = toMins(e.end);
    v.start_ms = e.state === 'scheduled' ? null : e.start ?? null;
    v.end_ms = e.end ?? null;
    v.spent_before_ms = Core.spentBeforeMs(e);
    v.end_rule = e.state === 'running' ? Core.endRule(e, nowMs) : null;
    v.can_start = false;
    return v;
  };
  const historyEffs = Core.effectiveAll(raw.filter(isHistory), checkpointMs);
  const effs = Core.effectiveAll(raw.filter((b) => !isHistory(b)), nowMs);
  const historyViews = historyEffs.map(viewOf);
  const liveViews = effs.map(viewOf);
  const historyEndMs = Core.historyBoundary(historyEffs, checkpointMs);
  const wasteViews = (segs: any[], canRun: boolean) =>
    segs.map((w) => {
      const start = w.start > 1e9 ? toMins(w.start)! : w.start;
      const end = w.end > 1e9 ? toMins(w.end)! : w.end;
      const running = canRun && end >= nowMins;
      return { id: 'waste:' + start, label: 'Waste', kind: 'waste', color: 'red', derived: true, planned_min: 0, actions: [], task_ids: [], escaped: false, state: running ? 'running' : 'ended', started_at: start, ended_at: running ? null : end, can_start: false };
    });
  const historyWaste = originMs < 0 ? [] : wasteViews(Core.wasteSegments(historyEffs, checkpointMs, originMs, windowFromMs, historyEndMs), false);
  const wasteMs = originMs < 0 ? [] : Core.wasteSegments(effs, nowMs, originMs, Math.max(historyEndMs, windowFromMs), windowToMs);
  const loaded = raw.length > 0 || !!p.generated_at;
  const activeE = Core.activeBlock(effs);
  const active = activeE ? viewOf(activeE) : null;
  const sleepE = Core.sleepBlock(effs);
  const sleepBlock = sleepE ? viewOf(sleepE) : null;
  const asleep = !!sleepBlock;
  const wasteBlocks = wasteViews(wasteMs, loaded && !Core.running(effs));
  const dayOpen = loaded && !asleep;
  const allPool = effs.concat((p.pool ?? []).map((b: any) => Core.effective(b, nowMs)));
  const pool = (p.pool ?? []).map((b: any) => {
    const v = viewOf(Core.effective(b, nowMs));
    const why = Core.startBlocker(allPool, b, nowMs);
    v.can_start = why === null;
    v.start_blocked_reason = why;
    return v;
  });
  const lastSeg = wasteMs[wasteMs.length - 1];
  const lastWakeMs = Core.lastWake(effs) ?? Core.lastWake(historyEffs) ?? -1;
  const wasted = originMs < 0 ? [] : Core.wastedTime(effs, nowMs, originMs, Math.max(historyEndMs, windowFromMs), windowToMs);
  const fromWake = lastWakeMs < 0 ? -Infinity : lastWakeMs;
  const wasteSinceWakeMins = Math.round(wasted.reduce((a: number, w: any) => a + Math.max(0, w.end - Math.max(w.start, fromWake)), 0) / 60000);
  return {
    loaded, lockout: !!p.lockout, nowMs, anchorMs, nowMins, today, active, asleep, sleepBlock,
    // waste_tags (timeline.mjs tag-waste): painted as Waste over the tagged span, on top.
    timelineBlocks: historyViews.concat(historyWaste, liveViews, wasteBlocks, (p.waste_tags ?? []).flatMap((t: any, i: number) => {
      const s = Core.toMs(t.start), e = Core.toMs(t.end);
      if (s == null || e == null || e <= windowFromMs || s >= windowToMs) return [];
      return [{ ...wasteViews([{ start: s, end: e }], false)[0], id: 'wastetag:' + i + ':' + s, label: 'Waste', note: t.reason ?? null }];
    })),
    blocks: historyViews.concat(liveViews),
    pool,
    nowTag: asleep ? 'ASLEEP' : dayOpen && !active ? 'WASTE' : '',
    currentWasteStartMs: !dayOpen || active ? -1 : lastSeg && lastSeg.end >= nowMs ? lastSeg.start : -1,
    currentWasteMins: !dayOpen || active || !lastSeg || lastSeg.end < nowMs ? 0 : Math.round((nowMs - lastSeg.start) / 60000),
    wasteSinceWakeMins,
    wasteMins: Math.round(wasted.reduce((a: number, w: any) => a + (w.end - w.start), 0) / 60000),
    lastWakeMs,
    lastSleptMins: (() => { const e = Core.lastSleep(effs) || Core.lastSleep(historyEffs); return e ? Math.round((e.end - e.start) / 60000) : -1; })(),
    wallets: p.wallets || {}, bank: p.bank || {}, summary: p.summary || {},
    rangeStartMins: toMins(windowFromMs)!, rangeEndMins: toMins(windowToMs)!,
  };
}

/** Re-derived when the projection changes and once a minute, like the QML bindings. */
export const timeline = createStore<TimelineState>(derive(projection.get().data, Date.now()), () => {
  const recompute = () => timeline.set(derive(projection.get().data, Date.now()));
  recompute();
  const unsub = projection.subscribe(recompute);
  const stop = onWallClock(recompute, 60_000);
  return () => {
    unsub();
    stop();
  };
}, 3000);

export const blockClock = (v: any, nowMs: number) => Core.blockClock(v, nowMs);

// ── Mutations: all through scripts/timeline/timeline.mjs (Timeline.qml runCli), queued
// one at a time like the QML Process; RICE_PORT_DRY_RUN=1 only logs them (act()).
const cliPath = join(repoPath, 'scripts/timeline/timeline.mjs');
export const runCli = (args: string[]) => { act('timeline ' + args[0], ['/usr/bin/env', 'node', cliPath, ...args]); return true; };
const isRunning = (b: any) => b && b.started_at != null && b.ended_at == null && !b.escaped;
export function startBlock(id: string) {
  const t = timeline.get().pool.find((b: any) => b.id === id);
  return t && t.can_start ? runCli(['start', id]) : false;
}
// user intent -> any block can be ended at any moment with an honest outcome; locked
// blocks can't, and an "emergency" end_rule needs the emergency flag.
export function endBlock(id: string, outcome: string, note = '', emergency = false) {
  const t = timeline.get().blocks.find((b: any) => b.id === id);
  if (!t || !isRunning(t) || t.end_rule === 'locked' || (t.end_rule === 'emergency' && !emergency)) return false;
  const args = ['end', id, '--outcome', outcome];
  if (note) args.push('--note', note);
  if (t.end_rule === 'emergency') args.push('--emergency');
  return runCli(args);
}
export const markDone = (id: string) => endBlock(id, 'done');
const luaString = (v: unknown) => '"' + String(v).split('\\').join('\\\\').split('\n').join('\\n').split('\r').join('\\r').split('\t').join('\\t').split('"').join('\\"') + '"';
export function runAction(action: any) {
  if (!action || !action.command) return false;
  const ws = Number(action.workspace ?? action.workspace_id ?? action.workspaceId);
  const label = action.label ?? action.id ?? 'app';
  const cmd = Number.isFinite(ws) && ws > 0 ? `obs.launch_on_workspace(${ws}, ${luaString(action.command)}, ${luaString(label)})` : 'exec ' + action.command;
  // Launching an app is a real effect: logged only in a dry run.
  if (DRY_RUN) { console.log(`[dry-run] block action: ${cmd}`); return true; }
  dispatchLua(cmd);
  return true;
}
