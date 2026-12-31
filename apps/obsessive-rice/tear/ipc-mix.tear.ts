// Differential model test over several stateful IPC targets at once: the same sequence
// on Quickshell (ref, the oracle) and the port (cand) in the lane's headless pair.
// Concurrent rounds: a round of identical calls (or reads) is sent to the port at once
// (`qs ipc` calls racing) and to Quickshell one after the other, since Quickshell's own
// file-backed toggles lose updates when raced (reported, docs/hc-tear.md). Any order of
// identical calls gives the same state and the same multiset of replies, so the port
// must match the sequential oracle (linearizability). A mixed round runs in the drawn
// order on both sides.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { choice, expect, host, test, type Choice } from '@anomaly/tear/mbt';
import { candSocket, ipc, norm, LANE, type Side } from './shells.ts';

type Act = { t: string; f: string; a?: string[] };
type Reply = { ref: unknown; cand: unknown; raced: boolean; refAll?: string[]; candAll?: string[] };
type Snap = Record<string, { ref: unknown; cand: unknown }>;

// two tasks both sides list. The port runs dry (RICE_PORT_DRY_RUN=1) and Quickshell writes
// its sandbox life.db for real, so no action here may change a task (focus done/fail do).
const ids = (side: Side): string[] => { try { return JSON.parse(readFileSync(join(process.env.HOME!, `.cache/rs-hc/lanes/${LANE}/${side}/state/runtime/life.json`), 'utf8')).tasks.map((t: any) => t.id); } catch { return []; } };
const TASKS: string[] = (() => { const c = new Set(ids('cand')); const both = ids('ref').filter((id) => c.has(id)).slice(0, 2); return both.length === 2 ? both : ['none-1', 'none-2']; })();

const STATUS: Act[] = [
  { t: 'limbo', f: 'status' }, { t: 'promptduck', f: 'status' }, { t: 'policypause', f: 'status' },
  { t: 'focusmode', f: 'status' }, { t: 'focus', f: 'status' },
];
const isRead = (a: Act) => a.f === 'status' || a.f === 'screens';
const one = (side: Side, a: Act) => ipc(side, a.t, a.f, ...(a.a ?? [])).then(norm);
async function run(side: Side, acts: Act[], raced: boolean): Promise<unknown[]> {
  if (raced) return Promise.all(acts.map((a) => (side === 'cand' ? candSocket(a.t, a.f, ...(a.a ?? [])).then(norm) : one(side, a))));
  const out: unknown[] = [];
  for (const a of acts) out.push(await one(side, a));
  return out;
}
async function roundBoth(acts: Act[]): Promise<Reply[]> {
  const raced = acts.length > 1 && (acts.every(isRead) || acts.every((a) => JSON.stringify(a) === JSON.stringify(acts[0])));
  const [ref, cand] = await Promise.all([run('ref', acts, false), run('cand', acts, raced)]);
  const ms = (xs: unknown[]) => xs.map((x) => JSON.stringify(x)).sort();
  return acts.map((_, i) => ({ ref: ref[i], cand: cand[i], raced, ...(raced ? { refAll: ms(ref), candAll: ms(cand) } : {}) }));
}

export const shells = host<null, Act, Reply, Snap>({
  async open() {
    const reset: Act[] = [
      { t: 'limbo', f: 'setScreens', a: ['laptop'] }, { t: 'limbo', f: 'hide' }, { t: 'limbo', f: 'holdHide' },
      { t: 'promptduck', f: 'setEnabled', a: ['false'] }, { t: 'promptduck', f: 'setPercent', a: ['90'] },
      { t: 'policypause', f: 'resume' }, { t: 'focusmode', f: 'release' }, { t: 'focus', f: 'off' },
      ...TASKS.map((id) => ({ t: 'focus', f: 'stop', a: [id] })),
    ];
    for (const a of reset) await roundBoth([a]);
    return null;
  },
  act: async (_x, a) => (await roundBoth([a]))[0]!,
  round: (_x, acts) => roundBoth(acts),
  async observe() {
    const r = await roundBoth(STATUS);
    return Object.fromEntries(STATUS.map((a, i) => [a.t, { ref: r[i]!.ref, cand: r[i]!.cand }]));
  },
});

export const C = (t: string, f: string, a?: string[], w = 1) => choice<Act>(a ? { t, f, a } : { t, f }, w);
export default test<Act, {}, { shells: typeof shells }>({
  id: 'ipc-mix-vs-quickshell',
  maxSteps: 12,
  concurrency: 2,
  hosts: { shells },
  choices(): Choice<Act>[] {
    return [
      C('limbo', 'toggle', undefined, 2), C('limbo', 'holdShow'), C('limbo', 'holdHide'), C('limbo', 'hide'),
      C('limbo', 'setScreens', ['right']), C('limbo', 'setScreens', ['both']), C('limbo', 'screens'),
      C('promptduck', 'toggle', undefined, 3), C('promptduck', 'setEnabled', ['true']), C('promptduck', 'setEnabled', ['false']),
      C('promptduck', 'setPercent', ['150']), C('promptduck', 'setPercent', ['-5']), C('promptduck', 'setPercent', ['42']),
      C('policypause', 'toggle', undefined, 3), C('policypause', 'pause'), C('policypause', 'resume'),
      C('focusmode', 'toggle', undefined, 2), C('focusmode', 'arm'), C('focusmode', 'release'),
      C('focus', 'on'), C('focus', 'off'),
      ...TASKS.flatMap((id) => [C('focus', 'promote', [id], 2), C('focus', 'stop', [id])]),
    ];
  },
  act(w, a) { w.hosts.shells.send(a); },
  reply(_w, _sent, r) {
    const { ref, cand, raced, refAll, candAll } = r as Reply;
    if (!raced) expect(cand, 'reply-matches-quickshell').toEqual(ref);
    else expect(candAll, 'raced-replies-match-sequential-quickshell').toEqual(refAll);
  },
  check(w) {
    const s = w.snapshots.shells as Snap;
    for (const [t, v] of Object.entries(s)) expect(v.cand, `${t}-status-matches-quickshell`).toEqual(v.ref);
  },
});
