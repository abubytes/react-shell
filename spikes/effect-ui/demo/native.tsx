// bun run demo/native.tsx <out-prefix>: the Effect UI card inside a React surface, drawn by Cairo.
import { Pressable, renderOffscreen, Surface, Text } from '@react-shell/core';
import { InputDispatcher, walkNodes, type ShellNode } from '@react-shell/core/scene';
import { createAudioService } from '@react-shell/services/vanilla';
import { Layer } from 'effect';
import { EffectView } from '../src/EffectView.native.tsx';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const out = process.argv[2] ?? 'out';
const audio = createAudioService({ mode: 'mock' });
const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, audio)));
const render = renderOffscreen(
  <Surface className="p-5 gap-4 bg-slate-950 items-start" width={400} height={400}>
    <Text className="text-sm text-slate-400">React View and Text (react-shell)</Text>
    <Pressable className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400"><Text className="text-white">React Pressable</Text></Pressable>
    <Text className="text-sm text-slate-400">Effect UI + Effect UI Kit</Text>
    <EffectView component={VolumeCard} props={{ title: 'Speakers' }} layer={layer} />
  </Surface>,
);
const { surface } = render;
const save = (path: string) => {
  render.repaint();
  render.savePng(path);
};
await Bun.sleep(100);
save(`${out}-initial.png`);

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
save(`${out}-after-input.png`);
render.dispose();
await Bun.sleep(50);
process.exit(0);
