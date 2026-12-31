// Headless check of ext-session-lock + wlr-screencopy. Only ever run inside a private compositor.
import { Display } from '../src/index.ts';

const mode = process.argv[2] ?? 'both';
const display = Display.connect();
const outs = display.outputs();
console.log('outputs', outs.map((o) => `${o.name} ${o.width}x${o.height}@${o.scale}`).join(', '));

if (mode === 'capture' || mode === 'both') {
  for (const o of outs) {
    const t = performance.now();
    const cap = display.captureOutput(o.name);
    console.log('capture', o.name, cap ? `${cap.width}x${cap.height}` : 'FAILED', `${(performance.now() - t).toFixed(1)}ms`);
    if (cap) {
      cap.savePng(`/tmp/cap-${o.name}.png`);
      cap.release();
    }
  }
}

if (mode === 'lock' || mode === 'both') {
  const surfaces = outs.map((o) => display.createSurface({ layer: 'lock', output: o.name }));
  const drawn = new Set<number>();
  const until = Date.now() + 3000;
  while (Date.now() < until) {
    for (const ev of display.drain(50)) {
      if (ev.type === 'lock-state') console.log('lock-state', ev.state);
      if (ev.type === 'configure') {
        const s = surfaces.find((x) => x.id === ev.surfaceId)!;
        if (s.beginFrame()) {
          s.draw.roundedRect(0, 0, ev.width, ev.height, 0, { r: 0.1, g: 0.1, b: 0.15, a: 1 });
          s.draw.text('LOCKED', 40, 40, { r: 1, g: 1, b: 1, a: 1 }, { fontSize: 64 });
          s.endFrame();
          drawn.add(s.id);
          console.log('configure', ev.surfaceId, ev.width, ev.height);
        }
      }
    }
    if (display.lockState === 'locked' && drawn.size === surfaces.length) break;
  }
  console.log('state after draw', display.lockState);
  if (process.argv[3] === 'hold') await Bun.sleep(Number(process.argv[4] ?? 3000));
  for (const s of surfaces) s.destroy();
  display.drain(50);
  console.log('state after destroy', display.lockState);
  display.roundtrip();
}
display.disconnect();
