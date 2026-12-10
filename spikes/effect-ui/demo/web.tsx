// The browser half: our react-dom primitives and the same Effect UI card.
import { Layer } from 'effect';
import { createRoot } from 'react-dom/client';
import { Pressable, Text, View } from '@react-shell/web';
import { createAudioService } from '../../../packages/services/src/audio.ts';
import { EffectView } from '../src/EffectView.web.tsx';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, createAudioService({ mode: 'mock' }))));
createRoot(document.getElementById('app')!).render(
  <View className="p-5 gap-4 bg-slate-950 items-start h-[400px]">
    <Text className="text-sm text-slate-400">React View and Text (react-shell)</Text>
    <Pressable className="px-4 py-2 rounded-xl bg-indigo-500"><Text className="text-white">React Pressable</Text></Pressable>
    <Text className="text-sm text-slate-400">Effect UI + Effect UI Kit</Text>
    <EffectView component={VolumeCard} props={{ title: 'Speakers' }} layer={layer} />
  </View>,
);
