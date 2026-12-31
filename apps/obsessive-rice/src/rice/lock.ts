// services/Alarm.qml (the day-done alarm daemon client) and services/SessionLock.qml, run
// through qmlSingleton so their rules are the QML's own text. I/O is replaced: the
// daydone-alarm.json state file is watched with jsonFile, POSTs to the daemon are only
// logged in a dry run, and Timeline's sleep/wake go through the port's timeline CLI (act()).
// user intent: tests must never change a real alarm or the real day -> DRY_RUN guards them.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { DRY_RUN, shellPath, statePath } from './env.ts';
import { jsonFile } from './stores.ts';
import { qmlSingleton } from './qmlSingleton.ts';
import { ipcHandler } from './ipc.ts';
import { runCli, timeline } from './timeline.ts';

/** bumped whenever Alarm or SessionLock changes, so views re-render */
export const lockVersion = createStore({ v: 0 });
const bump = () => lockVersion.set({ v: lockVersion.get().v + 1 });

const daydoneFile = jsonFile(join(statePath, 'daydone-alarm.json'), { state: 'idle' } as Record<string, any>, 5000);

const listeners: (() => void)[] = [];
export const Alarm: any = qmlSingleton(
  join(shellPath, 'services/Alarm.qml'),
  {
    Quickshell: { env: (k: string) => process.env[k] ?? '' },
    alarmFile: { get adapter() { return daydoneFile.get().data; }, reload() {} },
    requestFinished: () => {},
    console,
  },
  {
    reload: () => {},
    applyPayload: () => {},
    post(path: string, body: any, callback: any) {
      const done = (ok: boolean, payload: any) => {
        Alarm.lastError = ok ? '' : payload?.error || 'alarm daemon unreachable';
        if (callback) callback(ok, payload);
        bump();
      };
      if (DRY_RUN) {
        console.log(`[dry-run] daydone-alarm POST ${path} ${JSON.stringify(body || {})}`);
        done(false, { error: 'alarm daemon unreachable' }); // what the sandboxed ref shows; the log says dry run
        return;
      }
      fetch(Alarm.apiBase + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(4000) })
        .then(async (r) => {
          let p: any = {};
          try { const t = await r.text(); p = t ? JSON.parse(t) : {}; } catch { p = { error: 'invalid json response' }; }
          done(r.ok, p);
        })
        .catch(() => done(false, { error: 'alarm daemon unreachable' }));
    },
  },
);

let prevAlarmState = Alarm.alarmState;
daydoneFile.subscribe(() => {
  bump();
  if (Alarm.alarmState !== prevAlarmState) {
    prevAlarmState = Alarm.alarmState;
    for (const l of listeners) l();
  }
});
/** Alarm.onAlarmStateChanged */
export function onAlarmStateChanged(fn: () => void): () => void {
  listeners.push(fn);
  return () => void listeners.splice(listeners.indexOf(fn), 1);
}

/** The bits of services/Timeline.qml the lock reads and calls. */
export const Timeline: any = {
  get loaded() { return timeline.get().loaded; },
  get asleep() { return timeline.get().asleep; },
  get dayOpen() { return timeline.get().loaded && !timeline.get().asleep; },
  get sleptMins() { const t = timeline.get(); return t.sleepBlock ? t.nowMins - t.sleepBlock.started_at : 0; },
  sleep: () => runCli(['sleep']),
  wake: () => runCli(['wake']),
  markDayDone: () => (Timeline.asleep ? false : Timeline.sleep()),
  startDay: () => (Timeline.asleep ? Timeline.wake() : false),
};
timeline.subscribe(bump);

export const SessionLock: any = qmlSingleton(
  join(shellPath, 'services/SessionLock.qml'),
  { Services: { Alarm, Timeline }, Date, console },
  {},
);
// every write to locked/reason re-renders
for (const k of ['locked', 'reason', 'dayGateGraceUntil']) {
  let v = SessionLock[k];
  Object.defineProperty(SessionLock, k, { get: () => v, set: (x) => { v = x; bump(); }, configurable: true });
}
if (SessionLock.locked === undefined) SessionLock.locked = false;
if (!SessionLock.reason) SessionLock.reason = '';
if (!SessionLock.dayGateGraceUntil) SessionLock.dayGateGraceUntil = 0;

// the 5 s day-gate Timer (running: dayGateWanted && !locked)
setInterval(() => {
  try {
    if (SessionLock.dayGateWanted && !SessionLock.locked) SessionLock.checkDayGate();
  } catch {}
}, 5000).unref?.();

// Lock.qml: lock as soon as the alarm blocks unlocking, at start and on every change
const alarmGate = () => { if (Alarm.unlockBlocked) SessionLock.activate('alarm'); };
onAlarmStateChanged(alarmGate);
alarmGate();

ipcHandler('lock', {
  activate: () => void SessionLock.activate('ipc'),
  deactivate: () => void SessionLock.deactivate(),
  forceDeactivate: () => void SessionLock.forceDeactivate(),
  dayDone: () => void SessionLock.startDayDone(),
  status: () => ({ locked: SessionLock.locked, reason: SessionLock.reason, alarmState: Alarm.alarmState }),
});
