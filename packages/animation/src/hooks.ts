import { useLayoutEffect, useMemo, useRef, useState, type DependencyList } from 'react';
import {
  withSpring,
  withTiming,
  type Animation,
  type CompletionCallback,
  type SpringConfig,
  type TimingConfig,
} from './animations.ts';
import { createAnimatedStyle, type AnimatedStyleHandle } from './style.ts';
import { AnimatedValue } from './value.ts';

/** An AnimatedValue that lives as long as the component and stops when it unmounts. */
export function useAnimatedValue(initial: number): AnimatedValue {
  const [value] = useState(() => new AnimatedValue(initial));
  useLayoutEffect(() => () => value.stop(), [value]);
  return value;
}

export interface FollowOptions {
  /** Where the value starts on mount. Default: at the target, so nothing moves. */
  from?: number;
  onComplete?: CompletionCallback;
}

function useFollow(target: number, from: number | undefined, start: () => Animation): AnimatedValue {
  const value = useAnimatedValue(from ?? target);
  useLayoutEffect(() => {
    if (value.isAnimating || value.value !== target) value.animate(start());
    // A new config object on each render must not restart the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, target]);
  return value;
}

/** Springs to `target` whenever it changes, keeping the velocity of any spring it interrupts. */
export function useSpringValue(target: number, config: SpringConfig & FollowOptions = {}): AnimatedValue {
  return useFollow(target, config.from, () => withSpring(target, config, config.onComplete));
}

/** Eases to `target` whenever it changes. */
export function useTimingValue(target: number, config: TimingConfig & FollowOptions = {}): AnimatedValue {
  return useFollow(target, config.from, () => withTiming(target, config, config.onComplete));
}

/**
 * A style computed from AnimatedValues, for the `animatedStyle` prop. It is recomputed when a value
 * it reads through `.value` changes. List everything else it uses in `deps`.
 */
export function useAnimatedStyle<T extends object>(
  compute: () => T,
  deps?: DependencyList,
): AnimatedStyleHandle<T> {
  // Without deps this makes a new handle on each render, so `compute` is never stale.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => createAnimatedStyle(compute), deps as DependencyList);
}

export interface PresenceConfig extends SpringConfig {
  /** Animate in when mounted already visible. Default true. */
  appear?: boolean;
}

export interface Presence {
  /** Whether to render. Stays true until the exit animation ends. */
  mounted: boolean;
  /** 0 hidden, 1 shown. Springs may briefly pass either end. */
  progress: AnimatedValue;
}

/** Keeps something mounted while it animates out. */
export function usePresence(visible: boolean, config: PresenceConfig = {}): Presence {
  const [mounted, setMounted] = useState(visible);
  // Adjusts during render, so the first visible frame already has the content.
  if (visible && !mounted) setMounted(true);

  const progress = useAnimatedValue(visible && config.appear === false ? 1 : 0);
  const wanted = useRef(visible);
  useLayoutEffect(() => {
    wanted.current = visible;
    const target = visible ? 1 : 0;
    if (!progress.isAnimating && progress.value === target) {
      if (!visible) setMounted(false);
      return;
    }
    progress.animate(
      withSpring(target, config, (finished) => {
        if (finished && !wanted.current) setMounted(false);
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, visible]);

  return { mounted: mounted || visible, progress };
}
