import { Surface, View, Text, Pressable, Icon } from '@react-shell/core';
import { useSpringValue, useAnimatedStyle, interpolate } from '@react-shell/animation';
import {
  useNotifications,
  type NotificationItem,
  type NotificationUrgency,
} from '@react-shell/services';

export interface NotificationStackProps {
  maxVisible?: number;
}

const SPRING_ENTER = { stiffness: 360, damping: 28 } as const;

const URGENCY_THEME: Record<
  NotificationUrgency,
  {
    accentClass: string;
    borderClass: string;
    icon: string;
    iconColor: string;
  }
> = {
  critical: {
    accentClass: 'bg-rose-500',
    borderClass: 'border-rose-500/40',
    icon: 'alert',
    iconColor: '#fb7185',
  },
  normal: {
    accentClass: 'bg-indigo-500',
    borderClass: 'border-white/12',
    icon: 'bell',
    iconColor: '#818cf8',
  },
  low: {
    accentClass: 'bg-zinc-500',
    borderClass: 'border-white/10',
    icon: 'sparkles',
    iconColor: '#a1a1aa',
  },
};

function formatRelativeTimestamp(timestamp: number): string {
  const elapsedSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (elapsedSec < 60) {
    return 'just now';
  }
  const minutes = Math.floor(elapsedSec / 60);
  return `${minutes}m ago`;
}

function clampProgress(progress: number): number {
  return Math.min(100, Math.max(0, progress));
}

interface NotificationCardProps {
  item: NotificationItem;
  onDismiss: (id: number) => void;
  onAction: (id: number, actionKey: string) => void;
}

function NotificationCard({ item, onDismiss, onAction }: NotificationCardProps) {
  const theme = URGENCY_THEME[item.urgency];
  const enter = useSpringValue(1, { ...SPRING_ENTER, from: 0 });

  const animatedStyle = useAnimatedStyle(
    () => ({
      transform: `translateX(${interpolate(enter.value, [0, 1], [40, 0])}px)`,
      opacity: interpolate(enter.value, [0, 1], [0, 1]),
    }),
    [enter],
  );

  const progress =
    item.progress != null ? clampProgress(item.progress) : undefined;

  return (
    <View animatedStyle={animatedStyle} className="w-full">
      <View
        className={`bg-[#12131f]/94 rounded-2xl border px-3.5 py-3 shadow-xl flex-row gap-3 items-stretch ${theme.borderClass}`}
      >
        <View className={`w-[3px] rounded-full self-stretch ${theme.accentClass}`} />

        <View className="w-9 h-9 rounded-xl bg-white/10 items-center justify-center shrink-0">
          {item.icon ? (
            <Icon name={item.icon} size={20} color="#e2e8f0" />
          ) : (
            <Icon name={theme.icon} size={20} color={theme.iconColor} />
          )}
        </View>

        <View className="flex-1 flex-col gap-1 min-w-0">
          <View className="flex-row items-center gap-2">
            <Icon name={theme.icon} size={14} color={theme.iconColor} />
            <Text className="text-[10px] uppercase tracking-wider text-slate-400 flex-1">
              {item.appName}
            </Text>
            <Text className="text-[10px] text-slate-500 shrink-0">
              {formatRelativeTimestamp(item.timestamp)}
            </Text>
            <Pressable
              className="w-5 h-5 items-center justify-center rounded-md shrink-0"
              hoverClassName="bg-white/10"
              onPress={() => onDismiss(item.id)}
            >
              <Text className="text-sm text-slate-400 leading-none">×</Text>
            </Pressable>
          </View>

          <Text className="text-sm font-semibold text-slate-50" numberOfLines={1} ellipsize>
            {item.summary}
          </Text>

          {item.body ? (
            <Text className="text-xs text-slate-300" numberOfLines={2}>
              {item.body}
            </Text>
          ) : null}

          {progress != null ? (
            <View className="h-1.5 rounded-full bg-white/10 overflow-hidden mt-0.5">
              <View
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400"
                style={{ width: `${progress}%` }}
              />
            </View>
          ) : null}

          {item.actions && item.actions.length > 0 ? (
            <View className="flex-row flex-wrap gap-1.5 mt-1">
              {item.actions.map((action) => (
                <Pressable
                  key={action.key}
                  className="bg-white/10 rounded-lg px-2.5 py-1"
                  hoverClassName="bg-indigo-500/30"
                  onPress={() => onAction(item.id, action.key)}
                >
                  <Text className="text-xs text-slate-200">{action.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function NotificationStack({ maxVisible }: NotificationStackProps) {
  const { notifications, dismiss, invokeAction } = useNotifications();

  const visible =
    maxVisible != null ? notifications.slice(0, maxVisible) : notifications;

  const surfaceHeight = Math.max(120, visible.length * 108 + 20);

  return (
    <Surface
      id="notifications"
      layer="overlay"
      anchor={['top', 'right']}
      width={396}
      height={surfaceHeight}
      margin={{ top: 62, right: 14, bottom: 0, left: 0 }}
      keyboardInteractivity="none"
      visible={visible.length > 0}
    >
      <View className="flex-col gap-2.5 w-[380px]">
        {visible.map((item) => (
          <NotificationCard
            key={item.id}
            item={item}
            onDismiss={dismiss}
            onAction={invokeAction}
          />
        ))}
      </View>
    </Surface>
  );
}