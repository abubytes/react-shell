export {
  createRafClock,
  createTimeoutClock,
  FrameClock,
  getFrameClock,
  ManualFrameClock,
  setFrameClock,
  type FrameCallback,
} from './clock.ts';
export { Easing, type EasingFunction } from './easing.ts';
export {
  isAnimation,
  withDecay,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type Animation,
  type CompletionCallback,
  type DecayConfig,
  type SpringConfig,
  type TimingConfig,
} from './animations.ts';
export {
  AnimatedValue,
  cancelAnimation,
  createAnimatedValue,
  createAnimatedValue as createSharedValue,
} from './value.ts';
export { createAnimatedStyle, isAnimatedStyle, type AnimatedStyleHandle } from './style.ts';
export {
  interpolate,
  interpolateColor,
  type Extrapolation,
  type ExtrapolationConfig,
} from './interpolate.ts';
export {
  useAnimatedStyle,
  useAnimatedValue,
  useAnimatedValue as useSharedValue,
  usePresence,
  useSpringValue,
  useTimingValue,
  type FollowOptions,
  type Presence,
  type PresenceConfig,
} from './hooks.ts';
