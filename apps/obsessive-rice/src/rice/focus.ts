// services/FocusSession.qml: the InfoBar timeline's Focus view + the task run timers,
// driven only through focusMachine.js (shared with the QML). Two independent things:
// the view (idle / block) and a list of runs (any number of tasks timed at once).
// send() steps the machine, saves state/focus-session.json (schema 2) and carries out
// the effects in one place; an ended run flashes its result on its task row for 8 s.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { C } from '../theme.ts';
import { shellPath, statePath } from './env.ts';
import { jsonFile, patchJson } from './stores.ts';
import { loadQmlJs } from './qmljs.ts';
import { attemptsFor, lifeView, logTaskAttempt, setTaskStatus } from './life.ts';
import { timeline, blockClock } from './timeline.ts';

export const Machine = loadQmlJs<any>(join(shellPath, 'services/focusMachine.js'));
const path = join(statePath, 'focus-session.json');
export const focusFile = jsonFile(path, { schema_version: 2, state: 'idle', runs: [] as any[], run: null as any });
export const sessionOf = (d: any) => Machine.normalize({ state: d.state, runs: d.runs, run: d.run });
export const focusRuns = (d: any): any[] => sessionOf(d).runs;
export const focusCan = (event: string) => Machine.can(sessionOf(focusFile.get().data).state, event);
export const fmtRun = (ms: number) => Machine.fmtRun(ms);
export const focusStats = (taskId: string) => Machine.attemptStats(attemptsFor(taskId));
export const runOf = (taskId: string) => Machine.findRun(focusRuns(focusFile.get().data), taskId);

/** ended runs' results by task id, cleared 8 s after the last one */
export const focusFlashes = createStore({ byTask: {} as Record<string, any> });
let flashTimer: ReturnType<typeof setTimeout> | null = null;
export function flashText(taskId: string): string {
  const f = focusFlashes.get().byTask[taskId];
  return f ? (f.pb ? 'new best ' : f.attempt.outcome + ' ') + Machine.fmtRun(f.attempt.duration_ms) : '';
}
export function flashColor(taskId: string): string {
  const f = focusFlashes.get().byTask[taskId];
  return !f || f.attempt.outcome === 'stopped' ? C.subtext : f.pb ? C.yellow : f.attempt.outcome === 'done' ? C.green : C.red;
}

export function plannedMs(task: any): number | null {
  const est = task ? Number(task.estimated_hours) : 0;
  if (est > 0) return est * 3600000;
  const b = timeline.get().active;
  if (!b || b.kind === 'break' || b.kind === 'sleep') return null;
  const clk = blockClock(b, Date.now());
  return clk && clk.leftMs > 0 && !(clk.overMs > 0) ? clk.leftMs : null;
}

export function focusSend(event: string, payload: any = {}) {
  const session = sessionOf(focusFile.get().data);
  const p = { ...payload };
  const ended = p.task_id ? p.task_id : session.runs.length === 1 ? session.runs[0].task_id : '';
  if (event === 'DONE' || event === 'FAIL' || event === 'STOP') {
    p.history = attemptsFor(ended);
    const t = lifeView().tasks.find((x: any) => x.id === ended);
    p.status = t ? t.status : '';
  }
  const r = Machine.step(session, event, p, Date.now());
  if (!r.ok) return false;
  patchJson(path, { schema_version: 2, state: r.session.state, runs: r.session.runs, run: null });
  if (r.result) {
    focusFlashes.set({ byTask: { ...focusFlashes.get().byTask, [r.result.attempt.task_id]: r.result } });
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => focusFlashes.set({ byTask: {} }), 8000);
  }
  for (const e of r.effects) {
    // view -> infobar.json hyper_focus (InfoBarLayout.setHyperFocus)
    if (e.type === 'view') patchJson(join(statePath, 'infobar.json'), { hyper_focus: !!e.on });
    else if (e.type === 'log') logTaskAttempt(e.attempt);
    else if (e.type === 'task-status') setTaskStatus(e.task_id, e.status);
  }
  return true;
}
export function focusStart(task: any) {
  if (!task) return false;
  const b = timeline.get().active;
  return focusSend('PROMOTE', { task_id: task.id, title: task.title, block_id: b ? b.id : null, planned_ms: plannedMs(task) });
}
export const focusToggleView = () => focusSend(Machine.isFocusView(sessionOf(focusFile.get().data).state) ? 'FOCUS_OFF' : 'FOCUS_ON');

// kept for InfoBar's mount; the run results now flash on their rows (no result card)
export const focusDriver = createStore({}, () => () => {}, 1000);

// `focus` IPC: the same events the buttons send (as the QML IpcHandler).
import { ipcHandler } from './ipc.ts';
ipcHandler('focus', {
  status: () => JSON.stringify(sessionOf(focusFile.get().data)),
  on: () => focusSend('FOCUS_ON'),
  off: () => focusSend('FOCUS_OFF'),
  promote: (taskId: string) => focusStart(lifeView().tasks.find((x: any) => x.id === taskId)),
  done: (taskId: string) => focusSend('DONE', { task_id: taskId }),
  fail: (taskId: string) => focusSend('FAIL', { task_id: taskId }),
  stop: (taskId: string) => focusSend('STOP', { task_id: taskId }),
});
