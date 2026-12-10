#!/usr/bin/env bun
/**
 * What the demo shell costs at rest, and what wakes it. See docs/perf.md.
 *
 *   source scripts/hypr-env.sh && dbus-run-session -- bun packages/perf/src/idle-bench.ts [seconds] [entry]
 *
 * IDLE_SETTLE=<seconds> to wait first (default 10). The JIT goes on compiling for minutes.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../../..');
const seconds = Number(Bun.argv[2] ?? 60);
const entry = resolve(Bun.argv[3] ?? join(ROOT, 'apps/demo-shell/src/entry.wayland.tsx'));
const scratch = mkdtempSync(join(tmpdir(), 'rs-idle-'));
const trace = join(scratch, 'trace.json');

interface Thread { name: string; cpuMs: number; wakeups: number }

function threads(pid: number): Map<string, Thread> {
  const found = new Map<string, Thread>();
  for (const tid of readdirSync(`/proc/${pid}/task`)) {
    try {
      const at = `/proc/${pid}/task/${tid}`;
      const wakeups = /^voluntary_ctxt_switches:\s+(\d+)/m.exec(readFileSync(`${at}/status`, 'utf8'));
      found.set(tid, {
        name: readFileSync(`${at}/comm`, 'utf8').trim(),
        cpuMs: Number(readFileSync(`${at}/schedstat`, 'utf8').split(' ')[0]) / 1e6,
        wakeups: Number(wakeups?.[1] ?? 0),
      });
    } catch {
      // the thread ended
    }
  }
  return found;
}

const child = Bun.spawn([process.execPath, entry, '--duration', String((seconds + 600) * 1000)], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'production', REACT_SHELL_TRACE: trace, REACT_SHELL_DBUS_NOTIFICATIONS: '0' },
  stdout: 'inherit',
  stderr: 'inherit',
});
try {
  await Bun.sleep(Number(process.env.IDLE_SETTLE ?? 10) * 1000);
  const before = threads(child.pid);
  const from = Date.now();
  await Bun.sleep(seconds * 1000);
  const after = threads(child.pid);
  const elapsed = Date.now() - from;

  const perThread = [...after].map(([tid, now]) => {
    const then = before.get(tid);
    return { name: now.name, cpuPercent: ((now.cpuMs - (then?.cpuMs ?? 0)) / elapsed) * 100, wakeupsPerSec: ((now.wakeups - (then?.wakeups ?? 0)) * 1000) / elapsed };
  });
  const total = perThread.reduce((sum, t) => sum + t.cpuPercent, 0);
  console.log(`CPU ${total.toFixed(2)}% of a core over ${seconds} s, load average ${loadavg()[0]!.toFixed(1)}`);
  for (const t of perThread.sort((a, b) => b.cpuPercent - a.cpuPercent).slice(0, 8)) {
    console.log(`  ${t.name.padEnd(18)} ${t.cpuPercent.toFixed(3)}%  ${t.wakeupsPerSec.toFixed(1)} wakeups/s`);
  }

  child.kill();
  await child.exited;
  type Entry = { t: number; surface: string; ms: number; layout: boolean; damage: 'all' | number[][] };
  const frames = (JSON.parse(readFileSync(trace, 'utf8')) as Entry[]).filter((f) => f.t >= from && f.t < from + elapsed);
  console.log(`${(frames.length / seconds).toFixed(2)} frames/s`);
  const kinds = new Map<string, { n: number; ms: number }>();
  for (const f of frames) {
    const key = `${f.surface}  ${f.damage === 'all' ? 'all' : f.damage.map((r) => r.join(',')).join(' + ')}  ${f.layout ? 'layout' : ''}`;
    const kind = kinds.get(key) ?? { n: 0, ms: 0 };
    kind.n++;
    kind.ms += f.ms;
    kinds.set(key, kind);
  }
  for (const [key, { n, ms }] of [...kinds].sort((a, b) => b[1].n - a[1].n).slice(0, 14)) {
    console.log(`  ${(n / seconds).toFixed(2)}/s  ${(ms / n).toFixed(2)} ms  ${key}`);
  }
} finally {
  child.kill();
  await child.exited;
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);
