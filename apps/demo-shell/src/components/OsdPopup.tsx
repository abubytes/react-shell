import { useEffect, useRef, useState } from 'react';
import { Surface, View, Text, Icon } from '@react-shell/core';
import { useSpringValue, useAnimatedStyle, interpolate } from '@react-shell/animation';
import { useAudio } from '@react-shell/services';

export interface OsdPopupProps {
  forceVisible?: boolean;
  hideDelayMs?: number;
}

const SPRING_POP = { stiffness: 360, damping: 28 } as const;
const SPRING_FILL = { stiffness: 320, damping: 30 } as const;
const VOLUME_TRACK_WIDTH = 132;
const FONT = { fontFamily: 'IBM Plex Sans, system-ui, sans-serif' } as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function OsdPopup({ forceVisible = false, hideDelayMs = 2000 }: OsdPopupProps) {
  const { volume, muted } = useAudio();
  const level = clamp(volume, 0, 100);
  const silent = muted || level === 0;

  const [osdVisible, setOsdVisible] = useState(forceVisible);
  const skipChangeRef = useRef(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const shown = forceVisible || osdVisible;

  const visibility = useSpringValue(shown ? 1 : 0, SPRING_POP);
  const popStyle = useAnimatedStyle(
    () => ({
      transform: `translateY(${interpolate(visibility.value, [0, 1], [20, 0])}px)`,
      opacity: interpolate(visibility.value, [0, 1], [0, 1]),
    }),
    [visibility],
  );

  const fillWidth = useSpringValue(silent ? 0 : (level / 100) * VOLUME_TRACK_WIDTH, SPRING_FILL);
  const fillStyle = useAnimatedStyle(
    () => ({ width: clamp(fillWidth.value, 0, VOLUME_TRACK_WIDTH) }),
    [fillWidth],
  );

  useEffect(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    if (forceVisible) {
      setOsdVisible(true);
      return;
    }

    if (skipChangeRef.current) {
      skipChangeRef.current = false;
      return;
    }

    setOsdVisible(true);
    hideTimerRef.current = setTimeout(() => {
      setOsdVisible(false);
      hideTimerRef.current = null;
    }, hideDelayMs);

    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [volume, muted, hideDelayMs, forceVisible]);

  return (
    <Surface
      id="osd-popup"
      layer="overlay"
      anchor={['bottom']}
      margin={{ bottom: 48 }}
      width={260}
      height={60}
      keyboardInteractivity="none"
      visible={shown}
    >
      <View
        className="bg-[#12131f]/92 border border-white/15 rounded-full px-4 py-2.5 shadow-2xl flex flex-row items-center gap-3 w-full h-full"
        animatedStyle={popStyle}
      >
        <Icon name={silent ? 'volume-mute' : 'volume'} size={22} color={silent ? '#fb7185' : '#818cf8'} />
        <View className="flex-1 flex flex-col gap-1 min-w-0">
          <View className="flex flex-row items-center justify-between">
            <Text className="text-xs font-semibold text-slate-200" style={FONT}>
              Volume
            </Text>
            <Text className="text-xs font-bold text-slate-50 tabular-nums" style={FONT}>
              {muted ? 'Muted' : `${Math.round(level)}%`}
            </Text>
          </View>
          <View className="h-2 rounded-full bg-white/10 overflow-hidden w-full">
            <View
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 shrink-0"
              animatedStyle={fillStyle}
            />
          </View>
        </View>
      </View>
    </Surface>
  );
}