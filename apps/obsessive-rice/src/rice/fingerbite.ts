// services/FingerBite.qml: the habits check-in. finger-bite.json is canonical
// state; a 1 s driver shows the nag when next_check_at is due; the card waits a
// 2 s think lock; 1–4 toggle a slip, none / the right half = held, the left half
// commits the slips. Answers walk the 1 → 3 → 6 → 10 min ladder like the QML.
import { join } from 'node:path';
import { rmSync, writeFileSync } from 'node:fs';
import { createStore, every } from '@react-shell/services';
import { repoPath, statePath } from './env.ts';
import { act, jsonFile, patchJson, runCmd } from './stores.ts';
import { ipcHandler } from './ipc.ts';
import { popups } from './popups.ts';
import { hypr, hyprRequest } from './hypr.ts';

export const HABITS = [
  { id: 'back', label: 'straight back' },
  { id: 'nails', label: 'no nail bite' },
  { id: 'lips', label: 'no lip bite' },
  { id: 'pluck', label: 'no plucking — face / head' },
];
const THINK_LOCK_MS = 2000;
const ARM_GRACE_MS = 400;
const SCHEDULE: [number, number][] = [[60, 3], [180, 1], [360, 1]];
const PLATEAU = 600;
const GAPS = SCHEDULE.flatMap(([g, n]) => Array(n).fill(g) as number[]);
const LEVELS = [60, 180, 360, 600];
const gapFor = (n: number) => (n < GAPS.length ? GAPS[n]! : PLATEAU);
const levelOf = (n: number) => {
  const i = LEVELS.indexOf(gapFor(n));
  return i >= 0 ? i : LEVELS.length - 1;
};
const firstIndexForLevel = (level: number) => {
  const target = LEVELS[Math.max(0, Math.min(level, LEVELS.length - 1))]!;
  if (target === PLATEAU) return GAPS.length;
  const i = GAPS.indexOf(target);
  return i >= 0 ? i : 0;
};

const statePathFile = join(statePath, 'finger-bite.json');
const DEFAULTS = { schema_version: 1, running: true, last_bite_at: null as string | null, reminders_sent: 0, next_check_at: null as string | null, streak: 0, best_streak: 0, last_event: '', last_event_at: null as string | null };
export const fingerFile = jsonFile(statePathFile, DEFAULTS);
const st = () => fingerFile.get().data;
const write = (patch: Partial<typeof DEFAULTS>) => patchJson(statePathFile, patch);
const stamp = (event: string) => ({ last_event: event, last_event_at: new Date().toISOString() });
const nextCheck = (sent: number) => new Date(Date.now() + gapFor(sent) * 1000).toISOString();
const parseDue = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : typeof v === 'number' ? v : Date.parse(String(v)));

const pointerFlagPath = '/tmp/obsessive-rice-fingerbite';
const logScript = join(repoPath, 'scripts/runtime/habits-log.py');
const logDb = join(statePath, 'habits.db');
const py = process.env.ANKI_PYTHON || '/usr/bin/python3';

export interface FingerView {
  active: boolean;
  message: string;
  lockRemaining: number;
  canAnswer: boolean;
  selected: Record<string, boolean>;
  waveTime: number;
  cursorX: number;
  cursorY: number;
}
export const finger = createStore<FingerView>({ active: false, message: 'hold these', lockRemaining: 0, canAnswer: false, selected: {}, waveTime: 0, cursorX: 0, cursorY: 0 });
let lockUntil = 0;
let answerAt = 0;
const onScreen = () => finger.get().active && popups.get().current === 'fingerbite';

function armThinkLock() {
  const now = Date.now();
  lockUntil = now + THINK_LOCK_MS;
  answerAt = now + THINK_LOCK_MS + ARM_GRACE_MS;
  finger.patch({ lockRemaining: Math.ceil(THINK_LOCK_MS / 1000), canAnswer: false });
}

// QML: one 50 ms clock and one cursor poll, only while the nag is on screen.
let stopClock: (() => void) | null = null;
function setOnScreen(on: boolean) {
  if (on && !stopClock) {
    armThinkLock();
    setPointerWatch(true);
    const tick = every(() => {
      const now = Date.now();
      finger.patch({ lockRemaining: Math.max(0, Math.ceil((lockUntil - now) / 1000)), canAnswer: now >= answerAt, waveTime: finger.get().waveTime + 0.05 });
    }, 50);
    const cursor = every(async () => {
      const out = await hyprRequest('cursorpos');
      const m = /(-?\d+)\s*,\s*(-?\d+)/.exec(out);
      if (m) finger.patch({ cursorX: Number(m[1]), cursorY: Number(m[2]) });
    }, 200);
    stopClock = () => {
      tick();
      cursor();
    };
  } else if (!on && stopClock) {
    stopClock();
    stopClock = null;
    setPointerWatch(false);
    finger.patch({ canAnswer: false });
  }
}
popups.subscribe(() => setOnScreen(onScreen()));
finger.subscribe(() => setOnScreen(onScreen()));

function setPointerWatch(on: boolean) {
  try {
    if (on) writeFileSync(pointerFlagPath, '1');
    else rmSync(pointerFlagPath, { force: true });
  } catch {}
}

