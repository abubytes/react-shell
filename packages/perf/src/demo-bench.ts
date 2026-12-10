#!/usr/bin/env bun
/**
 * Measures the demo shell, end to end, on the headless Hyprland. See docs/perf.md.
 *
 *   source scripts/hypr-env.sh && dbus-run-session -- bun packages/perf/src/demo-bench.ts [out.json]
 *
 * The private D-Bus session keeps real notifications and media players out of it.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildVirtualInput, startVirtualInput } from '../../native/test/virtual-input.ts';

interface Frame {
  /** Epoch ms when the frame was committed. */
  t: number;
  surface: string;
  /** Wall-clock ms of layout, damage and painting. */
  ms: number;
  paintMs: number;
  /** CPU time of the process so far. */
  cpuMs: number;
}

const ROOT = resolve(import.meta.dir, '../../..');
const ENTRY = join(ROOT, 'apps/demo-shell/src/entry.wayland.tsx');
const { sleep } = Bun;
const scratch = mkdtempSync(join(tmpdir(), 'rs-perf-'));
const tracePath = join(scratch, 'trace.json');

const round = (n: number, digits = 1) => Number(n.toFixed(digits));
const percentile = (values: number[], p: number) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))]! : NaN;
const load = () => round(loadavg()[0]!);

/** CPU ms used by a process, not counting its children. */
function cpuMs(pid: number): number {
  const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /, '').split(' ');
  return (Number(fields[11]) + Number(fields[12])) * 10; // 100 ticks a second
}
function memory(pid: number): { rssMB: number; pssMB: number } {
  const text = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
  const mb = (key: string) => round(Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(text)?.[1]) / 1024);
  return { rssMB: mb('Rss'), pssMB: mb('Pss') };
}
const hyprctl = (...args: string[]) => Bun.spawnSync(['hyprctl', ...args]).stdout.toString();
const layers = (pid: number) => hyprctl('layers').split('\n').filter((line) => line.includes(`pid: ${pid}`));

function start() {
  const spawnedAt = performance.timeOrigin + performance.now();
  const child = Bun.spawn([process.execPath, ENTRY, '--duration', '120000'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', REACT_SHELL_TRACE: tracePath, REACT_SHELL_DBUS_NOTIFICATIONS: '0' },
    stdout: 'ignore',
    stderr: 'inherit',
  });
  return { child, spawnedAt };
}
async function stop(child: Bun.Subprocess): Promise<Frame[]> {
  child.kill();
  await child.exited;
  const frames = JSON.parse(readFileSync(tracePath, 'utf8')) as Frame[];
  rmSync(tracePath);
  return frames;
}
async function ready(pid: number) {
  for (let i = 0; i < 100 && layers(pid).length < 2; i++) await sleep(100);
  if (layers(pid).length < 2) throw new Error('the demo shell did not start');
}

const compositor = Number(
  readFileSync(`${process.env.XDG_RUNTIME_DIR}/hypr/${process.env.HYPRLAND_INSTANCE_SIGNATURE}/hyprland.lock`, 'utf8').split('\n')[0],
);
const startups: number[] = [];
const report: Record<string, unknown> = { date: new Date().toISOString(), loadAtStart: load() };

for (let i = 0; i < 5; i++) {
  const { child, spawnedAt } = start();
  await ready(child.pid);
  await sleep(500);
  const frames = await stop(child);
  startups.push(frames.find(({ surface }) => surface.includes('bar'))!.t - spawnedAt);
}
report.startupMs = { median: round(percentile(startups, 0.5)), all: startups.map((ms) => round(ms)), load: load() };

const input = startVirtualInput(buildVirtualInput());
const { child } = start();
const { pid } = child;

/** Time from each trigger in which its animation surely is over. */
interface Run { name: string; surface: string; from: number; to: number; cpu: number; compositorCpu: number; windows: number[]; load: number; rssMB: number }
const runs: Run[] = [];
async function run(name: string, surface: string, gapMs: number, steps: (() => void)[]) {
  await sleep(1500);
  const windows: number[] = [];
  const cpu = cpuMs(pid);
  const compositorCpu = cpuMs(compositor);
  const from = Date.now();
  for (const step of steps) {
    windows.push(Date.now());
    step();
    await sleep(gapMs);
  }
  runs.push({ name, surface, from, to: Date.now(), cpu: cpuMs(pid) - cpu, compositorCpu: cpuMs(compositor) - compositorCpu, windows, load: load(), rssMB: memory(pid).rssMB });
}
const move = (x: number, y: number) => input.send(`move ${x} ${y} 1920 1080`);
const click = (x: number, y: number) => {
  move(x, y);
  input.send('button 272 1', 'sleep 10', 'button 272 0');
};
const socket = await (async () => {
  await ready(pid);
  return Bun.connect({ unix: `${process.env.XDG_RUNTIME_DIR}/react-shell-notify.sock`, socket: { data() {} } });
})();
const control = (message: object) => void socket.write(`${JSON.stringify(message)}\n`);
const repeat = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

