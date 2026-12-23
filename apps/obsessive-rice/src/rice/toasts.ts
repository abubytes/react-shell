// services/Toasts.qml: the arrival cards and their clocks.
// user intent (QML) -> something arriving must be impossible to miss: a large card at
// the top right for a few seconds; one pop-up at a time, the rest wait in arrival order
// and none is lost; a card that times out changes nothing in the centre (still unread).
// Strategy here: the same engine. Cards are plain objects mutated in place and the
// store's `rev` bumps on every change; the drawing is popups/Toasts.tsx.
import { createStore } from '@react-shell/services';
import { popups } from './popups.ts';
import * as N from './notifications.ts';
import { blockerAnnounce, blockerResolve, blockerSnooze, blockers, snoozeMinutes, vmIsPlaying, vmItems, vmOpenReader, vmPlay, vmRun, vmSetOpen, voicemailFile, voiceUi } from './voicemail.ts';
import { ipcHandler } from './ipc.ts';
import { act } from './stores.ts';
import { iconsPath } from './env.ts';
import { prayerKeyOf } from '../theme.ts';
import { OAlarm, oalarmVersion, callOAlarm } from './oalarm.ts';

const defaultMs = 8000, lowMs = 5000, transientMs = 4000, voiceMs = 12000, minMs = 2500, pairMs = 20000;

export interface Toast {
  key: number;
  notif: N.Notif | null;
  voiceId: string;
  alarmId: string;
  blockerId: string;
  link: string;
  app: string;
  title: string;
  body: string;
  image: string;
  icon: string;
  urgency: number;
  buttons: { id: string; text: string }[];
  at: number;
  total: number;            // 0 = stays until handled
  left: number;
  pulse: number;            // bumps when the content is new: the card flashes
  entered: boolean;         // it has already slid in once
  popupKey: string;
}
export const sticky = (t: Toast) => t.total <= 0;
export const isVoice = (t: Toast) => t.voiceId !== '';
export const isBlocker = (t: Toast) => t.blockerId !== '';
export const voiceOf = (t: Toast) => (isVoice(t) ? vmItems().find((m: any) => m.id === t.voiceId) ?? null : null);
export const speaking = (t: Toast) => isVoice(t) && vmIsPlaying(t.voiceId, '');

let seq = 0, keys = 0;
const make = (p: Partial<Toast> = {}): Toast => ({
  key: ++keys, notif: null, voiceId: '', alarmId: '', blockerId: '', link: '', app: '', title: '', body: '', image: '', icon: '',
  urgency: 1, buttons: [], at: 0, total: 0, left: 0, pulse: 0, entered: false, popupKey: '', ...p,
});

export const toasts = createStore({ list: [] as Toast[], hovered: false, rev: 0 });
const bump = (p: Partial<{ list: Toast[]; hovered: boolean }> = {}) => { const s = toasts.get(); toasts.set({ ...s, ...p, rev: s.rev + 1 }); };

// user intent -> reading one must not race its timer.
export const held = () => toasts.get().hovered || N.notif.get().centreOpen;
export function shown(): Toast | null {
  const key = popups.get().current;
  return toasts.get().list.find((t) => t.popupKey === key) ?? null;
}
export const hiddenCount = () => toasts.get().list.length - (shown() ? 1 : 0);
export const setHovered = (b: boolean) => { if (toasts.get().hovered !== b) { bump({ hovered: b }); onHeld(); } };

const find = (test: (t: Toast) => boolean) => toasts.get().list.find(test) ?? null;
function push(t: Toast) {
  if (t.popupKey === '') t.popupKey = 'toast:' + ++seq;
  bump({ list: [t, ...toasts.get().list.filter((x) => x !== t)] });
  popups.request(t.popupKey);
  queueMicrotask(sweep);
}
export function hide(t: Toast) {
  if (!toasts.get().list.includes(t)) return;
  bump({ list: toasts.get().list.filter((x) => x !== t) });
  popups.release(t.popupKey);
  queueMicrotask(sweep);
}
export function hideAll() { for (const t of toasts.get().list.slice()) if (!isBlocker(t)) hide(t); }

