import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  createAnimatedStyle,
  createAnimatedValue,
  createTimeoutClock,
  Easing,
  getFrameClock,
  interpolate,
  interpolateColor,
  isAnimatedStyle,
  ManualFrameClock,
  setFrameClock,
  withDecay,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type ExtrapolationConfig,
} from './index.ts';

const originalClock = getFrameClock();
let clock: ManualFrameClock;
beforeEach(() => setFrameClock((clock = new ManualFrameClock())));
afterEach(() => {
  // Animations outlive a clock swap, so finish them before the next test.
  (getFrameClock() as ManualFrameClock).runUntilIdle();
  setFrameClock(originalClock);
});

const linear = { duration: 100, easing: Easing.linear };

describe('spring', () => {
  for (const hz of [30, 60, 120, 144]) {
    for (const [name, damping] of [['under', 12], ['critically ', 2 * Math.sqrt(320)], ['over', 80]] as const) {
      test(`${name}damped settles exactly on the target at ${hz} Hz and goes idle`, () => {
        const v = createAnimatedValue(0);
        v.value = withSpring(100, { stiffness: 320, damping });
        expect(clock.runUntilIdle(hz)).toBeLessThan(5000);
        expect(v.value).toBe(100);
        expect(v.velocity).toBe(0);
        expect(clock.activeCount).toBe(0);
      });
    }
  }

  test('follows the same path at every frame rate', () => {
    const at = (hz: number) => {
      const v = createAnimatedValue(0);
      v.value = withSpring(100, { damping: 12 });
      clock.advance(250, hz);
      const state = [v.value, v.velocity] as const;
      v.stop();
      return state;
    };
    const [x, speed] = at(60);
    expect(x).not.toBe(100);
    for (const hz of [120, 144, 1000]) {
      expect(at(hz)[0]).toBeCloseTo(x, 6);
      expect(at(hz)[1]).toBeCloseTo(speed, 4);
    }
  });

  test('matches numerical integration of the spring equation', () => {
    for (const damping of [10, 2 * Math.sqrt(320), 60]) {
      const v = createAnimatedValue(0);
      v.value = withSpring(1, { stiffness: 320, damping, velocity: 3 });
      let x = 0;
      let speed = 3;
      const dt = 1e-6;
      for (let i = 0; i < 100_000; i++) {
        speed += (-320 * (x - 1) - damping * speed) * dt;
        x += speed * dt;
      }
      clock.advance(100);
      expect(v.value).toBeCloseTo(x, 3);
      expect(v.velocity).toBeCloseTo(speed, 2);
      v.stop();
    }
  });

  test('keeps position and velocity when retargeted', () => {
    const v = createAnimatedValue(0);
    v.value = withSpring(100);
    clock.advance(80);
    const { value, velocity } = v;
    expect(velocity).toBeGreaterThan(100);
    v.value = withSpring(-50);
    expect(v.value).toBe(value);
    expect(v.velocity).toBe(velocity);
    clock.tick(1);
    // Still moving the old way: velocity carried over.
    expect(v.value).toBeGreaterThan(value);
    clock.runUntilIdle();
    expect(v.value).toBe(-50);
  });

  test('a 0..1 spring does not snap early', () => {
    const v = createAnimatedValue(0);
    let last = 0;
    v.subscribe((x) => {
      if (x === 1) expect(Math.abs(1 - last)).toBeLessThan(0.02);
      last = x;
    });
    v.value = withSpring(1);
    clock.runUntilIdle();
    expect(last).toBe(1);
  });

  test('overshootClamping never passes the target', () => {
    const v = createAnimatedValue(0);
    let max = 0;
    v.subscribe((x) => (max = Math.max(max, x)));
    v.value = withSpring(10, { damping: 4, overshootClamping: true });
    clock.runUntilIdle();
    expect(max).toBe(10);
  });

  test('rejects impossible springs, and a NaN target ends without moving', () => {
    expect(() => withSpring(1, { stiffness: 0 })).toThrow(RangeError);
    const v = createAnimatedValue(5);
    v.value = withSpring(NaN);
    clock.runUntilIdle();
    expect(v.value).toBe(5);
  });
});