try {
  move(960, 700);
  await sleep(4000);
  const idleCpu = cpuMs(pid);
  await sleep(15_000);
  report.idle = { cpuPercent: round((cpuMs(pid) - idleCpu) / 150, 2), ...memory(pid), load: load() };

  // Pills springing to their new widths.
  await run('workspace switch', 'top-bar', 600, repeat(12, (i) => () => click(i % 2 ? 86 : 147, 26)));
  // Hover effects along the bar.
  await run('pointer along the bar', 'top-bar', 16, repeat(300, (i) => () => move(20 + ((i * 11) % 300), 26)));
  move(960, 700);
  await run('toast', 'notifications', 900, repeat(8, (i) => () =>
    control({ cmd: 'notify', appName: 'perf', summary: `Toast ${i}`, body: 'Sliding in', timeoutMs: 800 })));
  await sleep(1000);
  await run('launcher open', 'launcher', 1000, repeat(12, (i) => () =>
    i % 2 ? input.send('key 1 1', 'sleep 20', 'key 1 0') : click(41, 26)));
  report.afterwards = memory(pid);
} finally {
  socket.end();
  const frames = await stop(child).catch(() => [] as Frame[]);
  await input.close();
  hyprctl('dispatch', 'hl.dsp.focus({ workspace = 1 })');
  rmSync(scratch, { recursive: true });

  report.animations = runs.map(({ name, surface, from, to, cpu, compositorCpu, windows, load, rssMB }) => {
    const all = frames.filter((f) => f.t >= from && f.t <= to);
    const own = all.filter((f) => f.surface.endsWith(surface));
    // Pauses between animations aren't frame times, so look at each on its own.
    const intervals: number[] = [];
    const rates: number[] = [];
    const gap = windows.length > 1 ? windows[1]! - windows[0]! : to - from;
    const starts = gap < 100 ? [from] : windows;
    // CPU from an animation's first frame on: without what it takes to get there, like mounting a panel.
    const moving = { cpu: 0, frames: 0 };
    const starting: number[] = [];
    for (const begin of starts) {
      const end = gap < 100 ? to : begin + Math.min(gap, 500);
      const times = own.filter((f) => f.t >= begin && f.t < end).map((f) => f.t);
      const inWindow = own.filter((f) => f.t >= begin && f.t < end);
      if (inWindow.length > 1) {
        moving.cpu += inWindow.at(-1)!.cpuMs - inWindow[0]!.cpuMs;
        moving.frames += inWindow.length - 1;
      }
      const earlier = frames.filter((f) => f.t < begin).at(-1);
      if (earlier && inWindow[0]) starting.push(inWindow[0].cpuMs - earlier.cpuMs);
      for (let i = 1; i < times.length; i++) intervals.push(times[i]! - times[i - 1]!);
      if (times.length > 2) rates.push(((times.length - 1) * 1000) / (times.at(-1)! - times[0]!));
    }
    return {
      name,
      frames: own.length,
      otherFrames: all.length - own.length,
      fps: round(percentile(rates, 0.5)),
      intervalMs: { p50: round(percentile(intervals, 0.5)), p95: round(percentile(intervals, 0.95)) },
      /** Everything the process did in this time, React and other surfaces included, per frame of this surface. */
      cpuMsPerFrame: round(cpu / own.length, 2),
      /** From the first frame of each animation to its last. */
      movingCpuMsPerFrame: round(moving.cpu / moving.frames, 2),
      /** To get to the first. */
      startCpuMs: { p50: round(percentile(starting, 0.5)), p95: round(percentile(starting, 0.95)) },
      frameWallMs: { p50: round(percentile(own.map((f) => f.ms), 0.5), 2), p95: round(percentile(own.map((f) => f.ms), 0.95), 2) },
      paintWallMs: { p50: round(percentile(own.map((f) => f.paintMs), 0.5), 2), p95: round(percentile(own.map((f) => f.paintMs), 0.95), 2) },
      cpuPercent: round((cpu / (to - from)) * 100),
      compositorCpuPercent: round((compositorCpu / (to - from)) * 100),
      rssMB,
      load,
    };
  });
  report.loadAtEnd = load();
}

const json = JSON.stringify(report, null, 2);
console.log(json);
if (Bun.argv[2]) await Bun.write(Bun.argv[2], json);
process.exit(0);
