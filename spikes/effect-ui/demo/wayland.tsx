// bun run demo/wayland.tsx: an Effect UI card in an ordinary react-shell surface, between React's own
// components. React state goes in as props; the volume is the same service on both sides.
import { Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { createAudioService, ShellServicesProvider, useAudio } from '@react-shell/services';
import { Layer } from 'effect';
import { useState } from 'react';
import { EffectView } from '../src/EffectView.native.tsx';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const audio = createAudioService({ mode: 'mock' });
const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, audio)));
const TITLES = ['Speakers', 'Headphones'];

function Panel() {
  const [title, setTitle] = useState(0);
  const { volume, setVolume } = useAudio();
  return (
    <View className="gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-700">
      <Text className="text-xs text-slate-400">React: Text and Pressable</Text>
      <View className="flex-row gap-2">
        <Pressable className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 active:bg-indigo-600" onPress={() => setTitle((n) => (n + 1) % TITLES.length)}>
          <Text className="text-sm text-white">Rename the card</Text>
        </Pressable>
        <Pressable className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700" onPress={() => setVolume(50)}>
          <Text className="text-sm text-white">{`Volume ${volume}% → 50%`}</Text>
        </Pressable>
      </View>
      <Text className="text-xs text-slate-400">Effect UI and its kit, in an EffectView</Text>
      <EffectView component={VolumeCard} props={{ title: TITLES[title]! }} layer={layer} />
    </View>
  );
}

renderShell(
  <ShellServicesProvider services={{ audio }}>
    <Shell>
      <Surface layer="overlay" anchor={['top', 'right']} margin={{ top: 60, right: 20 }} keyboardInteractivity="on_demand" namespace="effect-ui-spike">
        <Panel />
      </Surface>
    </Shell>
  </ShellServicesProvider>,
);
