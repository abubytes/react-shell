import { Pressable, renderShell, Surface, Text, View } from '@react-shell/core';
import { useClock, useHyprlandWorkspaces } from '@react-shell/services';

function Bar() {
  const { workspaces, switchWorkspace } = useHyprlandWorkspaces();
  const { timeShort } = useClock(60_000);
  return (
    <Surface anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}>
      <View className="flex-row items-center justify-between w-full h-full px-3 bg-zinc-950/90">
        <View className="flex-row gap-1">
          {workspaces.map(({ id, name, isActive }) => (
            <Pressable key={id} className={`px-3 py-1 rounded-full ${isActive ? 'bg-indigo-500' : ''}`} hoverClassName="bg-white/10" onPress={() => switchWorkspace(id)}>
              <Text className="text-xs font-semibold text-white">{name}</Text>
            </Pressable>
          ))}
        </View>
        <Text className="text-sm font-bold text-white">{timeShort}</Text>
      </View>
    </Surface>
  );
}

renderShell(<Bar />);