describe('timing', () => {
  test('is on the curve, then hits the exact end value', () => {
    const v = createAnimatedValue(10);
    v.value = withTiming(20, linear);
    clock.tick(25);
    expect(v.value).toBeCloseTo(12.5, 10);
    expect(v.velocity).toBeCloseTo(100, 6);
    clock.runUntilIdle(144);
    expect(v.value).toBe(20);
    expect(clock.activeCount).toBe(0);
  });

  test('ends on its duration and never jumps more than 100 ms', () => {
    const v = createAnimatedValue(0);
    v.value = withTiming(1, linear);
    expect(clock.runUntilIdle(100)).toBeCloseTo(100, 6);
    v.value = withTiming(0, { duration: 1000, easing: Easing.linear });
    clock.tick(5000);
    expect(v.value).toBeCloseTo(0.9, 10);
  });

  test('easing curves', () => {
    for (const e of [Easing.ease, Easing.easeInOut, Easing.out(Easing.cubic), Easing.inOut(Easing.quad), Easing.back()]) {
      expect(e(0)).toBeCloseTo(0, 10);
      expect(e(1)).toBeCloseTo(1, 10);
    }
    expect(Easing.easeInOut(0.5)).toBeCloseTo(0.5, 6);
    expect(Easing.ease(0.5)).toBeCloseTo(0.8024, 3);
    expect(Easing.bezier(0.3, 0.3, 0.7, 0.7)(0.37)).toBeCloseTo(0.37, 6);
    expect(() => Easing.bezier(2, 0, 0, 0)).toThrow(RangeError);
  });
});

describe('decay', () => {
  test('coasts to the analytic resting point', () => {
    const v = createAnimatedValue(0);
    v.value = withDecay({ velocity: 1000, restSpeedThreshold: 0.001 });
    clock.runUntilIdle();
    expect(v.value).toBeCloseTo(1000 / (-1000 * Math.log(0.998)), 2);
  });

  test('stops at the clamp and inherits velocity', () => {
    const v = createAnimatedValue(0);
    v.value = withSpring(100);
    clock.advance(50);
    v.value = withDecay({ clamp: [0, 40] });
    clock.runUntilIdle();
    expect(v.value).toBe(40);
  });
});

describe('composition', () => {
  test('sequence hands unused time to the next step', () => {
    const v = createAnimatedValue(0);
    v.value = withSequence(withTiming(10, linear), withTiming(0, linear));
    clock.tick(90);
    clock.tick(30);
    expect(v.value).toBeCloseTo(8, 6);
    clock.runUntilIdle();
    expect(v.value).toBe(0);
  });

  test('delay waits, then starts on time', () => {
    const v = createAnimatedValue(0);
    v.value = withDelay(50, withTiming(10, linear));
    clock.tick(40);
    expect(v.value).toBe(0);
    clock.tick(40);
    expect(v.value).toBeCloseTo(3, 6);
  });

  test('repeat restarts, or reverses', () => {
    const v = createAnimatedValue(0);
    v.value = withRepeat(withTiming(10, linear), 2);
    clock.tick(90);
    clock.tick(30);
    expect(v.value).toBeCloseTo(2, 6);
    clock.runUntilIdle();
    expect(v.value).toBe(10);

    v.value = 0;
    v.value = withRepeat(withTiming(10, linear), 2, true);
    clock.tick(90);
    clock.tick(30);
    expect(v.value).toBeCloseTo(8, 6);
    clock.runUntilIdle();
    expect(v.value).toBe(0);
  });

  test('endless repeat runs until stopped, even with zero-length steps', () => {
    const v = createAnimatedValue(0);
    v.value = withRepeat(withTiming(1, { duration: 0 }));
    clock.advance(500);
    expect(v.isAnimating).toBe(true);
    v.stop();
    expect(clock.activeCount).toBe(0);
  });

  test('callbacks report finished or interrupted, and may start the next animation', () => {
    const v = createAnimatedValue(0);
    const log: string[] = [];
    v.value = withTiming(1, linear, (f) => log.push(`a:${f}`));
    clock.tick(10);
    v.value = withTiming(2, linear, (f) => {
      log.push(`b:${f}:${v.value}`);
      v.value = withTiming(3, linear, (g) => log.push(`c:${g}`));
    });
    clock.runUntilIdle();
    expect(log).toEqual(['a:false', 'b:true:2', 'c:true']);
    expect(v.value).toBe(3);
  });

  test('a throwing callback does not stall other animations', () => {
    const a = createAnimatedValue(0);
    const b = createAnimatedValue(0);
    a.value = withTiming(1, { duration: 10 }, () => {
      throw new Error('boom');
    });
    b.value = withTiming(1, linear);
    expect(() => clock.tick(20)).toThrow('boom');
    clock.runUntilIdle();
    expect(b.value).toBe(1);
  });
});

