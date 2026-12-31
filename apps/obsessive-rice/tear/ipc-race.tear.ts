// The racing half of ipc-mix: only the toggles, so rounds of identical calls are common
// (concurrency 3). The port gets them at once, Quickshell one by one (see ipc-mix.tear.ts).
import { expect, test, type Choice } from '@anomaly/tear/mbt';
import { C, shells } from './ipc-mix.tear.ts';

type Act = { t: string; f: string; a?: string[] };
type Reply = { ref: unknown; cand: unknown; raced: boolean; refAll?: string[]; candAll?: string[] };
export default test<Act, {}, { shells: typeof shells }>({
  id: 'ipc-race-vs-quickshell',
  maxSteps: 8,
  concurrency: 3,
  hosts: { shells },
  choices(): Choice<Act>[] {
    return [C('promptduck', 'toggle'), C('policypause', 'toggle'), C('focusmode', 'toggle'), C('limbo', 'toggle')];
  },
  act(w, a) { w.hosts.shells.send(a); },
  reply(_w, _sent, r) {
    const { ref, cand, raced, refAll, candAll } = r as Reply;
    if (!raced) expect(cand, 'reply-matches-quickshell').toEqual(ref);
    else expect(candAll, 'raced-replies-match-sequential-quickshell').toEqual(refAll);
  },
  check(w) {
    for (const [t, v] of Object.entries(w.snapshots.shells as Record<string, { ref: unknown; cand: unknown }>)) expect(v.cand, `${t}-status-matches-quickshell`).toEqual(v.ref);
  },
});
