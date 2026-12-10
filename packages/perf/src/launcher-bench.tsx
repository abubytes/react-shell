#!/usr/bin/env bun
/**
 * What the demo shell's launcher costs to open and close, when nothing holds it up. See docs/perf.md.
 *
 *   NODE_ENV=production bun packages/perf/src/launcher-bench.tsx [openings]
 *
 * Renders for real, but into memory, with a frame every 1/60 s. On the headless compositor a frame
 * takes so long that an animation is over after three or four of them.
 */
import { loadavg } from 'node:os';
import { OffscreenSurface } from '@react-shell/native';
import { ShellServicesProvider } from '@react-shell/services';
import { measureNativeText, NativePaintContext } from '../../core/src/wayland.ts';
import { ShellRuntime } from '../../core/src/runtime.ts';
import type { BackendEvent, RenderBackend, SurfaceConfig } from '../../core/src/types.ts';
import { DemoShell, shellPanels } from '../../../apps/demo-shell/src/DemoShell.tsx';

const openings = Number(Bun.argv[2] ?? 20);
const OUTPUT = { index: 0, name: 'MEMORY-1', width: 1920, height: 1080, scale: 1, refreshHz: 60 };

let emit: (event: BackendEvent) => void = () => {};
let waiting = new Set<number>();
/** When each launcher frame was done, and the CPU used until then, in ms. */
let frames: { at: number; cpu: number; paint: number; painted: boolean }[] = [];
let others = 0;
const cpu = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

let nextId = 1;
function createSurface(config: SurfaceConfig) {
  const id = nextId++;
  const size = {
    width: config.width || OUTPUT.width - config.margin.left - config.margin.right,
    height: config.height || OUTPUT.height - config.margin.top - config.margin.bottom,
  };
  // Real ones alternate between two buffers; one is close enough.
  const target = new OffscreenSurface(size.width, size.height);
  const context = new NativePaintContext(target.draw);
  const isLauncher = config.namespace.startsWith('react-shell-launcher');
  const done = (begun: number, painted: boolean) => {
    if (isLauncher) frames.push({ at: performance.now(), cpu: cpu(), paint: performance.now() - begun, painted });
    else others++;
    waiting.add(id);
  };
  queueMicrotask(() => emit({ type: 'configure', surfaceId: id, ...size }));
  return {
    id,
    size: null,
    layers: true,
    update() {},
    fill() {
      done(performance.now(), false);
      return true;
    },
    // Loosely typed, so that it also runs on older versions.
    paint(damage: any, draw: (ctx: any, damage: any) => void) {
      const begun = performance.now();
      const partial = damage && target.beginFrameDamage(damage) === 'partial';
      if (!damage) target.beginFrame();
      draw(context, partial ? damage : null);
      target.endFrame();
      done(begun, true);
      return true;
    },
    setInputRegion() {},
    destroy: () => target.destroy(),
  };
}

const backend = {
  createSurface,
  listen(onEvent: (event: BackendEvent) => void) {
    emit = onEvent;
    return () => {};
  },
  measureText: measureNativeText,
  outputs: () => [OUTPUT],
  setCursor() {},
  destroy() {},
} as unknown as RenderBackend;

const runtime = new ShellRuntime(backend);
const vblank = setInterval(() => {
  const shown = waiting;
  waiting = new Set();
  for (const surfaceId of shown) emit({ type: 'frame', surfaceId, time: 0 });
}, 1000 / 60);

runtime.render(
  <ShellServicesProvider mode="mock">
    <DemoShell />
  </ShellServicesProvider>,
);
await Bun.sleep(2000);

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
const results = { open: [] as number[][], close: [] as number[][] };
for (let i = -3; i < openings; i++) {
  for (const step of ['open', 'close'] as const) {
    frames = [];
    const before = cpu();
    if (step === 'open') shellPanels.open('launcher');
    else shellPanels.close();
    await Bun.sleep(700);
    const painted = frames.filter((f) => f.painted);
    if (i < 0 || painted.length < 3) continue; // warming up
    const [first, last] = [painted[0]!, painted.at(-1)!];
    results[step].push([
      (last.cpu - first.cpu) / (painted.length - 1), // per frame
      first.cpu - before, // to the first frame
      last.cpu - before, // in all
      painted.length,
      median(painted.slice(1).map((f) => f.paint)),
    ]);
  }
}
for (const step of ['open', 'close'] as const) {
  const rows = results[step];
  const column = (n: number) => median(rows.map((row) => row[n]!)).toFixed(1);
  console.log(
    `${step.padEnd(5)}  ${column(0)} CPU ms per frame, after ${column(1)} ms to the first; ${column(3)} frames, ` +
      `${column(2)} ms in all; painting ${column(4)} ms per frame`,
  );
}
console.log(`load average ${loadavg()[0]!.toFixed(1)}, medians of ${openings}`);
clearInterval(vblank);
process.exit(0);
