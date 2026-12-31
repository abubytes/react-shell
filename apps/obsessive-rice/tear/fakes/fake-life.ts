// Stand-in for LIFE_PYTHON: called as `<this> shell_write.py --payload P` or
// `<this> projection.py --out life.json`. The "database" is $FAKE_LIFE_DIR/db.json; the
// real scripts and life.db are never run. Behaviour knobs (files the test writes):
// writer-delay-ms, writer-exit. writer-runs counts writer starts, writer-busy marks one running.
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.FAKE_LIFE_DIR!;
const rd = (f: string, d: string) => { try { return readFileSync(join(dir, f), 'utf8').trim(); } catch { return d; } };
const [script, flag, file] = process.argv.slice(2);
const db = JSON.parse(rd('db.json', '{"tasks":[]}'));
const project = () => writeFileSync(join(dir, 'state/runtime/life.json'), JSON.stringify({ tasks: db.tasks, agent_ops: [], stories: [], projects: [] }));
if (script!.endsWith('projection.py')) { project(); process.exit(0); }
if (!script!.endsWith('shell_write.py') || flag !== '--payload') process.exit(3);
writeFileSync(join(dir, 'writer-runs'), String(Number(rd('writer-runs', '0')) + 1));
writeFileSync(join(dir, 'writer-busy'), '1');
const delay = Number(rd('writer-delay-ms', '0'));
if (delay) await Bun.sleep(delay);
const exit = Number(rd('writer-exit', '0'));
const updates = JSON.parse(readFileSync(file!, 'utf8')).updates as any[];
const log = JSON.parse(rd('writes.json', '[]'));
log.push(updates.map((u) => [u.kind, u.page_id, u.value]));
writeFileSync(join(dir, 'writes.json'), JSON.stringify(log));
if (exit) { rmSync(join(dir, 'writer-busy'), { force: true }); process.exit(exit); }
const applied: string[] = [], missing: string[] = [];
for (const u of updates) {
  const t = db.tasks.find((x: any) => x.id === u.page_id);
  if (u.kind === 'task-add') { db.tasks.push({ id: u.page_id, title: u.value.title, status: 'todo', on_plate: true, project_ids: [] }); applied.push(u.page_id); }
  else if (!t) missing.push(u.page_id);
  else { if (u.kind === 'task-status') t.status = u.value; if (u.kind === 'task-plate') t.on_plate = !!u.value; applied.push(u.page_id); }
}
writeFileSync(join(dir, 'db.json'), JSON.stringify(db));
project(); // shell_write.py rebuilds life.json after the commit
rmSync(join(dir, 'writer-busy'), { force: true });
console.log(JSON.stringify({ ok: true, applied, missing, batch: 'b' }));
