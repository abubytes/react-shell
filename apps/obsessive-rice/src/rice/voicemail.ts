// services/Voicemail.qml + services/Blockers.qml: read-only views of the files their CLIs own.
// user intent (QML) -> voicemaild (scripts/voicemail/voicemail.py) owns state, TTS and
// playback, blockers.py owns state/blockers.json; the shell only watches and sends
// actions back through the same CLIs. Strategy here: the same, with every CLI call
// going through act(), so a dry run never plays, marks or resolves anything.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { repoPath, statePath } from './env.ts';
import { act, jsonFile } from './stores.ts';
import { ipcHandler } from './ipc.ts';

// -- voicemail -------------------------------------------------------------------------
const vmScript = join(repoPath, 'scripts/voicemail/voicemail.py');
export const voicemailFile = jsonFile(join(statePath, 'voicemail/index.json'),
  { items: [] as any[], unread: 0, dnd: false, playing: null as null | { id: string; kind: string } }, 15_000);
export const voiceUi = createStore({ open: false, readerId: '' });

export const vmItems = () => voicemailFile.get().data.items || [];
export const vmIsPlaying = (id: string, kind: string) => {
  const p = voicemailFile.get().data.playing;
  return !!p && p.id === id && (!kind || p.kind === kind);
};
export const vmRun = (args: string[]) => act('voicemail ' + args[0], ['python3', vmScript, ...args]);
export const vmPlay = (id: string) => (vmIsPlaying(id, 'long') ? vmRun(['stop']) : vmRun(['play', id]));
export const vmStop = () => vmRun(['stop']);
export const vmMarkRead = (id: string) => vmRun(['read', id]);
export const vmDone = (id: string) => {
  if (voiceUi.get().readerId === id) voiceUi.set({ ...voiceUi.get(), readerId: '' });
  vmRun(['done', id]);
};
export const vmRemove = (id: string) => {
  if (voiceUi.get().readerId === id) voiceUi.set({ ...voiceUi.get(), readerId: '' });
  vmRun(['delete', id]);
};
export const vmToggleDnd = () => vmRun(['dnd', voicemailFile.get().data.dnd ? 'off' : 'on']);
export const vmOpenReader = (id: string) => { voiceUi.set({ ...voiceUi.get(), readerId: id }); vmMarkRead(id); };
export const vmSetOpen = (open: boolean) => voiceUi.set({ open, readerId: open ? voiceUi.get().readerId : '' });
export const vmToggle = () => vmSetOpen(!voiceUi.get().open);

ipcHandler('voicemail', {
  toggle: () => { vmToggle(); return 'open=' + voiceUi.get().open; },
  show: (id: string) => { voiceUi.set({ open: true, readerId: id }); return 'ok'; },
  status: () => {
    const d = voicemailFile.get().data;
    return `open=${voiceUi.get().open} unread=${d.unread || 0} items=${(d.items || []).length} dnd=${!!d.dnd} playing=${JSON.stringify(d.playing || null)}`;
  },
});

// -- blockers --------------------------------------------------------------------------
const blockersCli = join(repoPath, 'scripts/blockers/blockers.py');
export const blockersFile = jsonFile(join(statePath, 'blockers.json'), { version: 1, blockers: [] as any[] });
export const snoozeMinutes = [10, 30, 60];
const runB = (args: string[]) => act('blockers ' + args[0], ['python3', blockersCli, ...args]);
export const blockerSnooze = (id: string, m: number) => runB(['snooze', id, String(m), '--by', 'owner']);
export const blockerResolve = (id: string) => runB(['resolve', id, '--by', 'owner']);
export const blockerAnnounce = (id: string) => runB(['announce', id]);

// Due = open and not snoozed. Wakes exactly when the next snooze ends, not on a loop.
export const blockers = createStore({ due: [] as any[], open: 0 }, () => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const rearm = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const now = Date.now();
    const open = (blockersFile.get().data.blockers || []).filter((b: any) => b && b.status === 'open');
    const due = open.filter((b: any) => !b.snoozed_until || Date.parse(b.snoozed_until) <= now);
    blockers.set({ due, open: open.length });
    let next = Infinity;
    for (const b of open) {
      const t = b.snoozed_until ? Date.parse(b.snoozed_until) : NaN;
      if (t > now) next = Math.min(next, t);
    }
    if (next !== Infinity) timer = setTimeout(rearm, Math.max(1000, Math.min(next - now + 500, 2147483000)));
  };
  rearm();
  const off = blockersFile.subscribe(rearm);
  return () => { off(); if (timer) clearTimeout(timer); };
});
