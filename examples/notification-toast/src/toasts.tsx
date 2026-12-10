import { useEffect, useState } from 'react';
import { Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import { getDefaultNotificationService, useNotifications, type NotificationItem } from '@react-shell/services';

const EXIT_MS = 300;

/** Keeps removed items in the list for `ms`, so they can animate out before unmounting. */
function useLingering(items: NotificationItem[], ms: number): NotificationItem[] {
  const [list, setList] = useState(items);
  useEffect(() => {
    const live = new Set(items.map(({ id }) => id));
    setList((previous) => [...items, ...previous.filter(({ id }) => !live.has(id))].sort((a, b) => a.id - b.id));
    const timer = setTimeout(() => setList(items), ms);
    return () => clearTimeout(timer);
  }, [items, ms]);
  return list;
}

function Toast({ item, open, onDismiss }: { item: NotificationItem; open: boolean; onDismiss: () => void }) {
  const shown = useSpringValue(open ? 1 : 0, { from: 0, stiffness: 380, damping: 32 });
  const slide = useAnimatedStyle(
    () => ({ opacity: Math.min(1, Math.max(0, shown.value)), transform: { translateX: (1 - shown.value) * 48 } }),
    [shown],
  );
  return (
    <View animatedStyle={slide}>
      <Pressable onPress={onDismiss}>
        <View className={`w-[360px] p-3 gap-1 rounded-2xl border bg-zinc-900/95 ${item.urgency === 'critical' ? 'border-rose-500' : 'border-white/10'}`}>
          <Text className="text-xs text-slate-400">{item.appName}</Text>
          <Text className="text-sm font-semibold text-white" numberOfLines={1}>{item.summary}</Text>
          {item.body !== '' && <Text className="text-xs text-slate-300" numberOfLines={3}>{item.body}</Text>}
        </View>
      </Pressable>
    </View>
  );
}

export function NotificationToasts() {
  const { notifications, dismiss } = useNotifications();
  const list = useLingering(notifications, EXIT_MS);
  return (
    <Shell>
      <Surface namespace="toasts" layer="overlay" anchor={['top', 'right']} margin={{ top: 52, right: 12 }} width={360} keyboardInteractivity="none" visible={list.length > 0}>
        <View className="gap-2">
          {list.map((item) => (
            <Toast key={item.id} item={item} open={notifications.some(({ id }) => id === item.id)} onDismiss={() => dismiss(item.id)} />
          ))}
        </View>
      </Surface>
    </Shell>
  );
}

if (import.meta.main) {
  const service = getDefaultNotificationService();
  console.log(`Listening on ${await service.startControlSocket()}`);
  service.push({ appName: 'react-shell', summary: 'Hello', body: 'Click to dismiss.' });
  renderShell(<NotificationToasts />);
}
