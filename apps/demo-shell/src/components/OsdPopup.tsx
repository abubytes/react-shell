import { useEffect, useRef, useState } from 'react';
import { Surface, View, Text, Icon } from '@react-shell/core';
import { useSpringValue, useAnimatedStyle, interpolate } from '@react-shell/animation';
import { useAudio } from '@react-shell/services';
import { FONT, clamp } from './theme.ts';
import { useOverlaySession } from './useOverlaySession.ts';

export interface OsdPopupProps {
  forceVisible?: boolean;
  hideDelayMs?: number;
}

const SPRING_POP = { stiffness: 360, damping: 28 } as const;
const SPRING_FILL = { stiffness: 320, damping: 30 } as const;
const VOLUME_TRACK_WIDTH = 192;
const PILL = { width: 260, height: 60 } as const;
/** Room around the pill for its shadow and for sliding in. */
const GUTTER = 40;

export function OsdPopup({ forceVisible = false, hideDelayMs = 2000 }: OsdPopupProps) {
  const { volume, muted, isMock } = useAudio();
  const level = clamp(volume, 0, 100);
  const silent = muted || level === 0;

  // Pops up when the level changes, but not for the level it starts with.
  const [osdVisible, setOsdVisible] = useState(false);
  const last = useRef({ volume, muted, isMock });
  useEffect(() => {
    const before = last.current;
    last.current = { volume, muted, isMock };
    // The real level replacing the placeholder isn't a change either.
    if (before.isMock !== isMock) return;
    if (before.volume !== volume || before.muted !== muted) setOsdVisible(true);
  }, [volume, muted, isMock]);
  useEffect(() => {
    if (!osdVisible) return;
    const timer = setTimeout(() => setOsdVisible(false), hideDelayMs);
    return () => clearTimeout(timer);
  }, [osdVisible, volume, muted, hideDelayMs]);

  const shown = forceVisible || osdVisible;
  const { present } = useOverlaySession(shown);

  const visibility = useSpringValue(shown ? 1 : 0, SPRING_POP);
  const popStyle = useAnimatedStyle(
    () => ({
      transform: { translateY: interpolate(visibility.value, [0, 1], [20, 0]) },
      opacity: interpolate(visibility.value, [0, 1], [0, 1], 'clamp'),
    }),
    [visibility],
  );

  // A full-width fill slides into the track, so that its end stays round.
  const fillWidth = useSpringValue(silent ? 0 : (level / 100) * VOLUME_TRACK_WIDTH, SPRING_FILL);
  const fillStyle = useAnimatedStyle(
    () => ({ transform: { translateX: clamp(fillWidth.value, 0, VOLUME_TRACK_WIDTH) - VOLUME_TRACK_WIDTH } }),
    [fillWidth],
  );

  return (
    <Surface
      id="osd-popup"
      layer="overlay"
      anchor={['bottom']}
      margin={{ bottom: 48 - GUTTER }}
      width={PILL.width + GUTTER * 2}
      height={PILL.height + GUTTER * 2}
      keyboardInteractivity="none"
      visible={present}
    >
      <View className="flex flex-col items-center justify-center w-full h-full">
        <View className="shrink-0" style={PILL} animatedStyle={popStyle}>
          <View className="bg-[#12131f]/92 border border-white/15 rounded-full px-4 py-2.5 shadow-2xl flex flex-row items-center gap-3 w-full h-full">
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
              <View className="h-2 rounded-full bg-white/10 overflow-hidden w-[192px]">
                <View
                  className="w-[192px] h-2 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 shrink-0"
                  animatedStyle={fillStyle}
                />
              </View>
            </View>
          </View>
        </View>
      </View>
    </Surface>
  );
}
