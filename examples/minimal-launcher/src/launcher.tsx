import { useState } from 'react';
import { Input, Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { filterApps, useApps, type AppEntry } from '@react-shell/services';

const ROW = 44;
const MAX_RESULTS = 7;

export function MinimalLauncher({ onClose }: { onClose: () => void }) {
  const { apps, launch } = useApps();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const results = filterApps(apps, query).slice(0, MAX_RESULTS);

  const y = useSpringValue(selected * ROW, { stiffness: 480, damping: 36 });
  const highlight = useAnimatedStyle(() => ({ transform: { translateY: y.value } }), [y]);

  const open = (app: AppEntry | undefined) => {
    if (!app) return;
    launch(app);
    onClose();
  };
  const onKeyDown = ({ key }: { key: string }) => {
    if (key === 'Escape') onClose();
    if (key === 'ArrowDown') setSelected((i) => Math.max(0, Math.min(i + 1, results.length - 1)));
    if (key === 'ArrowUp') setSelected((i) => Math.max(0, i - 1));
  };

  return (
    <Shell>
      <Surface namespace="minimal-launcher" layer="overlay" width={520} height={380} keyboardInteractivity="exclusive">
        <View className="w-full h-full p-3 gap-2 rounded-2xl border border-white/10 bg-zinc-950/95">
          <Input
            autoFocus
            value={query}
            onChangeText={(text) => { setQuery(text); setSelected(0); }}
            onSubmit={() => open(results[selected])}
            onKeyDown={onKeyDown}
            placeholder="Search apps"
            className="h-11 px-3 rounded-xl bg-white/5 text-base text-white"
          />
          <View>
            {results.length > 0 && (
              <View className="absolute left-0 right-0 top-0">
                <View className="w-full h-11 rounded-xl bg-indigo-500/40" animatedStyle={highlight} />
              </View>
            )}
            {results.map((app) => (
              <Pressable key={app.id} onPress={() => open(app)}>
                <View className="h-11 px-3 flex-row items-center gap-3">
                  <Text className="text-sm font-medium text-white">{app.name}</Text>
                  <Text className="text-xs text-slate-400" numberOfLines={1}>{app.genericName}</Text>
                </View>
              </Pressable>
            ))}
            {results.length === 0 && <Text className="p-3 text-sm text-slate-400">No apps found</Text>}
          </View>
        </View>
      </Surface>
    </Shell>
  );
}

if (import.meta.main) renderShell(<MinimalLauncher onClose={() => process.exit(0)} />);
