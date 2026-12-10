// A bar with one animated element, driven by frame callbacks only.
//   source scripts/hypr-env.sh && bun packages/native/examples/smoke.ts [seconds]
import { Display, measureText, type Rgba } from '../src/index.ts';

const seconds = Number(process.argv[2] ?? 5);
const damageOnly = process.argv.includes('--damage');
const png = process.argv.find((a) => a.startsWith('--png='))?.slice(6);

const hex = (value: number, a = 1): Rgba => ({
  r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255, a,
});
const white = hex(0xf1f5f9);
const HEIGHT = 40;

const display = Display.connect();
console.log('outputs', display.outputs());
const bar = display.createSurface({
  layer: 'top',
  anchor: ['top', 'left', 'right'],
  height: HEIGHT,
  exclusiveZone: HEIGHT,
  namespace: 'rs-native-smoke',
});

const draws: number[] = [];
const arrivals: number[] = [];
const times: number[] = [];
let retries = 0;
let started = 0;

function scene(t: number, width: number): void {
  const g = bar.draw;
  g.linearGradient(0, 0, width, HEIGHT, 0, 90, [
    { offset: 0, color: hex(0x0f172a) },
    { offset: 0.5, color: hex(0x312e81) },
    { offset: 1, color: hex(0x0f172a) },
  ]);

  // Workspace pills; the active one slides with an eased ping-pong.
  const phase = (1 - Math.cos((t / 1000) * Math.PI)) / 2;
  g.roundedRect(10, 6, 180, 28, 14, hex(0xffffff, 0.08));
  const x = 14 + phase * 132;
  g.shadow(x, 9, 40, 22, 11, { offsetY: 2, blur: 10, color: hex(0x22d3ee, 0.7) });
  g.linearGradient(x, 9, 40, 22, 11, 135, [
    { offset: 0, color: hex(0x22d3ee) },
    { offset: 1, color: hex(0x818cf8) },
  ]);
  for (let i = 0; i < 5; i++) {
    g.text(String(i + 1), 34 + i * 33, 11, white, { size: 13, weight: 600, align: 'center' });
  }

  const title = 'react-shell native: Cairo + Pango on layer-shell';
  const style = { size: 14, weight: 600 };
  const { width: tw, height: th } = measureText(title, style);
  const tx = (width - tw) / 2;
  g.shadow(tx - 16, 6, tw + 32, 28, 10, { offsetY: 3, blur: 12, color: hex(0x000000, 0.6) });
  g.roundedRect(tx - 16, 6, tw + 32, 28, 10, hex(0x1e293b));
  g.strokeRoundedRect(tx - 16, 6, tw + 32, 28, 10, 1, hex(0x818cf8, 0.7));
  g.text(title, tx, (HEIGHT - th) / 2, white, style);

  // Right side: progress ring, icon path, half transparent group, clock.
  const rx = width - 200;
  g.arc(rx, 20, 10, 3, 0, Math.PI * 2, hex(0xffffff, 0.15));
  g.arc(rx, 20, 10, 3, -Math.PI / 2, -Math.PI / 2 + phase * Math.PI * 2, hex(0x34d399));
  g.strokePath(
    [{ op: 'M', x: rx + 24, y: 20 }, { op: 'L', x: rx + 30, y: 26 }, { op: 'L', x: rx + 42, y: 13 }],
    2.5, hex(0xfbbf24),
  );
  g.pushOpacity(0.5);
  g.circle(rx + 64, 20, 9, hex(0xf43f5e));
  g.circle(rx + 72, 20, 9, hex(0xf43f5e));
  g.popOpacity();
  g.text('12:34:56', width - 16, 10, white, { size: 14, weight: 500, align: 'right' });
}

function paint(): boolean {
  const { width } = bar.size;
  const begin = performance.now();
  const damage = { x: 0, y: 0, width: 210, height: HEIGHT };
  // The ring on the right moves too, so in damage mode it only updates on full frames.
  if (!(damageOnly ? bar.beginFrameDamage(damage) : bar.beginFrame())) return false;
  scene(begin - started, width);
  bar.endFrame(true);
  draws.push(performance.now() - begin);
  return true;
}

const stat = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  const at = (q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))]?.toFixed(2);
  return `mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)}  p50 ${at(0.5)}  p95 ${at(0.95)}  p99 ${at(0.99)}  max ${at(1)}`;
};
const diffs = (v: number[]) => v.slice(1).map((x, i) => x - v[i]!);

function finish(): void {
  const cpu = process.cpuUsage(cpuStart);
  const wall = performance.now() - started;
  if (png) bar.savePng(png);
  console.log(`surface        ${bar.size.width}x${bar.size.height} @${bar.scale}x${damageOnly ? ' (damage only)' : ''}`);
  console.log(`frames         ${draws.length} in ${(wall / 1000).toFixed(2)}s = ${((times.length / wall) * 1000).toFixed(2)} fps, ${retries} without a free buffer`);
  console.log(`vblank interval ms  ${stat(diffs(times))}   (compositor timestamps)`);
  console.log(`wakeup interval ms  ${stat(diffs(arrivals))}   (in JS)`);
  console.log(`draw+commit ms      ${stat(draws.slice(5))}   (first 5 frames skipped)`);
  console.log(`cpu            ${((cpu.user + cpu.system) / 10 / wall).toFixed(1)}% of one core, rss ${(process.memoryUsage.rss() / 1e6).toFixed(0)} MB`);
  display.disconnect();
}

let cpuStart = process.cpuUsage();
display.watch(
  (event) => {
    if (event.surfaceId !== bar.id) return;
    if (event.type === 'configure' || event.type === 'frame') {
      if (!started) {
        started = performance.now();
        cpuStart = process.cpuUsage();
        setTimeout(finish, seconds * 1000);
      }
      if (event.type === 'frame') {
        times.push(event.time);
        arrivals.push(performance.now());
      }
      if (!paint()) {
        retries++;
        bar.requestFrame();
      }
    }
  },
  () => {
    console.error('lost the compositor');
    process.exitCode = 1;
  },
);
