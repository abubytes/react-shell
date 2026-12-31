// One trial inside a private dbus-run-session: the port's notifications.ts (which starts
// scripts/notifd.py on this bus) plus a sender (notif-client.py). JSON lines on stdin,
// "@@<json>" answers on stdout. Started by notif-server.tear.ts.
import { join } from 'node:path';
const N = await import('../../src/rice/notifications.ts');
const client = Bun.spawn(['python3', '-I', join(import.meta.dir, 'notif-client.py')], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
const sent = new Map<string, (m: any) => void>();
const open = new Set<number>();            // ids the sender holds open (no NotificationClosed yet)
const events: any[] = [];
let last = Date.now();
(async () => {
  let buf = '';
  for await (const chunk of client.stdout as any) {
    buf += new TextDecoder().decode(chunk);
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); last = Date.now();
      if (m.tag !== undefined) { if (m.id) open.add(m.id); sent.get(m.tag)?.(m); sent.delete(m.tag); }
      else if (m.closed !== undefined) { open.delete(m.closed); events.push(m); }
      else if (m.action !== undefined) events.push(m);
      else if (m.ready) sent.get('ready')?.(m);
    }
  }
})();
await new Promise((r) => sent.set('ready', r));
const toClient = (line: string) => { client.stdin.write(line + '\n'); client.stdin.flush(); };
N.onNotif('arrived', () => { last = Date.now(); });
N.onNotif('closed', () => { last = Date.now(); });
const say = (x: unknown) => process.stdout.write('@@' + JSON.stringify(x) + '\n');
await Bun.sleep(300); // notifd owns the name
say({ ready: true });
let tag = 0;
const find = (id: number) => N.notif.get().list.find((n) => n.id === id);
for await (const line of console) {
  const m = JSON.parse(line);
  if (m.op === 'notify') {
    const t = String(tag++);
    const p = new Promise((r) => sent.set(t, r));
    toClient(`notify ${t} ${m.rid} ${m.resident ? 1 : 0}`);
    say(await p);
  } else if (m.op === 'close') {
    const t = String(tag++);
    const p = new Promise((r) => sent.set(t, r));
    toClient(`close ${t} ${m.id}`);
    say(await p);
  } else if (m.op === 'dismiss') { N.dismiss(find(m.id)); say({ ok: !!find(m.id) }); }
  else if (m.op === 'invoke') { say({ ok: N.invoke(find(m.id), 'default') }); }
  else if (m.op === 'expire') { N.expire(find(m.id)); say({ ok: true }); }
  else if (m.op === 'quiet') { say({ idle: Date.now() - last }); }
  else if (m.op === 'observe') {
    say({ shown: N.notif.get().list.map((n) => n.id).sort((a, b) => a - b), open: [...open].sort((a, b) => a - b),
          resident: N.notif.get().list.filter((n) => n.resident).map((n) => n.id).sort((a, b) => a - b), events: events.splice(0) });
  }
}
