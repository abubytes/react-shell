import { useState, type ReactNode } from 'react';
import { Icon, Pressable, Text, View } from '@react-shell/core';
import { interpolate, useAnimatedStyle, useSpringValue, useTimingValue } from '@react-shell/animation';
import {
  useAudio,
  useBattery,
  useClock,
  useHyprlandActiveWindow,
  useHyprlandWorkspaces,
  useNetwork,
  useNotifications,
  useSystemStats,
} from '@react-shell/services';
import { usePlayer } from './usePlayer.ts';

/*
 * Two rules keep these widgets identical on Wayland (Yoga) and the web (CSS):
 *  - Fills, hover states and animated sizes live on a View *inside* a Pressable. On the
 *    web a Pressable is a <button>, which resets its own background and padding.
 *  - Rows spell out `flex flex-row` and `shrink-0`, where Yoga and CSS defaults differ.
 */

const FONT = { fontFamily: 'IBM Plex Sans, system-ui, sans-serif' } as const;

const COLOR = {
  bright: '#f8fafc',
  muted: '#94a3b8',
  violet: '#a78bfa',
  cyan: '#22d3ee',
  indigo: '#818cf8',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#fb7185',
} as const;

const INDIGO_GLOW = {
  offsetX: 0,
  offsetY: 0,
  blur: 12,
  spread: 0,
  color: { r: 0.45, g: 0.4, b: 0.96, a: 0.5 },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** First finite number among `keys`; lets a widget tolerate naming differences in a service. */
function readNumber(source: unknown, keys: readonly string[]): number {
  if (source && typeof source === 'object') {
    for (const key of keys) {
      const value = (source as Record<string, unknown>)[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
  }
  return 0;
}

/** Vertical wheel distance: positive means the wheel moved down, on either platform. */
function wheelDelta(event: unknown): number {
  return readNumber(event, ['deltaY', 'dy', 'delta']);
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function Label({ className, lines, children }: { className: string; lines?: number; children: ReactNode }) {
  return (
    <Text className={className} style={FONT} numberOfLines={lines} ellipsize={lines != null}>
      {children}
    </Text>
  );
}

export function Island({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <View
      className={`flex flex-row items-center shrink-0 h-[40px] rounded-2xl bg-[#12131e]/90 border border-white/10 shadow-lg ${className ?? ''}`}
    >
      {children}
    </View>
  );
}

export function Divider() {
  return <View className="shrink-0 w-[1px] h-[16px] bg-white/10" />;
}

export function IconButton({
  icon,
  size,
  color = COLOR.muted,
  active = false,
  onPress,
}: {
  icon: string;
  size: number;
  color?: string;
  active?: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable className="shrink-0 w-[24px] h-[24px]" onPress={onPress} onHoverChange={setHovered}>
      <View
        className={`flex flex-row items-center justify-center w-[24px] h-[24px] rounded-lg ${active ? 'bg-indigo-500/40' : hovered ? 'bg-white/10' : 'bg-transparent'}`}
      >
        <Icon name={icon} size={size} color={hovered || active ? COLOR.bright : color} />
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Left island
// ---------------------------------------------------------------------------

export function LauncherButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  const [hovered, setHovered] = useState(false);
  const fill =
    open || hovered
      ? 'bg-gradient-to-r from-indigo-400 to-violet-400 border-white/30'
      : 'bg-gradient-to-r from-indigo-500 to-violet-500 border-white/10';
  return (
    <Pressable className="shrink-0 w-[36px] h-[28px]" onPress={onPress} onHoverChange={setHovered}>
      <View
        className={`flex flex-row items-center justify-center w-[36px] h-[28px] rounded-[10px] border ${fill}`}
        style={{ shadow: INDIGO_GLOW }}
      >
        <Icon name="sparkles" size={16} color={COLOR.bright} />
      </View>
    </Pressable>
  );
}

function WorkspacePill({
  id,
  active,
  occupied,
  onPress,
}: {
  id: number;
  active: boolean;
  occupied: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const width = useSpringValue(active ? 34 : 24, { stiffness: 420, damping: 28 });
  const pillStyle = useAnimatedStyle(() => ({ width: width.value }), [width]);

  const fill = active
    ? 'bg-gradient-to-r from-indigo-500 to-violet-500'
    : hovered
      ? 'bg-white/10'
      : 'bg-transparent';
  const text = active
    ? 'text-white font-bold'
    : occupied || hovered
      ? 'text-slate-300 font-semibold'
      : 'text-slate-500 font-medium';

  return (
    <Pressable className="shrink-0 h-[24px]" onPress={onPress} onHoverChange={setHovered}>
      <View
        className={`relative flex flex-row items-center justify-center shrink-0 h-[24px] rounded-full ${fill}`}
        animatedStyle={pillStyle}
      >
        <Label className={`text-[12px] text-center ${text}`}>{String(id)}</Label>
        {occupied && !active ? (
          <View className="absolute left-0 right-0 bottom-[1px] flex flex-row justify-center">
            <View className="w-[4px] h-[2px] rounded-full bg-indigo-400" />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const PINNED_WORKSPACES = [1, 2, 3, 4, 5];

export function Workspaces() {
  const { workspaces, activeId, switchWorkspace } = useHyprlandWorkspaces();

  const windowCounts = new Map<number, number>();
  for (const ws of workspaces) {
    windowCounts.set(ws.id, readNumber(ws, ['windows', 'windowCount']));
  }

  // Special workspaces have negative ids and don't belong in the strip.
  const extras = [...windowCounts.keys(), activeId].filter((id) => id > 0);
  const ids = [...new Set([...PINNED_WORKSPACES, ...extras])].sort((a, b) => a - b);

  return (
    <View className="flex flex-row items-center shrink-0 gap-1 h-[28px] px-[2px] rounded-full bg-white/5">
      {ids.map((id) => (
        <WorkspacePill
          key={id}
          id={id}
          active={id === activeId}
          occupied={(windowCounts.get(id) ?? 0) > 0}
          onPress={() => switchWorkspace(id)}
        />
      ))}
    </View>
  );
}

export function ActiveWindowTitle() {
  const { title, className } = useHyprlandActiveWindow();
  return (
    <View className="flex flex-row items-center shrink-0 max-w-[220px] px-1">
      <Label className="max-w-[212px] text-[12px] text-slate-400 font-medium truncate" lines={1}>
        {title || className || 'Desktop'}
      </Label>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Center island
// ---------------------------------------------------------------------------

export function Clock() {
  const { weekday, date, time } = useClock();
  return (
    <View className="flex flex-row items-center shrink-0 gap-2">
      <Label className="text-[12px] text-zinc-400 font-medium">{`${weekday} · ${date}`}</Label>
      {/* Fixed width, so the centered island doesn't twitch every second. */}
      <View className="flex flex-row items-center justify-center shrink-0 w-[72px]">
        <Label className="text-[14px] text-slate-50 font-bold">{time}</Label>
      </View>
    </View>
  );
}

/** Mounted only while playing: otherwise the shell should have nothing to redraw. */
function PlaybackPulse() {
  // A short fade each second, on 14x14 pixels, with rest in between.
  const { now } = useClock();
  const beat = Math.floor(Number(now) / 1000) % 2;
  const pulse = useTimingValue(beat, { duration: 250 });
  const haloStyle = useAnimatedStyle(
    () => ({ opacity: interpolate(pulse.value, [0, 1], [0.15, 0.55], 'clamp') }),
    [pulse],
  );
  return <View className="w-[14px] h-[14px] rounded-full bg-emerald-400" animatedStyle={haloStyle} />;
}

function PlaybackDot({ playing }: { playing: boolean }) {
  return (
    <View className="relative flex flex-row items-center justify-center shrink-0 w-[14px] h-[14px]">
      <View className="absolute top-0 left-0">
        {playing ? <PlaybackPulse /> : <View className="w-[14px] h-[14px] rounded-full bg-amber-400/15" />}
      </View>
      <View className={`w-[6px] h-[6px] rounded-full ${playing ? 'bg-emerald-400' : 'bg-amber-400'}`} />
    </View>
  );
}

export function MediaPlayer() {
  const { title, artist, status, playPause, next, previous } = usePlayer();
  const playing = status === 'Playing';
  const track = title ? (artist ? `${title} — ${artist}` : title) : 'Nothing playing';

  return (
    <View className="flex flex-row items-center shrink-0 gap-2">
      <PlaybackDot playing={playing} />
      <Icon name="music" size={14} color={COLOR.violet} />
      <Label className="max-w-[220px] text-[12px] text-slate-200 font-medium truncate" lines={1}>
        {track}
      </Label>
      {title ? (
        <View className="flex flex-row items-center shrink-0">
          <IconButton icon="skip-prev" size={14} color={COLOR.muted} onPress={() => void previous()} />
          <IconButton icon={playing ? 'pause' : 'play'} size={16} color={COLOR.bright} onPress={() => void playPause()} />
          <IconButton icon="skip-next" size={14} color={COLOR.muted} onPress={() => void next()} />
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Right island
// ---------------------------------------------------------------------------

function Percent({ value, className }: { value: number; className: string }) {
  // Wide enough for "100%", so neighbours stay put as the value changes.
  return (
    <View className="flex flex-row items-center shrink-0 w-[34px]">
      <Label className={`text-[12px] font-medium ${className}`}>{`${Math.round(value)}%`}</Label>
    </View>
  );
}

export function SystemStats() {
  const stats = useSystemStats();
  const cpu = clamp(readNumber(stats, ['cpu', 'cpuPercent', 'cpuUsage']), 0, 100);
  const memory = clamp(
    readNumber(stats, ['memory', 'ram', 'mem', 'memoryPercent', 'ramPercent', 'memPercent', 'ramUsage', 'memoryUsage']),
    0,
    100,
  );
  return (
    <View className="flex flex-row items-center shrink-0 gap-2">
      <View className="flex flex-row items-center shrink-0 gap-1">
        <Icon name="cpu" size={14} color={COLOR.cyan} />
        <Percent value={cpu} className="text-slate-300" />
      </View>
      <View className="flex flex-row items-center shrink-0 gap-1">
        <Icon name="memory" size={14} color={COLOR.violet} />
        <Percent value={memory} className="text-slate-300" />
      </View>
    </View>
  );
}

const VOLUME_TRACK_WIDTH = 56;

export function VolumeControl() {
  const { volume, muted, toggleMute, stepVolume } = useAudio();
  const level = clamp(volume, 0, 100);
  const silent = muted || level === 0;

  const fillWidth = useSpringValue(muted ? 0 : (level / 100) * VOLUME_TRACK_WIDTH, { stiffness: 320, damping: 30 });
  const fillStyle = useAnimatedStyle(
    () => ({ width: clamp(fillWidth.value, 0, VOLUME_TRACK_WIDTH) }),
    [fillWidth],
  );

  const handleScroll = (event: unknown) => {
    const delta = wheelDelta(event);
    if (delta !== 0) void stepVolume(delta < 0 ? 5 : -5);
  };

  return (
    <View className="shrink-0" onScroll={handleScroll}>
      <Pressable className="shrink-0" onPress={() => void toggleMute()}>
        <View className="flex flex-row items-center shrink-0 gap-2 h-[28px]">
          <Icon name={silent ? 'volume-mute' : 'volume'} size={16} color={silent ? COLOR.rose : COLOR.indigo} />
          <View className="flex flex-row items-center shrink-0 w-[56px] h-[6px] rounded-full bg-white/10 overflow-hidden">
            <View
              className="shrink-0 h-[6px] rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
              animatedStyle={fillStyle}
            />
          </View>
          <Percent value={level} className={silent ? 'text-slate-500' : 'text-slate-200'} />
        </View>
      </Pressable>
    </View>
  );
}

export function NetworkBadge() {
  const { connected, type, ssid } = useNetwork();
  const name = !connected ? 'Offline' : type === 'ethernet' ? 'Ethernet' : ssid || 'Wi-Fi';
  return (
    <View className="flex flex-row items-center shrink-0 gap-1.5">
      <Icon name={type === 'ethernet' ? 'ethernet' : 'wifi'} size={15} color={connected ? COLOR.cyan : COLOR.muted} />
      <Label
        className={`max-w-[110px] text-[12px] font-medium truncate ${connected ? 'text-slate-300' : 'text-slate-500'}`}
        lines={1}
      >
        {name}
      </Label>
    </View>
  );
}

export function BatteryPill() {
  const battery = useBattery();
  if (!battery) return null;
  const { percentage, status } = battery;
  const level = clamp(percentage, 0, 100);
  const tone =
    level > 50
      ? { icon: COLOR.emerald, text: 'text-emerald-400', pill: 'bg-emerald-400/10' }
      : level >= 20
        ? { icon: COLOR.amber, text: 'text-amber-400', pill: 'bg-amber-400/10' }
        : { icon: COLOR.rose, text: 'text-rose-400', pill: 'bg-rose-400/10' };
  return (
    <View className={`flex flex-row items-center shrink-0 gap-1 h-[24px] pl-2 pr-1 rounded-full ${tone.pill}`}>
      <Icon name={status === 'Charging' ? 'battery-charging' : 'battery'} size={14} color={tone.icon} />
      <Percent value={level} className={tone.text} />
    </View>
  );
}

export function NotificationBell({ onTrigger }: { onTrigger?: () => void }) {
  const { notifications, dismissAll } = useNotifications();
  const [hovered, setHovered] = useState(false);
  const count = notifications.length;
  return (
    <Pressable className="shrink-0 h-[28px]" onPress={onTrigger ?? dismissAll} onHoverChange={setHovered}>
      <View
        className={`flex flex-row items-center justify-center shrink-0 gap-1 h-[28px] px-1.5 rounded-[10px] ${hovered ? 'bg-white/10' : 'bg-transparent'}`}
      >
        <Icon name="bell" size={16} color={count > 0 || hovered ? COLOR.bright : COLOR.muted} />
        {count > 0 ? (
          <View className="flex flex-row items-center justify-center shrink-0 min-w-[16px] h-[16px] px-1 rounded-full bg-violet-500">
            <Label className="text-[10px] text-white font-bold">{count > 99 ? '99+' : String(count)}</Label>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
