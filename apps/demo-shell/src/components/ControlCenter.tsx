import { useState, type ReactNode } from 'react';
import { Icon, Pressable, Surface, Text, View } from '@react-shell/core';
import { interpolate, useAnimatedStyle, useSpringValue } from '@react-shell/animation';
import {
  useAudio,
  useBattery,
  useMpris,
  useNetwork,
  useSystemStats,
} from '@react-shell/services';
import { COLOR, FONT, PANEL_CLASS, PANEL_SHADOW, SPRING_PANEL, clamp } from './theme.ts';
import { useOverlaySession } from './useOverlaySession.ts';

/*
 * Universal layout invariants (identical on Wayland Yoga and Web CSS):
 *  - Visual fills, borders and hover states live on a View inside Pressable.
 *  - Every horizontal row specifies `flex flex-row` and non-stretching items set `shrink-0`.
 *  - Animated properties use pixel widths and CSS transform strings compatible with both backends.
 */

export interface ControlCenterProps {
  open: boolean;
  onClose: () => void;
  dndEnabled?: boolean;
  onToggleDnd?: () => void;
}

const SPRING_BAR = { stiffness: 320, damping: 28 } as const;
const SPRING_TELEMETRY = { stiffness: 210, damping: 26 } as const;

const PANEL_WIDTH = 360;
const PANEL_HEIGHT = 346;
/** Extra surface around the panel, so its shadow and entrance aren't cut off. */
const SHADOW_GUTTER = 48;
const VOLUME_TRACK_WIDTH = 308;
const MEDIA_TRACK_WIDTH = 240;
const TELEMETRY_TRACK_WIDTH = 138;
const VOLUME_STEPS = Array.from({ length: 20 }, (_, idx) => (idx + 1) * 5);

/** Both backends read `12px`; the web one ignores bare numbers in animated styles. */
const px = (value: number) => `${value}px`;

