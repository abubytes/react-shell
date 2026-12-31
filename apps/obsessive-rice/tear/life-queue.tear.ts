// Model test of the port's life mutation queue (rice/life.ts = services/Life.qml):
// enqueue -> 600 ms coalesce -> one shell_write.py batch -> reconcile on the refreshed
// life.json. Each trial runs the real life.ts in a fresh Bun process on a temp state
// dir; LIFE_PYTHON is a stand-in (fakes/fake-life.ts) for shell_write.py and
// projection.py, so life.db is never touched. Contract (Life.qml): with a writer that
// succeeds, once quiet nothing is left pending, the queue drains, and the database and
// the list both show the last value clicked.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, g, generated, host, test, type Choice } from '@anomaly/tear/mbt';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const RICE = process.env.HC_RICE_ROOT || join(process.env.HOME!, 'code/obsessive-rice');
const TASKS = ['t1', 't2'];

type Click = { fn: 'status'; id: string; value: string; gap: number } | { fn: 'plate'; id: string; on: boolean; gap: number };
type Act = { op: 'clicks'; slow: boolean; clicks: Click[] };
type Snap = { queue: any[]; tasks: { id: string; status: string; on_plate: boolean }[]; db: { id: string; status: string; on_plate: boolean }[]; writes: unknown[] };
interface State { last: Record<string, { status: string; on_plate: boolean }> }

interface Child { dir: string; proc: ReturnType<typeof Bun.spawn>; next: () => Promise<any> }

async function spawnChild(): Promise<Child> {
  const dir = mkdtempSync(join(tmpdir(), 'tear-life-'));
  for (const d of ['state/runtime', 'run', 'home']) mkdirSync(join(dir, d), { recursive: true });
  const tasks = TASKS.map((id) => ({ id, title: 'task ' + id, status: 'todo', on_plate: false, project_ids: [] }));
  writeFileSync(join(dir, 'db.json'), JSON.stringify({ tasks }));
  writeFileSync(join(dir, 'state/runtime/life.json'), JSON.stringify({ tasks, agent_ops: [], stories: [], projects: [] }));
  writeFileSync(join(dir, 'state/runtime/life-pending.json'), JSON.stringify({ queue: [] }));
  const env: Record<string, string> = {
    PATH: process.env.PATH!, LANG: 'C.UTF-8', HOME: join(dir, 'home'), XDG_RUNTIME_DIR: join(dir, 'run'),
    RICE_ROOT: RICE, RICE_STATE_DIR: join(dir, 'state'), RICE_ENV_FILE: '/dev/null',
    LIFE_PYTHON: join(HERE, 'fakes/fake-life-python'), FAKE_LIFE_DIR: dir, NODE_ENV: 'production',
  };
  const proc = Bun.spawn(['nice', '-n', '19', 'taskset', '-c', '4,5', 'bun', join(HERE, 'fakes/life-child.ts')], { env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  const reader = proc.stdout.getReader();
  let buf = '';
  const next = async (): Promise<any> => {
    for (;;) {
      const nl = buf.indexOf('\n');
      if (nl >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.startsWith('@@')) return JSON.parse(line.slice(2)); continue; }
      const { value, done } = await reader.read();
      if (done) throw new Error('life child exited');
      buf += new TextDecoder().decode(value);
    }
  };
  await next(); // ready
  return { dir, proc, next };
}
const send = async (c: Child, m: unknown) => { (c.proc.stdin as any).write(JSON.stringify(m) + '\n'); (c.proc.stdin as any).flush(); return c.next(); };
const rd = (c: Child, f: string, d: string) => { try { return readFileSync(join(c.dir, f), 'utf8'); } catch { return d; } };

const life = host<Child, Act, unknown, Snap>({
  open: () => spawnChild(),
  async act(c, a) {
    writeFileSync(join(c.dir, 'writer-delay-ms'), a.slow ? '1000' : '0');
    return send(c, { op: 'clicks', clicks: a.clicks });
  },
  // quiet = no writer ran or is running for longer than the 600 ms coalesce window
  async settle(c) {
    let runs = rd(c, 'writer-runs', '0'), calm = 0;
    for (let i = 0; i < 40 && calm < 2; i++) {
      await Bun.sleep(700);
      const now = rd(c, 'writer-runs', '0');
      calm = now === runs && !existsSync(join(c.dir, 'writer-busy')) ? calm + 1 : 0;
      runs = now;
    }
  },
  async observe(c) {
    const s = await send(c, { op: 'observe' });
    const db = JSON.parse(rd(c, 'db.json', '{"tasks":[]}')).tasks.map((t: any) => ({ id: t.id, status: t.status, on_plate: !!t.on_plate }));
    return { ...s, db, writes: JSON.parse(rd(c, 'writes.json', '[]')) };
  },
  close(c) { c.proc.kill(); rmSync(c.dir, { recursive: true, force: true }); },
});

const click = g.oneOf(
  g.object({ fn: g.constant('status' as const), id: g.element(TASKS), value: g.element(['todo', 'doing', 'done']), gap: g.element([0, 300, 900]) }),
  g.object({ fn: g.constant('plate' as const), id: g.element(TASKS), on: g.bool(), gap: g.element([0, 300, 900]) }),
);

export default test<Act, State, { life: typeof life }>({
  id: 'life-queue',
  maxSteps: 6,
  hosts: { life },
  state: () => ({ last: Object.fromEntries(TASKS.map((id) => [id, { status: 'todo', on_plate: false }])) }),
  choices(): Choice<Act>[] {
    return [generated('clicks', g.object({ op: g.constant('clicks' as const), slow: g.bool(), clicks: g.array(click, { minLen: 1, maxLen: 3 }) }))] as Choice<Act>[];
  },
  act(w, a) {
    for (const c of a.clicks) {
      const t = w.state.last[c.id]!;
      if (c.fn === 'status') t.status = c.value; else t.on_plate = c.on;
    }
    w.hosts.life.send(a);
  },
  check(w) {
    const s = w.snapshots.life as Snap;
    expect(s.queue.filter((e) => e.state === 'pending'), 'no-stranded-pending').toEqual([]);
    expect(s.db, 'db-has-last-click').toEqual(TASKS.map((id) => ({ id, ...w.state.last[id]! })));
    expect(s.tasks.map((t) => ({ id: t.id, status: t.status })), 'list-shows-last-status').toEqual(TASKS.map((id) => ({ id, status: w.state.last[id]!.status })));
    expect(s.queue, 'queue-drains').toEqual([]);
  },
});
