import { useEffect, useRef, useState } from 'react';
import { Surface, View, Text, Pressable, Icon } from '@react-shell/core';
import { useSpringValue, useAnimatedStyle, interpolate } from '@react-shell/animation';
import { FONT } from './theme.ts';
import {
  useNotifications,
  type NotificationItem,
  type NotificationUrgency,
} from '@react-shell/services';

export interface NotificationStackProps {
  maxVisible?: number;
}

const BAR_HEIGHT = 52;
const CARD_WIDTH = 380;
const EDGE = 14;
/** Room for the cards' shadows. */
const GUTTER = 32;
const SPRING_ENTER = { stiffness: 360, damping: 28 } as const;
const SPRING_EXIT = { stiffness: 420, damping: 36 } as const;
/** How long a dismissed card stays, to slide out. */
const CARD_EXIT_MS = 200;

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
  leaving: boolean;
  onDismiss: (id: number) => void;
  onAction: (id: number, actionKey: string) => void;
}

function NotificationCard({ item, leaving, onDismiss, onAction }: NotificationCardProps) {
  const theme = URGENCY_THEME[item.urgency];
  const enter = useSpringValue(leaving ? 0 : 1, { ...(leaving ? SPRING_EXIT : SPRING_ENTER), from: 0 });

  const animatedStyle = useAnimatedStyle(
    () => ({
      transform: { translateX: interpolate(enter.value, [0, 1], [40, 0]) },
      opacity: interpolate(enter.value, [0, 1], [0, 1], 'clamp'),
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
            <Text className="text-[10px] uppercase tracking-wider text-slate-400 flex-1" style={FONT}>
              {item.appName}
            </Text>
            <Text className="text-[10px] text-slate-500 shrink-0" style={FONT}>
              {formatRelativeTimestamp(item.timestamp)}
            </Text>
            <Pressable
              className="w-5 h-5 items-center justify-center rounded-md shrink-0"
              hoverClassName="bg-white/10"
              onPress={() => onDismiss(item.id)}
            >
              <Icon name="close" size={11} color="#94a3b8" />
            </Pressable>
          </View>

          <Text className="text-sm font-semibold text-slate-50" style={FONT} numberOfLines={1} ellipsize>
            {item.summary}
          </Text>

          {item.body ? (
            <Text className="text-xs text-slate-300" style={FONT} numberOfLines={2}>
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
                  <Text className="text-xs text-slate-200" style={FONT}>{action.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

interface Card {
  item: NotificationItem;
  leaving: boolean;
}

/** The notifications to draw: the given ones, and for a moment those just gone, where they were. */
function useCards(items: readonly NotificationItem[]): Card[] {
  const shown = useRef<Card[]>([]);
  const [, finish] = useState(0);

  const byId = new Map(items.map((item) => [item.id, item]));
  const cards: Card[] = [];
  for (const { item } of shown.current) {
    const now = byId.get(item.id);
    byId.delete(item.id);
    cards.push(now ? { item: now, leaving: false } : { item, leaving: true });
  }
  for (const item of byId.values()) cards.push({ item, leaving: false });

  // No cleanup: another card leaving must not give this one longer.
  const leaving = cards.filter((card) => card.leaving).map((card) => card.item.id).join();
  useEffect(() => {
    shown.current = cards;
  });
  useEffect(() => {
    if (!leaving) return;
    setTimeout(() => {
      const gone = leaving.split(',').map(Number);
      shown.current = shown.current.filter((card) => !card.leaving || !gone.includes(card.item.id));
      finish((n) => n + 1);
    }, CARD_EXIT_MS);
  }, [leaving]);
  return cards;
}

export function NotificationStack({ maxVisible }: NotificationStackProps) {
  const { notifications, dismiss, invokeAction } = useNotifications();

  const visible =
    maxVisible != null ? notifications.slice(0, maxVisible) : notifications;
  const cards = useCards(visible);

  return (
    <Surface
      id="notifications"
      layer="overlay"
      anchor={['top', 'right']}
      // Positioned on the screen, not below what the bar reserves. As tall as its cards.
      exclusiveZone={-1}
      width={CARD_WIDTH + GUTTER + EDGE}
      margin={{ top: BAR_HEIGHT }}
      keyboardInteractivity="none"
      visible={cards.length > 0}
    >
      <View
        className="flex flex-col gap-2.5 w-full"
        style={{ paddingTop: 10, paddingRight: EDGE, paddingBottom: GUTTER, paddingLeft: GUTTER }}
      >
        {cards.map(({ item, leaving }) => (
          <NotificationCard
            key={item.id}
            item={item}
            leaving={leaving}
            onDismiss={dismiss}
            onAction={invokeAction}
          />
        ))}
      </View>
    </Surface>
  );
}