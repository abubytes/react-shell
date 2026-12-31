// services/OAlarm.qml, run through qmlSingleton so the rules (sort, focus alarm,
// countdowns, guard locks, capabilities) are the QML's own text, not a copy.
// I/O is replaced: alarms.json is watched with jsonFile, GETs go to the alarm
// daemon read-only, and anything that changes an alarm (POST/DELETE) is only
// logged in a dry run, as act() does for every other effect in the port.
// user intent: the port must never snooze, dismiss, delete or create a real alarm
// in tests -> non-GET requests never leave the process while DRY_RUN is set.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { Config, DRY_RUN, shellPath, statePath } from './env.ts';
import { jsonFile, patchJson } from './stores.ts';
import { qmlSingleton } from './qmlSingleton.ts';

const HOME = process.env.HOME || '';
const stateDir = process.env.ALARM_STATE_DIR || join(HOME, '.local/state/obsessive-alarm');
export const alarmFile = jsonFile(join(stateDir, 'alarms.json'), { schema_version: 1, alarms: [] as any[], last_snooze_at: null, last_ring_started_at: null }, 5000);
const groupsPath = join(statePath, 'klaxon-groups.json');
const groupsFile = jsonFile(groupsPath, { alarms: false, prayers: false });

/** bumped whenever a field of the singleton changes, so views re-render */
export const oalarmVersion = createStore({ v: 0 });
const bump = () => oalarmVersion.set({ v: oalarmVersion.get().v + 1 });

const groupsAdapter: any = { alarms: false, prayers: false };
const B: any = qmlSingleton(
  join(shellPath, 'services/OAlarm.qml'),
  {
    alarmFile: { get adapter() { return alarmFile.get().data; }, reload() {} },
    groupsFile: { adapter: groupsAdapter, writeAdapter: () => patchJson(groupsPath, { alarms: !!groupsAdapter.alarms, prayers: !!groupsAdapter.prayers }) },
    Config: { oalarmApiBase: Config.oalarmApiBase, statePath },
    requestFinished: () => {},
    console,
  },
  {
    reload: () => {},
    request(method: string, path: string, body: any, callback: any, silent: boolean) {
      const finish = (ok: boolean, payload: any, status: number) => {
        if (!silent) B.lastError = ok ? '' : B.errorText(payload, status);
        if (callback) callback(ok, payload, status);
        bump();
      };
      if (method !== 'GET' && DRY_RUN) {
        console.log(`[dry-run] oalarm ${method} ${path}${body ? ' ' + JSON.stringify(Object.keys(body)) : ''}`);
        finish(false, { error: 'dry run: not sent' }, 0);
        return;
      }
      fetch(B.apiBase + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(4000) })
        .then(async (r) => {
          B.unreachable = false;
          let p: any = {};
          try { const t = await r.text(); p = t ? JSON.parse(t) : {}; } catch { p = { error: 'invalid json response' }; }
          finish(r.ok, p, r.status);
        })
        .catch(() => { B.unreachable = true; finish(false, { error: 'alarm daemon unreachable', code: 'unreachable' }, 0); });
    },
  },
);
export const OAlarm = B;

// FileView.onLoaded of klaxon-groups.json
groupsFile.subscribe(() => { const s = groupsFile.get(); groupsAdapter.alarms = !!s.data.alarms; groupsAdapter.prayers = !!s.data.prayers; B.groupAlarmsCollapsed = groupsAdapter.alarms; B.groupPrayersCollapsed = groupsAdapter.prayers; bump(); });
// FileView onLoadFailed also fires for the first load: a file missing at start-up shows the note too
const applyAlarmFile = () => { const s = alarmFile.get(); if (s.ok) { B.lastError = ''; B.unreachable = false; } else { B.unreachable = true; B.lastError = 'state file missing (daemon not running)'; } bump(); };
alarmFile.subscribe(applyAlarmFile);
applyAlarmFile();

// the 5 s /state poll runs only while a guard is active (Timer.running: anyGuardActive)
setInterval(() => { try { if (B.anyGuardActive) B.refreshState(); } catch {} }, 5000).unref?.();

/** mutate a writable field (selectedId, …) and re-render */
export function setOAlarm(k: string, v: any) { B[k] = v; bump(); }
export function callOAlarm(fn: string, ...args: any[]) { const r = B[fn](...args); bump(); return r; }
