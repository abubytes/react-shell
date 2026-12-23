// common/widgets/Marquee.qml: one line, elided when static; scrolls sideways only while
// `scroll` (the host's hover) so nothing repaints otherwise (owner, 2026-12-17: CPU).
// Loop: pause 1.4 s, slide to the end (overflow / 40 px/s, min 600 ms, InOutSine),
// pause 1.2 s, back in 350 ms (OutCubic). Faded edges where text is hidden.
import { useEffect, useState } from 'react';
import { Text, View } from '@react-shell/core';
import { Easing, useAnimatedStyle, useAnimatedValue, withDelay, withRepeat, withSequence, withTiming } from '@react-shell/animation';
import { parseColor } from '@react-shell/style';
import { T } from './common.tsx';

export function Marquee({ text, color, size, family, weight, scroll, fadeColor, strike, speed = 40 }: { text: string; color: string; size: number; family: string; weight?: any; scroll: boolean; fadeColor: string; strike?: boolean; speed?: number }) {
  const [w, setW] = useState(0);
  const [full, setFull] = useState(0);
  const overflow = Math.max(0, full - w);
  const running = scroll && overflow > 1;
  const x = useAnimatedValue(0);
  useEffect(() => {
    if (!running) { x.animate(withTiming(0, { duration: 0 })); return; }
    x.animate(withRepeat(withSequence(
      withDelay(1400, withTiming(-overflow, { duration: Math.max(600, (overflow / speed) * 1000), easing: Easing.inOut(Easing.sin) })),
      withDelay(1200, withTiming(0, { duration: 350, easing: Easing.out(Easing.cubic) })),
    ), -1));
  }, [running, overflow]);
  const st = useAnimatedStyle(() => ({ transform: { translateX: x.value } }), [x]);
  const fc = parseColor(fadeColor) ?? { r: 0, g: 0, b: 0, a: 1 };
  const clear = { ...fc, a: 0 };
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // font.strikeout: Pango markup <s>
  const line = (one: boolean) => strike
    ? <Text markup numberOfLines={one ? 1 : undefined} style={{ color, fontSize: size, fontFamily: family, fontWeight: weight } as any}>{`<s>${esc(text)}</s>`}</Text>
    : <T color={color} size={size} family={family} weight={weight} lines={one ? 1 : undefined}>{text}</T>;
  return (
    <View onLayout={(r) => { if (Math.round(r.width) !== w) setW(Math.round(r.width)); }} style={{ flex: 1, overflow: 'hidden', justifyContent: 'center' }}>
      {/* measure the full width off-flow */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, opacity: 0, width: 4000, flexDirection: 'row' }}>
        <View onLayout={(r) => { if (Math.round(r.width) !== full) setFull(Math.round(r.width)); }}>
          <T color={color} size={size} family={family} weight={weight}>{text}</T>
        </View>
      </View>
      {running ? (
        <View animatedStyle={st} style={{ width: full, flexDirection: 'row' }}>
          {line(false)}
        </View>
      ) : line(true)}
      {running ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 14, backgroundGradient: { angleDeg: 90, stops: [{ offset: 0, color: fc }, { offset: 1, color: clear }] } } as any} /> : null}
      {running ? <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 18, backgroundGradient: { angleDeg: 90, stops: [{ offset: 0, color: clear }, { offset: 1, color: fc }] } } as any} /> : null}
    </View>
  );
}
