// One trial's port process: the real rice/life.ts with a temp state dir. Reads JSON
// lines on stdin, answers "@@<json>" lines on stdout. Started by life-queue.tear.ts.
const { lifeView, setTaskStatus, setOnPlate, addPlateTasks, pendingFile } = await import('../../src/rice/life.ts');
const { lifeFile } = await import('../../src/info/TaskList.tsx');
// the panel is on screen: something watches the life projection and the queue
lifeFile.subscribe(() => {});
pendingFile.subscribe(() => {});
const say = (x: unknown) => process.stdout.write('@@' + JSON.stringify(x) + '\n');
say({ ready: true });
const fns: Record<string, (a: any) => unknown> = {
  status: (a) => setTaskStatus(a.id, a.value),
  plate: (a) => setOnPlate(a.id, a.on),
  add: (a) => addPlateTasks(a.text),
};
for await (const line of console) {
  const m = JSON.parse(line);
  if (m.op === 'observe') {
    say({ queue: (pendingFile.get().data.queue || []).map((e: any) => ({ kind: e.kind, page_id: e.page_id, value: e.value, state: e.state })),
          tasks: lifeView().tasks.map((t: any) => ({ id: t.id, status: t.status, on_plate: !!t.on_plate })) });
  } else if (m.op === 'clicks') {
    for (const c of m.clicks) { if (c.gap) await Bun.sleep(c.gap); fns[c.fn]!(c); }
    say({ ok: true });
  }
}
