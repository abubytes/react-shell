import { Icon, Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { useAudio, useClock, useHyprlandWorkspaces, useMpris } from '@react-shell/services';

function Workspace({ name, active, onPress }: { name: string; active: boolean; onPress: () => void }) {
  const width = useSpringValue(active ? 40 : 24, { stiffness: 420, damping: 28 });
  const pill = useAnimatedStyle(() => ({ width: width.value }), [width]);
  return (
    <Pressable onPress={onPress}>
      <View
        className={`h-6 items-center justify-center rounded-full ${active ? 'bg-indigo-500' : 'bg-white/10'}`}
        animatedStyle={pill}
      >
        <Text className="text-xs font-semibold">{name}</Text>
      </View>
    </Pressable>
  );
}

function Workspaces() {
  const { workspaces, switchWorkspace } = useHyprlandWorkspaces();
  return workspaces.map(({ id, name, isActive }) => (
    <Workspace key={id} name={name} active={isActive} onPress={() => switchWorkspace(id)} />
  ));
}

function Media() {
  const { title, artist, status, playPause } = useMpris();
  return (
    <Pressable onPress={playPause}>
      <View className="flex-row items-center gap-2">
        <Icon name={status === 'Playing' ? 'pause' : 'play'} size={14} />
        <Text className="max-w-[240px] text-xs truncate">{title ? `${title} · ${artist}` : 'Nothing playing'}</Text>
      </View>
    </Pressable>
  );
}

function Volume() {
  const { volume, muted, toggleMute, stepVolume } = useAudio();
  return (
    <View onScroll={({ deltaY }) => deltaY && stepVolume(deltaY < 0 ? 5 : -5)}>
      <Pressable onPress={toggleMute}>
        <View className="flex-row items-center gap-1">
          <Icon name={muted ? 'volume-mute' : 'volume'} size={16} />
          <Text className="text-xs">{`${volume}%`}</Text>
        </View>
      </Pressable>
    </View>
  );
}

export function MinimalBar() {
  const { timeShort } = useClock();
  return (
    <Shell>
      <Surface id="minimal-bar" anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
        <View className="flex-row items-center w-full h-full px-3 bg-zinc-950 text-slate-200">
          <View className="flex-1 flex-row items-center gap-1"><Workspaces /></View>
          <Text className="text-sm font-bold">{timeShort}</Text>
          <View className="flex-1 flex-row items-center justify-end gap-4"><Media /><Volume /></View>
        </View>
      </Surface>
    </Shell>
  );
}

if (import.meta.main) renderShell(<MinimalBar />);