function readNumber(source: unknown, keys: readonly string[]): number {
  if (source && typeof source === 'object') {
    for (const key of keys) {
      const value = (source as Record<string, unknown>)[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
  }
  return 0;
}

function wheelDelta(event: unknown): number {
  return readNumber(event, ['deltaY', 'dy', 'delta']);
}

function formatClockSeconds(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function Label({
  className,
  lines,
  children,
}: {
  className: string;
  lines?: number;
  children: ReactNode;
}) {
  return (
    <Text className={className} style={FONT} numberOfLines={lines} ellipsize={lines != null}>
      {children}
    </Text>
  );
}

interface QuickTileProps {
  icon: string;
  title: string;
  subtitle: string;
  active: boolean;
  accentColor?: string;
  onPress?: () => void;
}

function QuickTile({
  icon,
  title,
  subtitle,
  active,
  accentColor,
  onPress,
}: QuickTileProps) {
  const [hovered, setHovered] = useState(false);

  const cardClass = active
    ? hovered
      ? 'bg-indigo-500/28 border-indigo-400/60'
      : 'bg-indigo-500/20 border-indigo-400/45'
    : hovered
      ? 'bg-white/[0.1] border-white/15'
      : 'bg-white/[0.05] border-white/10';

  const badgeClass = active ? 'bg-indigo-500' : 'bg-white/10';
  const iconColor = active ? COLOR.bright : accentColor ?? COLOR.muted;

  const content = (
    <View
      className={`flex flex-row items-center gap-2.5 w-full h-[48px] rounded-xl border px-2.5 ${cardClass}`}
    >
      <View
        className={`flex flex-row items-center justify-center shrink-0 w-[30px] h-[30px] rounded-lg ${badgeClass}`}
      >
        <Icon name={icon} size={15} color={iconColor} />
      </View>
      <View className="flex flex-col flex-1 min-w-0">
        <Label
          className={`text-[12px] text-left font-semibold truncate ${active ? 'text-slate-50' : 'text-slate-200'}`}
          lines={1}
        >
          {title}
        </Label>
        <Label
          className={`text-[10px] text-left truncate ${active ? 'text-indigo-200' : 'text-slate-400'}`}
          lines={1}
        >
          {subtitle}
        </Label>
      </View>
    </View>
  );

  if (!onPress) {
    return <View className="flex-1 min-w-0">{content}</View>;
  }

  return (
    <Pressable className="flex-1 min-w-0" onPress={onPress} onHoverChange={setHovered}>
      {content}
    </Pressable>
  );
}

interface MiniActionButtonProps {
  onPress: () => void;
  active?: boolean;
  children: ReactNode;
}

function MiniActionButton({ onPress, active = false, children }: MiniActionButtonProps) {
  const [hovered, setHovered] = useState(false);
  const bg = active
    ? hovered
      ? 'bg-indigo-500/45 border-indigo-400/60'
      : 'bg-indigo-500/30 border-indigo-400/40'
    : hovered
      ? 'bg-white/15 border-white/15'
      : 'bg-white/[0.07] border-white/10';

  return (
    <Pressable className="shrink-0 w-[22px] h-[22px]" onPress={onPress} onHoverChange={setHovered}>
      <View
        className={`flex flex-row items-center justify-center w-[22px] h-[22px] rounded-md border ${bg}`}
      >
        {children}
      </View>
    </Pressable>
  );
}

export function ControlCenter({
  open,
  onClose,
  dndEnabled,
  onToggleDnd,
}: ControlCenterProps) {
  const [closeHovered, setCloseHovered] = useState(false);
  const [internalDnd, setInternalDnd] = useState(false);

  const network = useNetwork();
  const audio = useAudio();
  const battery = useBattery();
  const mpris = useMpris();
  const stats = useSystemStats();

  // Entrance animation (scale + vertical slide + opacity)
  const { present } = useOverlaySession(open);
  const enter = useSpringValue(open ? 1 : 0, { ...SPRING_PANEL, from: 0 });
  const panelAnimStyle = useAnimatedStyle(() => {
    const t = enter.value;
    const translateY = interpolate(t, [0, 1], [-14, 0]);
    const scale = interpolate(t, [0, 1], [0.94, 1]);
    const opacity = interpolate(t, [0, 1], [0, 1], 'clamp');
    return {
      opacity,
      transform: { translateY, scale },
    };
  }, [enter]);

  // Derived states
  const isDnd = dndEnabled ?? internalDnd;
  const handleToggleDnd = () => {
    if (dndEnabled === undefined) {
      setInternalDnd((prev) => !prev);
    }
    onToggleDnd?.();
  };

  // Status only: the network service has no way to switch a connection on or off.
  const wired = network.type === 'ethernet';
  const networkSubtitle = !network.connected
    ? 'Disconnected'
    : (wired ? network.interfaceName : network.ssid) || 'Connected';

  const volume = clamp(Math.round(audio.volume), 0, 100);
  const silent = audio.muted || volume === 0;
  const springVolume = useSpringValue(audio.muted ? 0 : volume, SPRING_BAR);
  const volumeFillStyle = useAnimatedStyle(
    () => ({
      width: px((clamp(springVolume.value, 0, 100) / 100) * VOLUME_TRACK_WIDTH),
    }),
    [springVolume],
  );

  const handleVolumeScroll = (event: unknown) => {
    const delta = wheelDelta(event);
    if (delta !== 0) {
      audio.stepVolume(delta < 0 ? 5 : -5);
    }
  };

  const handleSetSliderVolume = (nextVolume: number) => {
    if (audio.muted && nextVolume > 0) {
      audio.toggleMute();
    }
    audio.setVolume(nextVolume);
  };

  const batteryLevel = clamp(Math.round(battery.percentage), 0, 100);
  const isCharging = battery.status === 'Charging';
  // The mock reports a charge but no battery.
  const hasBattery = battery.isPresent || battery.percentage > 0;
  const batteryAccent = !hasBattery
    ? COLOR.muted
    : isCharging || batteryLevel > 50
      ? COLOR.emerald
      : batteryLevel >= 20
        ? COLOR.amber
        : COLOR.rose;
  const batterySubtitle = !hasBattery
    ? 'On AC power'
    : battery.status === 'Unknown'
      ? `${batteryLevel}%`
      : `${batteryLevel}% · ${battery.status}`;

  const playing = mpris.status === 'Playing';
  const mediaFraction =
    mpris.lengthSec > 0 ? clamp(mpris.positionSec / mpris.lengthSec, 0, 1) : 0;
  const springMedia = useSpringValue(mediaFraction, SPRING_BAR);
  const mediaProgressStyle = useAnimatedStyle(
    () => ({
      width: px(clamp(springMedia.value, 0, 1) * MEDIA_TRACK_WIDTH),
    }),
    [springMedia],
  );

  const cpu = clamp(Math.round(readNumber(stats, ['cpuPercent', 'cpu', 'cpuUsage'])), 0, 100);
  const ram = clamp(
    Math.round(readNumber(stats, ['ramPercent', 'memory', 'ram', 'mem', 'memoryPercent'])),
    0,
    100,
  );
  const springCpu = useSpringValue(cpu, SPRING_TELEMETRY);
  const springRam = useSpringValue(ram, SPRING_TELEMETRY);
  const cpuBarStyle = useAnimatedStyle(
    () => ({
      width: px((clamp(springCpu.value, 0, 100) / 100) * TELEMETRY_TRACK_WIDTH),
    }),
    [springCpu],
  );
  const ramBarStyle = useAnimatedStyle(
    () => ({
      width: px((clamp(springRam.value, 0, 100) / 100) * TELEMETRY_TRACK_WIDTH),
    }),
    [springRam],
  );

  return (
    <Surface
      id="control-center"
      layer="overlay"
      anchor={['top', 'right']}
      exclusiveZone={-1}
      width={PANEL_WIDTH + 14 + SHADOW_GUTTER}
      height={PANEL_HEIGHT + SHADOW_GUTTER}
      margin={{ top: 60 }}
      keyboardInteractivity={open ? 'on_demand' : 'none'}
      visible={present}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <View className="flex flex-col items-end w-full pr-[14px]">
        <View animatedStyle={panelAnimStyle} className="shrink-0">
          <View
            className={`flex flex-col gap-2 w-[360px] h-[346px] rounded-2xl p-3 ${PANEL_CLASS}`}
            style={{ shadow: PANEL_SHADOW }}
          >
            {/* 1. Header row */}
            <View className="flex flex-row items-center justify-between shrink-0 h-[26px]">
              <View className="flex flex-row items-center gap-2 min-w-0">
                <View className="shrink-0 w-[6px] h-[6px] rounded-full bg-indigo-400" />
                <Label className="text-[14px] font-bold text-slate-50">Control Center</Label>
                <View className="flex flex-row items-center shrink-0 px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/25">
                  <Label className="text-[10px] font-medium text-indigo-300">
                    Hyprland · React Shell
                  </Label>
                </View>
              </View>

              <Pressable
                className="shrink-0 w-[26px] h-[26px]"
                onPress={onClose}
                onHoverChange={setCloseHovered}
              >
                <View
                  className={`flex flex-row items-center justify-center w-[26px] h-[26px] rounded-lg border ${
                    closeHovered
                      ? 'bg-white/15 border-white/20'
                      : 'bg-white/[0.05] border-white/10'
                  }`}
                >
                  <Icon
                    name="close"
                    size={13}
                    color={closeHovered ? COLOR.bright : COLOR.muted}
                  />
                </View>
              </Pressable>
            </View>

            {/* 2. 2x2 Quick Toggle Grid */}
            <View className="flex flex-col gap-2 shrink-0">
              <View className="flex flex-row gap-2 w-full">
                <QuickTile
                  icon="wifi"
                  title={wired ? 'Ethernet' : 'Wi-Fi'}
                  subtitle={networkSubtitle}
                  active={network.connected}
                />
                <QuickTile
                  icon="bell"
                  title="Do Not Disturb"
                  subtitle={isDnd ? 'Silenced' : 'Alerts On'}
                  active={isDnd}
                  onPress={handleToggleDnd}
                />
              </View>

              <View className="flex flex-row gap-2 w-full">
                <QuickTile
                  icon={silent ? 'volume-mute' : 'volume'}
                  title={audio.muted ? 'Sound Muted' : 'Sound'}
                  subtitle={audio.muted ? 'Muted' : `${volume}% · Active`}
                  active={!audio.muted}
                  accentColor={COLOR.rose}
                  onPress={() => audio.toggleMute()}
                />
                <QuickTile
                  icon={isCharging ? 'battery-charging' : 'battery'}
                  title="Battery"
                  subtitle={batterySubtitle}
                  active={hasBattery && isCharging}
                  accentColor={batteryAccent}
                />
              </View>
            </View>

            {/* 3. Interactive Volume Slider Card */}
            <View
              className="flex flex-col justify-between shrink-0 h-[54px] rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2"
              onScroll={handleVolumeScroll}
            >
              <View className="flex flex-row items-center justify-between gap-2">
                <View className="flex flex-row items-center gap-1.5 flex-1 min-w-0">
                  <Icon
                    name={silent ? 'volume-mute' : 'volume'}
                    size={14}
                    color={silent ? COLOR.rose : COLOR.indigo}
                  />
                  <Label className="text-[11px] font-semibold text-slate-100">Volume</Label>
                  {audio.sinkName ? (
                    <Label className="text-[10px] text-slate-400 truncate" lines={1}>
                      {`· ${audio.sinkName}`}
                    </Label>
                  ) : null}
                </View>

                <View className="flex flex-row items-center gap-1 shrink-0">
                  <MiniActionButton onPress={() => audio.stepVolume(-5)}>
                    <Label className="text-[12px] font-bold text-slate-200 leading-none">−</Label>
                  </MiniActionButton>
                  <MiniActionButton onPress={() => audio.stepVolume(5)}>
                    <Label className="text-[12px] font-bold text-slate-200 leading-none">+</Label>
                  </MiniActionButton>
                  <MiniActionButton active={audio.muted} onPress={() => audio.toggleMute()}>
                    <Icon
                      name={silent ? 'volume-mute' : 'volume'}
                      size={12}
                      color={audio.muted ? COLOR.bright : COLOR.muted}
                    />
                  </MiniActionButton>
                  <View className="flex flex-row items-center justify-end shrink-0 w-[34px]">
                    <Label
                      className={`text-[11px] font-bold ${
                        silent ? 'text-slate-500' : 'text-indigo-200'
                      }`}
                    >
                      {`${audio.muted ? 0 : volume}%`}
                    </Label>
                  </View>
                </View>
              </View>

              <View className="relative flex flex-row items-center w-[308px] h-[12px]">
                <View className="flex flex-row items-center w-[308px] h-[6px] rounded-full bg-white/10 overflow-hidden">
                  <View
                    className={`h-[6px] rounded-full ${
                      audio.muted
                        ? 'bg-rose-400/60'
                        : 'bg-gradient-to-r from-indigo-500 to-cyan-400'
                    }`}
                    animatedStyle={volumeFillStyle}
                  />
                </View>
                <View className="absolute inset-0 flex flex-row items-center">
                  {VOLUME_STEPS.map((step) => (
                    <Pressable
                      key={step}
                      className="flex-1 h-[12px]"
                      onPress={() => handleSetSliderVolume(step)}
                    >
                      <View className="w-full h-[12px]" />
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>

            {/* 4. Compact Now-Playing Media Card */}
            <View className="flex flex-col justify-between shrink-0 h-[64px] rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2">
              <View className="flex flex-row items-center gap-2.5">
                <View className="flex flex-row items-center justify-center shrink-0 w-[32px] h-[32px] rounded-lg bg-gradient-to-br from-indigo-500/35 to-violet-500/35 border border-white/15">
                  <Icon name="music" size={15} color={playing ? COLOR.violet : COLOR.muted} />
                </View>

                <View className="flex flex-col flex-1 min-w-0">
                  <Label className="text-[12px] font-semibold text-slate-100 truncate" lines={1}>
                    {mpris.title || 'Nothing Playing'}
                  </Label>
                  <Label className="text-[10px] text-slate-400 truncate" lines={1}>
                    {mpris.artist || mpris.playerName || 'No active media player'}
                  </Label>
                </View>

                <View className="flex flex-row items-center gap-1 shrink-0">
                  <MiniActionButton onPress={() => mpris.previous()}>
                    <Icon name="skip-prev" size={12} color={COLOR.text} />
                  </MiniActionButton>
                  <MiniActionButton active={playing} onPress={() => mpris.playPause()}>
                    <Icon
                      name={playing ? 'pause' : 'play'}
                      size={13}
                      color={COLOR.bright}
                    />
                  </MiniActionButton>
                  <MiniActionButton onPress={() => mpris.next()}>
                    <Icon name="skip-next" size={12} color={COLOR.text} />
                  </MiniActionButton>
                </View>
              </View>

              <View className="flex flex-row items-center gap-2">
                <View className="flex flex-row items-center w-[240px] h-[4px] rounded-full bg-white/10 overflow-hidden">
                  <View
                    className="h-[4px] rounded-full bg-gradient-to-r from-violet-400 to-indigo-400"
                    animatedStyle={mediaProgressStyle}
                  />
                </View>
                <View className="flex flex-row items-center justify-end shrink-0 w-[60px]">
                  <Label className="text-[9px] font-medium text-slate-400">
                    {`${formatClockSeconds(mpris.positionSec)} / ${formatClockSeconds(mpris.lengthSec)}`}
                  </Label>
                </View>
              </View>
            </View>

            {/* 5. System Telemetry Strip */}
            <View className="flex flex-row items-center gap-3 shrink-0 h-[40px] rounded-xl bg-white/[0.04] border border-white/10 px-3 py-1.5">
              <View className="flex flex-col flex-1 gap-1 min-w-0">
                <View className="flex flex-row items-center justify-between">
                  <View className="flex flex-row items-center gap-1">
                    <Icon name="cpu" size={11} color={COLOR.cyan} />
                    <Label className="text-[10px] font-semibold text-slate-300">CPU</Label>
                  </View>
                  <Label className="text-[10px] font-bold text-cyan-300">{`${cpu}%`}</Label>
                </View>
                <View className="flex flex-row items-center w-[138px] h-[4px] rounded-full bg-white/10 overflow-hidden">
                  <View
                    className="h-[4px] rounded-full bg-gradient-to-r from-cyan-400 to-sky-500"
                    animatedStyle={cpuBarStyle}
                  />
                </View>
              </View>

              <View className="shrink-0 w-[1px] h-[20px] bg-white/10" />

              <View className="flex flex-col flex-1 gap-1 min-w-0">
                <View className="flex flex-row items-center justify-between">
                  <View className="flex flex-row items-center gap-1">
                    <Icon name="memory" size={11} color={COLOR.violet} />
                    <Label className="text-[10px] font-semibold text-slate-300">RAM</Label>
                  </View>
                  <Label className="text-[10px] font-bold text-violet-300">{`${ram}%`}</Label>
                </View>
                <View className="flex flex-row items-center w-[138px] h-[4px] rounded-full bg-white/10 overflow-hidden">
                  <View
                    className="h-[4px] rounded-full bg-gradient-to-r from-violet-400 to-indigo-500"
                    animatedStyle={ramBarStyle}
                  />
                </View>
              </View>
            </View>
          </View>
        </View>
      </View>
    </Surface>
  );
}

export default ControlCenter;
