// OAlarm.qml's IpcHandler (target "oalarm"): toggle the manager, snooze/dismiss the
// focus alarm, practice, status. The actions are dry-run in tests like the buttons.
import { ipcHandler } from '../rice/ipc.ts';
import { OAlarm, callOAlarm, setOAlarm } from '../rice/oalarm.ts';

ipcHandler('oalarm', {
  toggle: () => { setOAlarm('managerOpen', !OAlarm.managerOpen); return { managerOpen: OAlarm.managerOpen }; },
  snooze: () => { const a = OAlarm.focusAlarm; if (a && OAlarm.canSnooze(a)) callOAlarm('snooze', a.id); },
  dismiss: () => { const a = OAlarm.focusAlarm; if (a && OAlarm.canDismiss(a)) callOAlarm('dismiss', a.id); },
  practice: () => callOAlarm('startPractice'),
  status: () => ({ alarms: (OAlarm.alarms || []).length, anyRinging: OAlarm.anyRinging, sticky: (OAlarm.stickyRinging || []).length, guardTakeover: OAlarm.guardTakeover, anyGuardActive: OAlarm.anyGuardActive, managerOpen: OAlarm.managerOpen, error: OAlarm.lastError }),
});
