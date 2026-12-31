// testcard.ts OUTPUT PNG: an opaque picture on the 'overlay' layer of one output, above every shell surface but the snip that maps after it, so a scene's
// background is the same pixels on both sides (ref and cand draw their own wallpapers).
import { Display } from '../../packages/native/src/index.ts';

const [output = '', png = ''] = process.argv.slice(2);
const display = Display.connect();
const s = display.createSurface({ layer: 'overlay', anchor: ['top', 'bottom', 'left', 'right'], output, namespace: 'hc-testcard', exclusiveZone: -1 });
display.watch((ev) => {
  if (ev.type === 'configure' && s.beginFrame()) {
    const { width, height } = s.size;
    s.draw.image(png, 0, 0, width, height, 0, 'fill');
    s.endFrame();
  }
});
process.on('SIGTERM', () => { display.disconnect(); process.exit(0); });