export function showReminder() {
  if (finger.get().active) return;
  armThinkLock();
  finger.patch({ message: 'hold these', selected: {}, active: true });
  popups.request('fingerbite');
}
function hideReminder() {
  lockUntil = answerAt = 0;
  finger.patch({ active: false, selected: {}, lockRemaining: 0, waveTime: 0 });
  popups.release('fingerbite');
}

// habits-log.py appends to habits.db: a real effect, so it goes through act (dry run in tests)
function logEvent(kind: string, habit: string) {
  const s = st();
  act(`habit log ${kind}`, [py, logScript, kind, habit, String(s.streak), String(s.reminders_sent), String(gapFor(s.reminders_sent)), logDb]);
}

function logBite() {
  const s = st();
  const lvl = levelOf(s.reminders_sent);
  const sent = lvl <= 0 ? s.reminders_sent : firstIndexForLevel(lvl - 1);
  write({ last_bite_at: new Date().toISOString(), reminders_sent: sent, streak: 0, running: true, next_check_at: nextCheck(sent), ...stamp('bite') });
  logEvent('slip', '');
}
export function confirmStopped() {
  if (!finger.get().canAnswer) return;
  const s = st();
  const streak = s.streak + 1;
  const sent = s.reminders_sent + 1;
  hideReminder();
  write({ streak, best_streak: Math.max(s.best_streak, streak), reminders_sent: sent, running: true, next_check_at: nextCheck(sent), ...stamp('confirm') });
  logEvent('hold', '');
}
function commitSlip() {
  if (!finger.get().canAnswer) return;
  const ids = Object.keys(finger.get().selected).filter((k) => finger.get().selected[k]);
  logBite();
  for (const id of ids) logEvent('tag', id);
  hideReminder();
}
export function choose(habit: string) {
  if (!finger.get().canAnswer) return;
  const id = String(habit || '');
  if (id === '' || id === 'none') return confirmStopped();
  const next = { ...finger.get().selected };
  if (next[id]) delete next[id];
  else next[id] = true;
  finger.patch({ selected: next });
}

/** The Hyprland click bind: left half of a screen = slip, right half = held; the card and the info strip are ignored. */
export function onPointer(x: number, y: number) {
  if (!onScreen() || !finger.get().canAnswer) return;
  for (const m of hypr.get().monitors) {
    if (x < m.x || y < m.y || x >= m.x + m.width || y >= m.y + m.height) continue;
    if (isInfoMonitor(m)) return;
    const cx = m.x + m.width / 2;
    const cy = m.y + m.height / 2;
    if (x >= cx - 240 && x < cx + 240 && y >= cy - 180 && y < cy + 180) return;
    if (x - m.x < m.width / 2) commitSlip();
    else confirmStopped();
    return;
  }
}
// Config.infoBarScreenMatcher: the narrow strip
export const isInfoMonitor = (m: { width: number; height: number }) => !!m.width && !!m.height && (m.width / m.height < 0.5 || m.width < 700);

function ensureArmed() {
  const s = st();
  if (!s.running) return;
  if (s.next_check_at != null && !isNaN(parseDue(s.next_check_at))) return;
  write({ next_check_at: nextCheck(s.reminders_sent), ...stamp('rearm') });
}

// The driver: armed while tracking with a due time and no nag showing; fires one nag.
export const fingerDriver = createStore({}, () => {
  ensureArmed();
  const stopFile = fingerFile.subscribe(() => ensureArmed());
  const stop = every(() => {
    const s = st();
    if (!s.running || s.next_check_at == null || finger.get().active) return;
    const due = parseDue(s.next_check_at);
    if (isNaN(due) || Date.now() < due) return;
    write(stamp('remind'));
    showReminder();
  }, 1000);
  return () => {
    stop();
    stopFile();
  };
}, 2000);

// today's marks for the bar popup (dump is read-only)
export const fingerToday = createStore({ day: '', marks: [] as any[], counts: {} as Record<string, number> }, () => {
  const dump = async () => {
    const d = new Date();
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    try {
      const parsed = JSON.parse((await runCmd([py, logScript, 'dump', ds, logDb])).trim());
      if (parsed && typeof parsed === 'object') fingerToday.set(parsed);
    } catch {}
  };
  void dump();
  return every(() => void dump(), 60_000);
}, 2000);

ipcHandler('fingerbite', {
  check: () => showReminder(),
  admit: () => commitSlip(),
  confirm: () => confirmStopped(),
  dismiss: () => confirmStopped(),
  click: (x, y) => onPointer(Number(x), Number(y)),
  tag: (h) => choose(h ?? ''),
  choose: (h) => choose(h ?? ''),
  start: () => write({ running: true, next_check_at: nextCheck(st().reminders_sent), ...stamp('start') }),
  stop: () => write({ running: false, ...stamp('stop') }),
  status: () => {
    const s = st();
    const due = parseDue(s.next_check_at);
    const f = finger.get();
    return `active=${f.active} onScreen=${onScreen()} running=${s.running} streak=${s.streak}/${s.best_streak} reminders=${s.reminders_sent} lock=${f.lockRemaining} can_answer=${f.canAnswer} due_in=${isNaN(due) ? 'none' : Math.round((due - Date.now()) / 1000) + 's'} next=${s.next_check_at || 'null'}`;
  },
});
