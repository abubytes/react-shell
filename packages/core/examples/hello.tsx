// A top bar with text, a hover/press-able button and a looping spring.
//   source scripts/hypr-env.sh && [REACT_SHELL_STATS=1] bun packages/core/examples/hello.tsx [--still]
import { useEffect, useState } from 'react';
import { Icon, Pressable, renderShell, Shell, Surface, Text, View } from '@react-shell/core';
import { useAnimatedStyle, useAnimatedValue, useSpringValue, withRepeat, withSequence, withSpring } from '@react-shell/animation';

const still = process.argv.includes('--still');

function Ball() {
  const x = useAnimatedValue(0);
  useEffect(() => {
    if (still) return;
    const spring = { stiffness: 120, damping: 12 };
    x.animate(withRepeat(withSequence(withSpring(180, spring), withSpring(0, spring)), -1));
  }, [x]);
  const style = useAnimatedStyle(
    () => ({ transform: { translateX: x.value, scale: 0.8 + x.value / 600, rotateDeg: x.value }, opacity: 0.6 + Math.min(0.4, x.value / 400) }),
    [x],
  );
  return (
    <View className="w-[208px] h-[28px] rounded-full bg-white/10 overflow-hidden">
      <View className="w-[28px] h-[28px] rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400" animatedStyle={style} />
    </View>
  );
}

function Button() {
  const [count, setCount] = useState(0);
  const [hovered, setHovered] = useState(false);
  const scale = useSpringValue(hovered ? 1.06 : 1, { stiffness: 400, damping: 18 });
  const style = useAnimatedStyle(() => ({ transform: { scale: scale.value } }), [scale]);
  return (
    <Pressable
      className="flex-row items-center gap-2 px-4 h-[30px] rounded-full border border-white/20 bg-indigo-500"
      hoverClassName="bg-violet-500"
      pressedClassName="bg-rose-500"
      animatedStyle={style}
      onHoverChange={setHovered}
      onPress={() => setCount((n) => n + 1)}
    >
      <Icon name="sparkles" size={14} color="#ffffff" />
      <Text className="text-sm font-semibold text-white">{`Pressed ${count}`}</Text>
    </Pressable>
  );
}

renderShell(
  <Shell>
    <Surface id="hello" namespace="core-hello" anchor={['top', 'left', 'right']} height={60} exclusiveZone={60}>
      <View className="flex-1 m-2 px-4 flex-row items-center justify-between rounded-2xl bg-[#12131f]/95 border border-white/10 shadow-lg">
        <View className="flex-row items-center gap-2 flex-1">
          <Icon name="terminal" size={18} color="#818cf8" />
          <Text className="text-base font-bold text-slate-50">Hello from react-shell</Text>
          <Text className="text-xs text-slate-400">React 19 → Yoga → Cairo → layer-shell</Text>
        </View>
        <Ball />
        <View className="flex-1 flex-row justify-end">
          <Button />
        </View>
      </View>
    </Surface>
  </Shell>,
);
