// services/FocusSession.qml: the InfoBar timeline's Focus view + main-focus run timer,
// driven only through focusMachine.js (shared with the QML). send() steps the machine,
// saves state/focus-session.json and carries out the effects in one place.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { shellPath, statePath } from './env.ts';
import { jsonFile, patchJson } from './stores.ts';
import { loadQmlJs } from './qmljs.ts';
import { attemptsFor, logTaskAttempt, setTaskStatus } from './life.ts';

export const Machine = loadQmlJs<any>(join(shellPath, 'services/focusMachine.js'));
const path = join(statePath, 'focus-session.json');
export const focusFile = jsonFile(path, { schema_version: 1, state: 'idle', run: null as any, result: null as any });
export const sessionOf = (d: any) => Machine.normalize({ state: d.state, run: d.run, result: d.result });
export const focusCan = (event: string) => Machine.can(sessionOf(focusFile.get().data).state, event);
export const fmtRun = (ms: number) => Machine.fmtRun(ms);
export const focusStats = (taskId: string) => Machine.attemptStats(attemptsFor(taskId));

export function focusSend(event: string, payload: any = {}) {
  const session = sessionOf(focusFile.get().data);
  const p = { ...payload };
  if ((event === 'DONE' || event === 'FAIL') && session.run) p.history = attemptsFor(session.run.task_id);
  const r = Machine.step(session, event, p, Date.now());
  if (!r.ok) return false;
  patchJson(path, { state: r.session.state, run: r.session.run, result: r.session.result });
  for (const e of r.effects) {
    // view -> infobar.json hyper_focus (other readers keep working)
    if (e.type === 'view') patchJson(join(statePath, 'infobar.json'), { hyper_focus: !!e.on });
    else if (e.type === 'log') logTaskAttempt(e.attempt);
    else if (e.type === 'task-done') setTaskStatus(e.task_id, 'done');
  }
  return true;
}
export const focusToggleView = () => focusSend(Machine.isFocusView(sessionOf(focusFile.get().data).state) ? 'FOCUS_OFF' : 'FOCUS_ON');

// user intent -> a result card does not linger: back to the block after 6 s.
export const focusDriver = createStore({}, () => {
  let t: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    const st = sessionOf(focusFile.get().data).state;
    if ((st === 'done' || st === 'failed') && !t) t = setTimeout(() => { t = null; focusSend('DISMISS'); }, 6000);
    if (st !== 'done' && st !== 'failed' && t) { clearTimeout(t); t = null; }
  };
  check();
  const un = focusFile.subscribe(check);
  return () => { un(); if (t) clearTimeout(t); };
}, 1000);

// `focus` IPC: the same events the buttons send (as the QML IpcHandler).
import { ipcHandler } from './ipc.ts';
import { lifeView } from './life.ts';
import { timeline } from './timeline.ts';
ipcHandler('focus', {
  status: () => JSON.stringify(sessionOf(focusFile.get().data)),
  on: () => focusSend('FOCUS_ON'),
  off: () => focusSend('FOCUS_OFF'),
  promote: (taskId: string) => { const t = lifeView().tasks.find((x: any) => x.id === taskId); const b = timeline.get().active; return focusSend('PROMOTE', { task_id: taskId, title: t ? t.title : '', block_id: b ? b.id : null }); },
  done: () => focusSend('DONE'),
  fail: () => focusSend('FAIL'),
  dismiss: () => focusSend('DISMISS'),
});
