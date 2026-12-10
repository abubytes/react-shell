// bun run demo/native.tsx <out-prefix>: the Effect UI card inside a React surface, drawn by Cairo.
import { Layer } from 'effect';
import { InputDispatcher } from '../../../packages/core/src/input.ts';
import { walkNodes, type ShellNode } from '../../../packages/core/src/nodes.ts';
import { createShellContainer } from '../../../packages/core/src/reconciler.ts';
import { nativePrimitives as P } from '../../../packages/core/src/primitives.tsx';
import { createAudioService } from '../../../packages/services/src/audio.ts';
import { EffectView } from '../src/EffectView.native.tsx';
import { OffscreenSurface } from '../../../packages/native/src/index.ts';
import { computeSurfaceLayout, setTextMeasurer } from '../../../packages/core/src/nodes.ts';
import { paintSurface } from '../../../packages/core/src/painter.ts';
import { measureNativeText, NativePaintContext } from '../../../packages/core/src/wayland.ts';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const out = process.argv[2] ?? 'out';
setTextMeasurer(measureNativeText);
function savePng(surface: ShellNode, width: number, height: number, path: string) {
  computeSurfaceLayout(surface, width, height);
  const target = new OffscreenSurface(width, height);
  target.beginFrame();
  paintSurface(new NativePaintContext(target.draw), surface);
  target.endFrame();
  target.savePng(path);
  target.destroy();
}

const audio = createAudioService({ mode: 'mock' });
const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, audio)));
const shell = createShellContainer();
shell.render(
  <P.Surface className="p-5 gap-4 bg-slate-950 items-start">
    <P.Text className="text-sm text-slate-400">React View and Text (react-shell)</P.Text>
    <P.Pressable className="px-4 py-2 rounded-xl bg-indigo-500"><P.Text className="text-white">React Pressable</P.Text></P.Pressable>
    <P.Text className="text-sm text-slate-400">Effect UI + Effect UI Kit</P.Text>
    <EffectView component={VolumeCard} props={{ title: 'Speakers' }} layer={layer} />
  </P.Surface>,
);
await Bun.sleep(100);
const surface = shell.root.children[0]!;
const size = [400, 400] as const;
savePng(surface, ...size, `${out}-initial.png`);

const input = new InputDispatcher();
const find = (test: (n: ShellNode) => boolean) => {
  let found: ShellNode | undefined;
  walkNodes(surface, (n) => { if (!found && test(n)) found = n; });
  return found!;
};
const press = async (n: ShellNode) => {
  const { x, y, width, height } = n.rect;
  const at = { x: x + width / 2, y: y + height / 2, button: 0, surfaceId: 0 };
  input.pointerButton(surface, { type: 'pointerbutton', ...at, pressed: true } as any);
  input.pointerButton(surface, { type: 'pointerbutton', ...at, pressed: false } as any);
  await Bun.sleep(30);
};
await press(find((n) => n.style.width === 44 && n.style.height === 24));
for (let i = 0; i < 3; i++) await press(find((n) => n.textContent === '+'));
await press(find((n) => n.textContent === 'Type a note'));
for (const c of 'typed here') {
  input.key(surface, { type: 'key', surfaceId: 0, pressed: true, key: c, text: c, keysym: 0, repeat: false, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false } as any);
}
await Bun.sleep(50);
savePng(surface, ...size, `${out}-after-input.png`);
shell.unmount();
await Bun.sleep(50);
process.exit(0);
