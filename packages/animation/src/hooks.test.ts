import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createContext, createElement, StrictMode, useLayoutEffect, type ReactNode } from 'react';
import createReconciler from 'react-reconciler';
import { ConcurrentRoot, DefaultEventPriority, NoEventPriority } from 'react-reconciler/constants.js';
import {
  getFrameClock,
  interpolate,
  ManualFrameClock,
  setFrameClock,
  useAnimatedStyle,
  usePresence,
  useSpringValue,
  useTimingValue,
  type AnimatedStyleHandle,
  type AnimatedValue,
  type Presence,
} from './index.ts';

// The smallest renderer that runs hooks: components here render no host elements.
const noop = () => {};
let priority = NoEventPriority;
const reconciler = createReconciler({
  supportsMutation: true,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  getRootHostContext: () => null,
  getChildHostContext: () => null,
  prepareForCommit: () => null,
  resetAfterCommit: noop,
  clearContainer: noop,
  detachDeletedInstance: noop,
  getCurrentUpdatePriority: () => priority,
  setCurrentUpdatePriority: (p: number) => (priority = p),
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: noop,
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  requestPostPaintCallback: noop,
  maySuspendCommit: () => false,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
});

function createRoot() {
  const root = reconciler.createContainer({}, ConcurrentRoot, null, false, null, '', (e: unknown) => { throw e; }, noop, noop, noop);
  return (element: ReactNode) => {
    reconciler.updateContainerSync(element, root, null, null);
    reconciler.flushSyncWork();
  };
}

const originalClock = getFrameClock();
let clock: ManualFrameClock;
beforeEach(() => setFrameClock((clock = new ManualFrameClock())));
afterEach(() => {
  // Animations outlive a clock swap, so finish them before the next test.
  (getFrameClock() as ManualFrameClock).runUntilIdle();
  setFrameClock(originalClock);
});

let renders = 0;
let value: AnimatedValue;
let styles: object[] = [];

function Pill({ active }: { active: boolean }) {
  renders++;
  const width = useSpringValue(active ? 40 : 24, { stiffness: 420, damping: 28 });
  const style: AnimatedStyleHandle<any> = useAnimatedStyle(() => ({ width: width.value }), [width]);
  value = width;
  useLayoutEffect(() => style.subscribe((s: object) => styles.push(s)), [style]);
  return null;
}

beforeEach(() => {
  renders = 0;
  styles = [];
});

test('a target change animates the style without rendering again', () => {
  const render = createRoot();
  render(createElement(Pill, { active: false }));
  expect(value.value).toBe(24);
  expect(clock.activeCount).toBe(0);

  render(createElement(Pill, { active: true }));
  clock.runUntilIdle();
  expect(renders).toBe(2);
  expect(styles.length).toBeGreaterThan(5);
  expect(styles.at(-1)).toEqual({ width: 40 });
  render(null);
});

test('retargeting mid-flight keeps velocity', () => {
  const render = createRoot();
  render(createElement(Pill, { active: false }));
  render(createElement(Pill, { active: true }));
  clock.advance(50);
  const { velocity } = value;
  expect(velocity).toBeGreaterThan(0);
  render(createElement(Pill, { active: false }));
  expect(value.velocity).toBe(velocity);
  clock.runUntilIdle();
  expect(value.value).toBe(24);
  render(null);
});

test('unmounting stops the animation and drops subscriptions', () => {
  const render = createRoot();
  render(createElement(Pill, { active: false }));
  render(createElement(Pill, { active: true }));
  clock.tick();
  expect(value._dependents.size).toBe(1);
  render(null);
  expect(value.isAnimating).toBe(false);
  expect(value._dependents.size).toBe(0);
  expect(clock.activeCount).toBe(0);
});

test('`from` animates on mount, and survives StrictMode remounting effects', () => {
  function Toast() {
    value = useTimingValue(1, { from: 0, duration: 100 });
    return null;
  }
  const render = createRoot();
  render(createElement(StrictMode, null, createElement(Toast)));
  expect(value.value).toBe(0);
  clock.runUntilIdle();
  expect(value.value).toBe(1);
  render(null);
});

test('a style sees fresh props when they are in deps', () => {
  let handle!: AnimatedStyleHandle<{ x: number }>;
  function Box({ range }: { range: number }) {
    const v = useSpringValue(1);
    handle = useAnimatedStyle(() => ({ x: interpolate(v.value, [0, 1], [0, range]) }), [v, range]);
    return null;
  }
  const render = createRoot();
  render(createElement(Box, { range: 5 }));
  const first = handle;
  render(createElement(Box, { range: 5 }));
  expect(handle).toBe(first);
  render(createElement(Box, { range: 9 }));
  expect(handle.evaluate()).toEqual({ x: 9 });
  render(null);
});

test('usePresence stays mounted through exit, and an interrupted exit recovers', async () => {
  let presence!: Presence;
  function Panel({ open }: { open: boolean }) {
    presence = usePresence(open);
    return null;
  }
  const flush = async () => {
    await Bun.sleep(5);
    reconciler.flushSyncWork();
  };
  const render = createRoot();
  render(createElement(Panel, { open: false }));
  expect(presence.mounted).toBe(false);

  render(createElement(Panel, { open: true }));
  expect(presence.mounted).toBe(true);
  expect(presence.progress.value).toBe(0);
  clock.runUntilIdle();
  expect(presence.progress.value).toBe(1);

  render(createElement(Panel, { open: false }));
  clock.advance(50);
  expect(presence.mounted).toBe(true);
  render(createElement(Panel, { open: true }));
  clock.runUntilIdle();
  await flush();
  expect(presence.mounted).toBe(true);

  render(createElement(Panel, { open: false }));
  clock.runUntilIdle();
  await flush();
  expect(presence.mounted).toBe(false);
  render(null);
});
