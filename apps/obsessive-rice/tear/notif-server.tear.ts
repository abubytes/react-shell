// The port's notification server as a system on a private D-Bus session per trial:
// scripts/notifd.py owns org.freedesktop.Notifications, rice/notifications.ts tracks the
// list, and a sender (fakes/notif-client.py) calls Notify (new, or replacing an id) and
// CloseNotification while the shell dismisses, expires or invokes. Rounds overlap a
// sender call with a shell action. Contract (freedesktop spec, as Quickshell's
// NotificationServer keeps it): once quiet, the shell shows exactly the notifications
// the sender holds open (every close reached the sender as NotificationClosed, and no
// shown one was closed under it); replacing a live id keeps the id.
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, g, generated, host, test, type Choice } from '@anomaly/tear/mbt';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const RICE = process.env.HC_RICE_ROOT || join(process.env.HOME!, 'code/obsessive-rice');
type Act =
  | { op: 'notify'; rid: number; resident: boolean }
  | { op: 'close' | 'dismiss' | 'invoke' | 'expire'; id: number };
type Snap = { shown: number[]; open: number[]; resident: number[]; events: any[] };
interface State { openBefore: number[] }
interface Child { dir: string; proc: ReturnType<typeof Bun.spawn>; next: () => Promise<any>; q: Promise<unknown> }

async function spawnChild(): Promise<Child> {
  const dir = mkdtempSync(join(tmpdir(), 'tear-notif-'));
  for (const d of ['state', 'run', 'home']) mkdirSync(join(dir, d), { recursive: true });
  const env: Record<string, string> = {
    PATH: process.env.PATH!, LANG: 'C.UTF-8', HOME: join(dir, 'home'), XDG_RUNTIME_DIR: join(dir, 'run'),
    RICE_ROOT: RICE, RICE_STATE_DIR: join(dir, 'state'), RICE_ENV_FILE: '/dev/null',
    RICE_PORT_DRY_RUN: '1', RICE_PORT_NOTIFY_DAEMON: '1', NODE_ENV: 'production',
  };
  const proc = Bun.spawn(['nice', '-n', '19', 'taskset', '-c', '4,5', 'dbus-run-session', '--', 'bun', join(HERE, 'fakes/notif-child.ts')], { env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  const reader = proc.stdout.getReader();
  let buf = '';
  const next = async (): Promise<any> => {
    for (;;) {
      const nl = buf.indexOf('\n');
      if (nl >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.startsWith('@@')) return JSON.parse(line.slice(2)); continue; }
      const { value, done } = await reader.read();
      if (done) throw new Error('notif child exited');
      buf += new TextDecoder().decode(value);
    }
  };
  await next();
  return { dir, proc, next, q: Promise.resolve() };
}
// one request at a time on the pipe; the child itself overlaps them (it does not wait
// for the sender's reply before reading the next line only for shell ops)
const send = (c: Child, m: unknown) => { (c.proc.stdin as any).write(JSON.stringify(m) + '\n'); (c.proc.stdin as any).flush(); return c.next(); };

const server = host<Child, Act, any, Snap>({
  open: () => spawnChild(),
  act: (c, a) => send(c, a),
  // overlap: both lines are written before either answer is read
  async round(c, acts) {
    for (const a of acts) (c.proc.stdin as any).write(JSON.stringify(a) + '\n');
    (c.proc.stdin as any).flush();
    const out: any[] = [];
    for (const _ of acts) out.push(await c.next());
    return out;
  },
  async settle(c) { for (let i = 0; i < 30; i++) { const q = await send(c, { op: 'quiet' }); if (q.idle > 400) return; await Bun.sleep(150); } },
  observe: (c) => send(c, { op: 'observe' }),
  close(c) { c.proc.kill(); rmSync(c.dir, { recursive: true, force: true }); },
});

const ID = g.int(1, 4);
export default test<Act, State, { server: typeof server }>({
  id: 'notif-server',
  maxSteps: 12,
  concurrency: 2,
  hosts: { server },
  state: () => ({ openBefore: [] }),
  choices(): Choice<Act>[] {
    return [
      generated('notify', g.object({ op: g.constant('notify' as const), rid: g.int(0, 5), resident: g.bool() }), 3),
      generated('close', g.object({ op: g.constant('close' as const), id: ID })),
      generated('dismiss', g.object({ op: g.constant('dismiss' as const), id: ID })),
      generated('invoke', g.object({ op: g.constant('invoke' as const), id: ID })),
      generated('expire', g.object({ op: g.constant('expire' as const), id: ID })),
    ] as Choice<Act>[];
  },
  act(w, a) { w.state.openBefore = [...((w.snapshots.server as Snap | undefined)?.open ?? [])]; w.hosts.server.send(a); },
  check(w) {
    const s = w.snapshots.server as Snap;
    expect(s.shown, 'shell-shows-what-sender-holds-open').toEqual(s.open);
  },
});