// A transient notification lives exactly as long as its card.
function sweep() {
  const up = toasts.get().list.map((t) => t.notif);
  for (const n of N.notif.get().list.slice()) if (N.policyOf(n).mode === 'transient' && !up.includes(n)) N.expire(n);
}

// -- notifications ---------------------------------------------------------------------
function lifetime(n: N.Notif): number {
  if (n.urgency === 2) return 0;
  const policy = N.policyOf(n);
  if (policy.timeoutMs > 0) return policy.timeoutMs;
  const ms = Math.round(n.expireTimeout);
  if (policy.mode === 'transient') return ms > 0 ? Math.max(minMs, ms) : transientMs;
  if (ms === 0) return 0;
  if (ms > 0) return Math.max(minMs, ms);
  return n.urgency === 0 ? lowMs : defaultMs;
}
function load(t: Toast, n: N.Notif) {
  t.notif = n;
  t.app = n.appName || n.desktopEntry || 'notification';
  t.title = n.summary || '';
  t.body = n.body || '';
  t.image = N.pictureOf(n);
  t.icon = N.iconOf(n);
  t.urgency = n.urgency;
  t.buttons = N.buttonsOf(n);
  t.at = N.notif.get().arrivalById[n.id] || Date.now();
  t.total = lifetime(n);
  t.left = t.total;
  t.pulse++;
}
function stackTag(n: N.Notif) {
  const h = n.hints || {};
  const tag = (h['x-canonical-private-synchronous'] || h['x-dunst-stack-tag'] || '') as string;
  return tag ? (n.appName || '') + '\n' + tag : '';
}
function offer(n: N.Notif) {
  if (N.silent() || N.policyOf(n).mode === 'silent' || N.centreShows(n)) return;
  const pair = pairOf('voice', n.appName, n.summary);
  if (pair) {
    const v = find((t) => t.voiceId === pair.id);
    if (v) v.notif = n;
    return;
  }
  const tag = stackTag(n);
  const same = tag ? find((t) => !!t.notif && !isVoice(t) && stackTag(t.notif) === tag) : null;
  const t = same || make();
  load(t, n);
  push(t);
}
N.onNotif('arrived', (n: N.Notif) => { offer(n); queueMicrotask(sweep); note('notif', n.id, n.appName, n.summary); });
N.onNotif('refreshed', (n: N.Notif) => {
  const t = find((x) => x.notif?.id === n.id);
  queueMicrotask(sweep);
  if (t && isVoice(t)) return;
  if (t && N.policyOf(n).mode === 'silent') hide(t);
  else if (t) { load(t, n); bump(); }
  else offer(n);
});
N.onNotif('closed', (n: N.Notif) => {
  const t = find((x) => x.notif?.id === n.id);
  if (!t) return;
  t.notif = null;
  if (!isVoice(t)) hide(t);
});
N.onNotif('centreOpen', (open: boolean) => {
  onHeld();
  if (!open) return;
  for (const t of toasts.get().list.slice()) if (!sticky(t) && !isVoice(t)) hide(t);
});