describe('clock', () => {
  test('an idle engine requests no frames; a stopped one cancels its frame', () => {
    const v = createAnimatedValue(0);
    expect(clock.activeCount).toBe(0);
    v.value = withSpring(1);
    expect(clock.activeCount).toBe(1);
    v.stop();
    expect(clock.activeCount).toBe(0);
    v.value = 3;
    expect(clock.activeCount).toBe(0);
  });

  test('time spent idle is not animated', () => {
    const v = createAnimatedValue(0);
    v.value = withTiming(10, linear);
    clock.runUntilIdle();
    clock.tick(5000);
    v.value = withTiming(0, linear);
    clock.tick(10);
    expect(v.value).toBeCloseTo(9, 6);
  });

  test('many values share one frame request', () => {
    const values = Array.from({ length: 20 }, () => createAnimatedValue(0));
    for (const v of values) v.value = withSpring(1);
    expect(clock.activeCount).toBe(1);
  });

  test('swapping the clock mid-animation continues on the new one', () => {
    const v = createAnimatedValue(0);
    v.value = withTiming(10, linear);
    clock.tick(50);
    const next = new ManualFrameClock();
    setFrameClock(next);
    expect(clock.activeCount).toBe(0);
    next.tick(10);
    expect(v.value).toBeCloseTo(6, 6);
  });

  test('works without now()', () => {
    const bare = {
      requestFrame: clock.requestFrame.bind(clock),
      cancelFrame: clock.cancelFrame.bind(clock),
    };
    const v = createAnimatedValue(0, bare);
    v.value = withTiming(10, linear);
    clock.tick(123456);
    expect(v.value).toBeCloseTo(10 / 6, 3);
    clock.tick(20);
    expect(v.value).toBeCloseTo(10 / 6 + 2, 3);
  });

  test('the timeout clock runs near 60 Hz and cancels', async () => {
    const timeouts = createTimeoutClock();
    let frames = 0;
    let id = 0;
    const loop = () => {
      frames++;
      id = timeouts.requestFrame(loop);
    };
    loop();
    await Bun.sleep(300);
    timeouts.cancelFrame(id);
    expect(frames).toBeGreaterThan(8);
    expect(frames).toBeLessThan(25);
    const stopped = frames;
    await Bun.sleep(50);
    expect(frames).toBe(stopped);
  });
});

