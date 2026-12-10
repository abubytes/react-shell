import { Icon, Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { useAudio, useClock, useHyprlandWorkspaces } from '@react-shell/services';
import { tw } from '@react-shell/style';

const BAR_HEIGHT = 40;
const SLOT = 32;
const label = tw('text-xs font-semibold text-slate-200');

/** One pill slides between fixed slots, so a switch animates without re-rendering or relayout. */
function Workspaces() {
  const { workspaces, activeId, switchWorkspace } = useHyprlandWorkspaces();
  const index = Math.max(0, workspaces.findIndex(({ id }) => id === activeId));
  const x = useSpringValue(index * SLOT, { stiffness: 420, damping: 32 });
  const slide = useAnimatedStyle(() => ({ transform: { translateX: x.value } }), [x]);
  return (
    <View className="flex-row items-center">
      <View className="absolute left-0 top-0">
        <View className="w-8 h-6 rounded-full bg-indigo-500" animatedStyle={slide} />
      </View>
      {workspaces.map(({ id, name, isOccupied }) => (
        <Pressable key={id} onPress={() => void switchWorkspace(id)}>
          <View className="w-8 h-6 items-center justify-center">
            <Text style={[label, !isOccupied && id !== activeId && { opacity: 0.45 }]}>{name}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Click to mute, scroll to change. */
function Volume() {
  const { volume, muted, toggleMute, stepVolume } = useAudio();
  return (
    <View onScroll={({ deltaY }) => deltaY && stepVolume(deltaY < 0 ? 5 : -5)}>
      <Pressable onPress={toggleMute}>
        <View className="flex-row items-center gap-1.5">
          <Icon name={muted ? 'volume-mute' : 'volume'} size={16} color="#e2e8f0" />
          <Text style={label}>{muted ? 'Muted' : `${volume}%`}</Text>
        </View>
      </Pressable>
    </View>
  );
}

function Clock() {
  const { timeShort } = useClock(60_000);
  return <Text className="text-sm font-bold text-white">{timeShort}</Text>;
}

export function MinimalBar() {
  return (
    <Shell>
      <Surface namespace="minimal-bar" anchor={['top', 'left', 'right']} height={BAR_HEIGHT} exclusiveZone={BAR_HEIGHT} keyboardInteractivity="none">
        <View className="flex-row items-center w-full h-full px-3 bg-zinc-950/90">
          <View className="flex-1 items-start"><Workspaces /></View>
          <Clock />
          <View className="flex-1 items-end"><Volume /></View>
        </View>
      </Surface>
    </Shell>
  );
}

if (import.meta.main) renderShell(<MinimalBar />);