// -- voicemails ------------------------------------------------------------------------
// A nudge sends a notification and a voicemail for one event: one card.
let recent: { kind: string; id: unknown; key: string; at: number }[] = [];
const keyOf = (from: string, title: string) => {
  const clean = (s: string) => String(s || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return clean(from) + '\n' + clean(title).slice(0, 150);
};
function note(kind: string, id: unknown, from: string, title: string) {
  const now = Date.now();
  recent = recent.filter((r) => now - r.at < pairMs).concat([{ kind, id, key: keyOf(from, title), at: now }]);
}
function pairOf(kind: string, from: string, title: string) {
  const key = keyOf(from, title), now = Date.now();
  return recent.find((r) => r.kind === kind && r.key === key && now - r.at < pairMs) ?? null;
}
let knownVoice: Record<string, boolean> | null = null;
function scanVoice() {
  const items = vmItems();
  const seen: Record<string, boolean> = {};
  for (const m of items) seen[m.id] = true;
  const before = knownVoice;
  knownVoice = seen;
  if (before) for (const m of items.slice().reverse()) if (!before[m.id]) voiceArrived(m);
  for (const t of toasts.get().list.slice()) {
    if (!isVoice(t)) continue;
    const m = voiceOf(t);
    if (!m || m.done) hide(t);
    else if (m.read) t.left = Math.min(t.left, minMs);
  }
  bump();
}
function voiceArrived(m: any) {
  if (m.read || m.done || m.project === 'blocker') return;
  const pair = pairOf('notif', m.from, m.title);
  note('voice', m.id, m.from, m.title);
  if (m.quiet || voicemailFile.get().data.dnd || voiceUi.get().open || N.silent()) return;
  let t = pair ? find((x) => !!x.notif && x.notif.id === pair.id) : null;
  if (pair && !t) return;
  if (!t) { t = make(); t.pulse++; }
  t.voiceId = m.id;
  t.app = m.from + (m.project ? ' · ' + m.project : '');
  t.title = m.title;
  t.body = m.body || (m.brief !== m.title ? m.brief : '');
  t.buttons = [];
  t.at = Date.parse(m.created_at) || Date.now();
  if (!pair || !sticky(t)) { t.total = voiceMs; t.left = t.total; }
  push(t);
}
voicemailFile.subscribe(scanVoice);
// The centre and the voicemail inbox share the left column: one open closes the other.
N.setVoicemailCloser(() => { if (voiceUi.get().open) vmSetOpen(false); });
voiceUi.subscribe(() => { if (voiceUi.get().open) N.closeCentre(); });
voiceUi.subscribe(() => { if (voiceUi.get().open) for (const t of toasts.get().list.slice()) if (isVoice(t)) hide(t); });

// -- blockers ----------------------------------------------------------------------------
function blockerButtons(b: any) {
  const out = snoozeMinutes.map((m) => ({ id: 'snooze:' + m, text: m < 60 ? m + ' min' : m / 60 + ' h' }));
  if (b.link) out.push({ id: 'open', text: 'open' });
  out.push({ id: 'resolve', text: 'resolved' });
  return out;
}
function scanBlockers() {
  const due: Record<string, boolean> = {};
  for (const b of blockers.get().due) {
    due[b.id] = true;
    let t = find((x) => x.blockerId === b.id);
    const fresh = !t;
    if (!t) t = make({ blockerId: b.id });
    t.app = 'Jilad';
    t.title = b.title || '';
    t.body = b.ask || '';
    t.link = b.link || '';
    t.urgency = b.severity === 'critical' ? 2 : 1;
    t.buttons = blockerButtons(b);
    t.at = Date.parse(b.snoozed_until || b.created_at) || Date.now();
    t.total = 0;
    t.left = 0;
    if (fresh) { t.pulse++; push(t); }
  }
  for (const t of toasts.get().list.slice()) if (isBlocker(t) && !due[t.blockerId]) hide(t);
  bump();
}
blockers.subscribe(scanBlockers);
const openUrl = (u: string) => act('open url', ['xdg-open', u]);
function pressBlocker(t: Toast, id: string) {
  if (id === 'resolve') { blockerResolve(t.blockerId); hide(t); return; }
  if (id === 'open') { if (t.link) openUrl(t.link); return; }
  const m = Number(String(id).split(':')[1]) || snoozeMinutes[0]!;
  blockerSnooze(t.blockerId, m);
  hide(t);
}


// -- gentle alarms (prayers) ------------------------------------------------------------------
// user intent (QML) -> at prayer time "a small notification on the side", not the alarm
// takeover: his work goes on. The card follows the ring in alarms.json: up while the tone
// plays, "stop" ends the tone (OAlarm.dismiss, dry-run in tests), and it goes by itself
// shortly after the ring ends. Once per ring: one that was put away stays away.
let alarmsUp: Record<string, boolean> = {};
function scanAlarms() {
  const up: Record<string, boolean> = {};
  for (const a of OAlarm.gentleRinging || []) {
    up[a.id] = true;
    if (alarmsUp[a.id] || N.silent()) continue;
    const key = a.source ? a.source.key : '';
    const name = String(a.label || key || 'alarm');
    const pk = prayerKeyOf(key || name);
    push(make({ alarmId: a.id, app: OAlarm.isPrayer(a) ? 'prayer' : 'alarm', title: name.charAt(0).toUpperCase() + name.slice(1), image: pk ? `${iconsPath}prayer/${pk}.svg` : '', buttons: [{ id: 'stop', text: 'stop' }], at: Date.parse(a.ring_at) || Date.now() }));
  }
  alarmsUp = up;
  for (const t of toasts.get().list) {
    if (t.alarmId === '' || up[t.alarmId] || !sticky(t)) continue;
    t.buttons = [];
    t.total = defaultMs;
    t.left = minMs;
  }
  bump();
  recount();
}
let gentleSig = '';
oalarmVersion.subscribe(() => { const sig = (OAlarm.gentleRinging || []).map((a: any) => a.id).join(','); if (sig !== gentleSig) { gentleSig = sig; scanAlarms(); } });
function stopAlarm(t: Toast) {
  hide(t);
  if ((OAlarm.gentleRinging || []).some((a: any) => a.id === t.alarmId)) callOAlarm('dismiss', t.alarmId);
}

// -- what the buttons do -------------------------------------------------------------------
export function activate(t: Toast) {
  if (isBlocker(t)) { if (t.link) openUrl(t.link); return; }
  if (isVoice(t)) { openVoice(t); return; }
  const n = t.notif;
  hide(t);
  if (n) N.invoke(n, 'default');
}
export function press(t: Toast, id: string) {
  if (isBlocker(t)) { pressBlocker(t, id); return; }
  if (t.alarmId && id === 'stop') { stopAlarm(t); return; }
  const n = t.notif;
  hide(t);
  if (n) N.invoke(n, id);
}
export function dismiss(t: Toast) {
  if (isBlocker(t)) { pressBlocker(t, 'snooze:' + snoozeMinutes[0]); return; }
  if (t.alarmId) { stopAlarm(t); return; }
  const n = t.notif;
  hide(t);
  if (n) N.dismiss(n);
}
export function openVoice(t: Toast) {
  const id = t.voiceId;
  dismiss(t);
  vmSetOpen(true);
  vmOpenReader(id);
}
export function playVoice(t: Toast) {
  const v = voiceOf(t);
  if (speaking(t)) vmRun(['stop']);
  else if (v && v.has_long) vmPlay(t.voiceId);
  else vmRun(['play', t.voiceId, '--kind', 'brief']);
}

// -- clocks ---------------------------------------------------------------------------------
// One slow tick, only for the card on screen and only while it counts.
let lastTick = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastShown: Toast | null = null;
function topUp() {
  const t = shown();
  if (t && !sticky(t)) t.left = Math.max(t.left, Math.min(t.total, minMs));
}
function onHeld() { if (!held()) topUp(); recount(); }
function recount() {
  const t = shown();
  if (t !== lastShown) {
    lastShown = t;
    topUp();
    if (t && isBlocker(t)) blockerAnnounce(t.blockerId);
  }
  const counting = !held() && !!t && !sticky(t);
  if (counting && !timer) {
    lastTick = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(500, now - lastTick);
      lastTick = now;
      const c = shown();
      if (!c || sticky(c)) return;
      if (speaking(c)) { c.left = Math.max(c.left, minMs); return; }
      c.left -= dt;
      if (c.left <= 0) hide(c);
      else bump();
    }, 100);
  } else if (!counting && timer) {
    clearInterval(timer);
    timer = null;
  }
}
popups.subscribe(recount);
toasts.subscribe(recount);

if (vmItems().length > 0) scanVoice();

ipcHandler('toasts', {
  status: () => JSON.stringify({
    up: toasts.get().list.length, hidden: hiddenCount(), held: held(),
    cards: (shown() ? [shown()!] : []).map((t) => ({ app: t.app, title: t.title, voice: t.voiceId, notif: t.notif ? t.notif.id : 0, sticky: sticky(t), leftMs: Math.round(t.left), blocker: t.blockerId })),
  }),
  clear: () => { hideAll(); return 'ok'; },
});