describe('animated style', () => {
  test('notifies once per frame however many values changed', () => {
    const x = createAnimatedValue(0);
    const y = createAnimatedValue(0);
    const style = createAnimatedStyle(() => ({ left: x.value, top: y.value }));
    expect(isAnimatedStyle(style)).toBe(true);
    const seen: object[] = [];
    const unsubscribe = style.subscribe((s) => seen.push(s));
    x.value = withTiming(10, linear);
    y.value = withTiming(20, linear);
    clock.tick(50);
    expect(seen).toEqual([{ left: 5, top: 10 }]);

    unsubscribe();
    clock.tick(10);
    expect(seen).toHaveLength(1);
    expect(x._dependents.size + y._dependents.size).toBe(0);
    expect((style.evaluate() as { left: number }).left).toBeCloseTo(6, 6);
    expect(x._dependents.size).toBe(0);
  });

  test('a direct set is flushed on the next frame, then the clock idles', () => {
    const x = createAnimatedValue(0);
    const style = createAnimatedStyle(() => ({ left: x.value }));
    const seen: object[] = [];
    style.subscribe((s) => seen.push(s));
    x.value = 1;
    x.value = 2;
    expect(seen).toEqual([]);
    clock.tick();
    expect(seen).toEqual([{ left: 2 }]);
    expect(clock.activeCount).toBe(0);
  });

  test('follows values read conditionally', () => {
    const flag = createAnimatedValue(0);
    const a = createAnimatedValue(1);
    const style = createAnimatedStyle(() => ({ left: flag.value ? a.value : -1 }));
    style.subscribe(() => {});
    expect(a._dependents.size).toBe(0);
    flag.value = 1;
    clock.tick();
    expect(a._dependents.size).toBe(1);
    flag.value = 0;
    clock.tick();
    expect(a._dependents.size).toBe(0);
  });
});

describe('interpolate', () => {
  test('extends by default, clamps or passes through on request', () => {
    const go = (v: number, e?: ExtrapolationConfig) => interpolate(v, [0, 1], [20, 0], e);
    expect(go(0.5)).toBe(10);
    expect(go(1.5)).toBe(-10);
    expect(go(1.5, 'clamp')).toBe(0);
    expect(go(-1, 'clamp')).toBe(20);
    expect(go(7, 'identity')).toBe(7);
    expect(go(-1, { left: 'clamp' })).toBe(20);
    expect(go(2, { left: 'clamp' })).toBe(-20);
  });

  test('several segments, steps, exact ends and NaN', () => {
    expect(interpolate(15, [0, 10, 20], [0, 100, 0])).toBe(50);
    expect(interpolate(10, [0, 10, 20], [0, 100, 0])).toBe(100);
    expect(interpolate(30, [0, 10, 20], [0, 100, 0])).toBe(-100);
    expect(interpolate(5, [0, 5, 5, 10], [0, 1, 8, 9])).toBe(1);
    expect(interpolate(5.0001, [0, 5, 5, 10], [0, 1, 8, 9])).toBeCloseTo(8, 3);
    expect(interpolate(1, [0, 1], [0.1, 0.7])).toBe(0.7);
    expect(interpolate(NaN, [0, 1], [3, 4])).toBe(3);
  });

  test('rejects bad ranges', () => {
    expect(() => interpolate(0, [0], [0])).toThrow(RangeError);
    expect(() => interpolate(0, [0, 1], [0])).toThrow(RangeError);
    expect(() => interpolate(0, [1, 0], [0, 1])).toThrow(RangeError);
    expect(() => interpolate(0, [0, 1], ['10px', '20px'])).toThrow('not a color');
  });

  test('colors clamp, and transparent does not turn gray', () => {
    expect(interpolate(0.5, [0, 1], ['#000000', '#ffffff'])).toBe('rgba(128, 128, 128, 1)');
    expect(interpolate(9, [0, 1], ['#000000', '#ffffff'])).toBe('rgba(255, 255, 255, 1)');
    expect(interpolate(0.5, [0, 1], ['transparent', '#ffffff'])).toBe('rgba(255, 255, 255, 0.5)');
    const red = { r: 1, g: 0, b: 0, a: 1 };
    const blue = { r: 0, g: 0, b: 1, a: 1 };
    expect(interpolateColor(0.25, red, blue)).toEqual({ r: 0.75, g: 0, b: 0.25, a: 1 });
  });
});

test('value subscriptions', () => {
  const v = createAnimatedValue(0);
  const seen: number[] = [];
  const unsubscribe = v.subscribe((x) => seen.push(x));
  v.value = 1;
  v.value = 1;
  unsubscribe();
  v.value = 2;
  expect(seen).toEqual([1]);
});
