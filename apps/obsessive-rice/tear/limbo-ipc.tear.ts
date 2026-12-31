// Differential model test: the same `limbo` IPC sequence on Quickshell (ref, the oracle)
// and the port (cand) in the lane's headless pair; replies and status must agree.
import { choice, expect, host, test, type Choice } from '@anomaly/tear/mbt';
import { both, norm } from './shells.ts';

type Act = { fn: 'show' | 'hide' | 'toggle' | 'holdShow' | 'holdHide' | 'screens' | 'status' } | { fn: 'setScreens'; arg: string };
type Reply = { ref: unknown; cand: unknown };
type Snap = { ref: unknown; cand: unknown };

const call = async (a: Act): Promise<Reply> => {
  const r = await both('limbo', a.fn, ...('arg' in a ? [a.arg] : []));
  return { ref: norm(r.ref), cand: norm(r.cand) };
};

const shells = host<null, Act, Reply, Snap>({
  async open() {
    // back to the boot state on both sides: no latch, no hold, laptop
    await call({ fn: 'setScreens', arg: 'laptop' });
    await call({ fn: 'hide' });
    await call({ fn: 'holdHide' });
    return null;
  },
  act: (_x, a) => call(a),
  observe: () => call({ fn: 'status' }),
});

export default test<Act, {}, { shells: typeof shells }>({
  id: 'limbo-ipc-vs-quickshell',
  maxSteps: 10,
  hosts: { shells },
  choices(): Choice<Act>[] {
    return [
      choice<Act>({ fn: 'toggle' }, 2),
      // no `show`: `qs ipc call limbo show` hits the qs CLI's own `show` verb (docs/hc-behaviour.md)
      choice<Act>({ fn: 'hide' }),
      choice<Act>({ fn: 'holdShow' }),
      choice<Act>({ fn: 'holdHide' }),
      choice<Act>({ fn: 'screens' }),
      ...['left', 'right', 'both', 'main', 'laptop', 'bogus'].map((arg) => choice<Act>({ fn: 'setScreens', arg })),
    ];
  },
  act(w, a) { w.hosts.shells.send(a); },
  reply(_w, _sent, r) {
    const { ref, cand } = r as Reply;
    expect(cand, 'reply-matches-quickshell').toEqual(ref);
  },
  check(w) {
    const s = w.snapshots.shells as Snap;
    expect(s.cand, 'status-matches-quickshell').toEqual(s.ref);
  },
});
