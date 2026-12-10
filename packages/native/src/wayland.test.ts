// Against a live compositor. Run `source scripts/hypr-env.sh` first; skipped without one.
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { buildVirtualInput, startVirtualInput } from '../test/virtual-input.ts';
import { Display, type NativeEvent, type Surface, type SurfaceOptions } from './index.ts';

type EventOf<T extends NativeEvent['type']> = Extract<NativeEvent, { type: T }>;
const PATIENCE = 8000;
const RED = { r: 1, g: 0, b: 0, a: 1 };

describe.skipIf(!process.env.WAYLAND_DISPLAY)('Wayland', () => {
  let displays: Display[] = [];
  afterEach(() => {
    for (const d of displays) d.disconnect();
    displays = [];
  });

  function connect(): Display {
    const d = Display.connect();
    displays.push(d);
    return d;
  }

  async function nextEvent<T extends NativeEvent['type']>(
    d: Display, type: T, match: (e: EventOf<T>) => boolean = () => true, timeout = PATIENCE,
  ): Promise<EventOf<T>> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (d.poll(0) < 0) throw new Error('connection lost');
      for (let e = d.pollEvent(); e; e = d.pollEvent()) {
        if (e.type === type && match(e as EventOf<T>)) return e as EventOf<T>;
      }
      await Bun.sleep(2); // not a blocking poll: it would stall the helper's pipe
    }
    throw new Error(`no ${type} event`);
  }

  function paint(s: Surface, callback = false): void {
    expect(s.beginFrame()).toBe(true);
    s.draw.roundedRect(0, 0, s.size.width, s.size.height, 0, RED);
    expect(s.endFrame(callback)).toBe(true);
  }

  async function show(d: Display, options: SurfaceOptions): Promise<Surface> {
    const s = d.createSurface({ namespace: 'rs-native-test', layer: 'overlay', ...options });
    await nextEvent(d, 'configure', (e) => e.surfaceId === s.id);
    paint(s);
    d.roundtrip();
    return s;
  }

  const strip: SurfaceOptions = { anchor: ['top', 'left', 'right'], height: 30 };

  function layers(): { namespace: string; pid: number; x: number; y: number; w: number; h: number; level: string }[] {
    const out = Bun.spawnSync(['hyprctl', 'layers', '-j']).stdout.toString();
    const found = [];
    for (const monitor of Object.values(JSON.parse(out)) as any[]) {
      for (const [level, list] of Object.entries(monitor.levels) as any) {
        for (const l of list) if (l.pid === process.pid) found.push({ ...l, level });
      }
    }
    return found;
  }

  test('lists outputs', () => {
    const [output] = connect().outputs();
    expect(output!.name).not.toBe('');
    expect(output!.width).toBeGreaterThan(0);
    expect(output!.refresh).toBeGreaterThan(1);
  });

  test('connecting to nothing throws', () => {
    expect(() => Display.connect('no-such-socket')).toThrow('no-such-socket');
  });

  test('a stretched surface gets the output width and real frames', async () => {
    const d = connect();
    const output = d.outputs()[0]!;
    const s = d.createSurface({ ...strip, namespace: 'rs-native-test', output: output.name });
    expect(s.beginFrame()).toBe(false); // not configured
    expect(s.requestFrame()).toBe(false); // not on screen
    const { width, height } = await nextEvent(d, 'configure');
    expect(height).toBe(30);
    expect(width).toBeCloseTo(output.width / s.scale, -1);
    expect(s.size).toEqual({ width, height, configured: true });
    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      paint(s, true);
      times.push((await nextEvent(d, 'frame', (e) => e.surfaceId === s.id)).time);
    }
    const mean = (times[9]! - times[0]!) / 9;
    expect(mean).toBeGreaterThan((1000 / output.refresh) * 0.9); // never faster than the output
    expect(s.getPixel(5, 5)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(s.requestFrame()).toBe(true);
    await nextEvent(d, 'frame');
  });

  test('reconfigures, hides, shows and moves', async () => {
    const d = connect();
    const s = await show(d, strip);
    expect(layers()).toMatchObject([{ namespace: 'rs-native-test', h: 30, level: '3' }]);

    s.updateConfig({ height: 50, margin: { left: 10 } });
    const bigger = await nextEvent(d, 'configure', (e) => e.height === 50);
    paint(s);
    expect(s.size.width).toBe(bigger.width);

    s.setVisible(false);
    expect(s.beginFrame()).toBe(false);
    expect(s.requestFrame()).toBe(false);
    s.setVisible(true);
    await nextEvent(d, 'configure');
    paint(s, true);
    await nextEvent(d, 'frame');

    // Dropping the right anchor is only valid together with a width.
    s.updateConfig({ anchor: ['bottom', 'left'], width: 200, height: 20, layer: 'top', margin: {} });
    await nextEvent(d, 'configure', (e) => e.width === 200 && e.height === 20);
    paint(s);
    s.updateConfig({ anchor: ['bottom', 'left', 'right'], width: 0 }); // and back
    await nextEvent(d, 'configure', (e) => e.width > 200);
    paint(s);
    expect(d.roundtrip()).toBe(true);
    expect(layers()).toMatchObject([{ level: '2', h: 20 }]);

    s.destroy();
    s.destroy();
    d.roundtrip();
    await Bun.sleep(50);
    expect(s.beginFrame()).toBe(false);
  });

  test('damage frames keep the picture across buffers', async () => {
    const d = connect();
    const s = await show(d, strip);
    for (let i = 0; i < 6; i++) {
      const x = 100 + i * 20;
      while (!s.beginFrameDamage({ x, y: 0, width: 10, height: 30 })) await nextEvent(d, 'frame');
      s.draw.roundedRect(x, 0, 10, 30, 0, { r: 0, g: 0, b: 1, a: 1 });
      s.endFrame(true);
      await nextEvent(d, 'frame');
      for (let j = 0; j <= i; j++) expect(s.getPixel(105 + j * 20, 15)).toEqual({ r: 0, g: 0, b: 255, a: 255 });
      expect(s.getPixel(95, 15)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    }
  });

  test('invalid options throw instead of killing the connection', () => {
    const d = connect();
    expect(() => d.createSurface({ anchor: ['top'], height: 10 })).toThrow('left and right');
    expect(() => d.createSurface({ anchor: ['left'], width: 10 })).toThrow('top and bottom');
    expect(() => d.createSurface({ ...strip, output: 'nope' })).toThrow('nope');
    expect(d.roundtrip()).toBe(true);
  });

  test('watch delivers events without polling and stops cleanly', async () => {
    const d = connect();
    const s = d.createSurface({ ...strip, namespace: 'rs-native-test' });
    let frames = 0;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), PATIENCE);
      const stop = d.watch((e) => {
        if (e.type === 'configure') paint(s, true);
        if (e.type !== 'frame') return;
        if (++frames < 10) return paint(s, true);
        clearTimeout(timer);
        stop();
        resolve();
      });
    });
    paint(s, true);
    await Bun.sleep(100);
    expect(frames).toBe(10);
  });

  test('surfaces do not leak file descriptors', async () => {
    const { readdirSync } = await import('node:fs');
    const d = connect();
    const count = () => readdirSync('/proc/self/fd').length;
    (await show(d, strip)).destroy();
    d.roundtrip();
    const before = count();
    for (let i = 0; i < 15; i++) {
      const s = await show(d, strip);
      s.destroy();
    }
    d.roundtrip();
    expect(count()).toBeLessThanOrEqual(before);
  });

  // Real events through the compositor, from virtual devices.
  describe('input', () => {
    let helper: string;
    beforeAll(() => {
      helper = buildVirtualInput();
    });

    test('pointer, with input regions', async () => {
      const d = connect();
      const { width, height } = d.outputs()[0]!;
      // Away from where other shells put their bars.
      const s = await show(d, { anchor: ['bottom', 'right'], width: 200, height: 100, margin: { right: 60, bottom: 60 }, exclusiveZone: -1 });
      const left = width - 260;
      const top = height - 160;
      const move = (x: number, y: number) => `move ${left + x} ${top + y} ${width} ${height}`;
      const input = startVirtualInput(helper);
      try {
        input.send(move(-50, -50), 'sleep 50', move(20, 30), 'sleep 50', move(40, 50));
        const enter = await nextEvent(d, 'pointer-enter');
        expect(enter.surfaceId).toBe(s.id);
        const motion = await nextEvent(d, 'pointer-motion', (e) => e.x > 38);
        expect([Math.round(motion.x), Math.round(motion.y)]).toEqual([40, 50]);
        d.setCursor('pointer');
        d.setCursor('no-such-cursor');

        input.send('button 272 1', 'button 272 0', 'button 273 1', 'button 273 0');
        expect(await nextEvent(d, 'pointer-button')).toMatchObject({ button: 0, pressed: true });
        expect(await nextEvent(d, 'pointer-button')).toMatchObject({ button: 0, pressed: false });
        expect(await nextEvent(d, 'pointer-button')).toMatchObject({ button: 2, pressed: true });
        input.send('scroll 0 15');
        const axis = await nextEvent(d, 'pointer-axis');
        expect(axis.deltaX).toBe(0);
        expect(axis.deltaY).toBeGreaterThan(0);

        s.setInputRects([{ x: 0, y: 0, width: 100, height: 100 }]);
        d.roundtrip();
        input.send(move(150, 50));
        await nextEvent(d, 'pointer-leave');
        input.send(move(50, 60));
        await nextEvent(d, 'pointer-enter');
        s.setInputRects([]);
        d.roundtrip();
        input.send(move(51, 61), 'sleep 30', move(52, 62));
        await nextEvent(d, 'pointer-leave');
        s.setInputRects(null);
        d.roundtrip();
        input.send(move(150, 60), 'sleep 30', move(151, 61));
        await nextEvent(d, 'pointer-enter');
        expect(d.roundtrip()).toBe(true);
      } finally {
        await input.close();
      }
    }, 30000);

    test('keyboard: focus, text, modifiers and repeat', async () => {
      // The seat only has a keyboard while the helper runs, so that comes first.
      const input = startVirtualInput(helper);
      try {
        await Bun.sleep(300);
        const d = connect();
        const s = await show(d, { ...strip, anchor: ['bottom', 'right'], width: 60, height: 20, keyboard: 'exclusive' });
        await nextEvent(d, 'keyboard-enter', (e) => e.surfaceId === s.id);
        input.send('key 30 1', 'key 30 0');
        expect(await nextEvent(d, 'key', (e) => e.pressed)).toMatchObject({
          key: 'a', text: 'a', keycode: 30, keysym: 0x61, repeat: false,
        });
        expect(await nextEvent(d, 'key')).toMatchObject({ pressed: false, key: 'a', text: '' });

        input.send('key 42 1', 'mods 1', 'key 30 1', 'key 30 0', 'key 42 0', 'mods 0');
        expect(await nextEvent(d, 'key', (e) => e.pressed && e.keycode === 30)).toMatchObject({
          key: 'A', text: 'A', modifiers: { shift: true, ctrl: false },
        });
        input.send('key 29 1', 'mods 4', 'key 30 1', 'key 30 0', 'key 29 0', 'mods 0');
        expect(await nextEvent(d, 'key', (e) => e.pressed && e.keycode === 30)).toMatchObject({
          key: 'a', text: '', modifiers: { ctrl: true },
        });
        input.send('key 28 1', 'key 28 0');
        expect(await nextEvent(d, 'key', (e) => e.pressed && e.keycode === 28)).toMatchObject({ key: 'Enter', text: '' });

        input.send('key 48 1');
        await nextEvent(d, 'key', (e) => e.pressed && e.keycode === 48);
        for (let i = 0; i < 3; i++) {
          expect(await nextEvent(d, 'key')).toMatchObject({ repeat: true, pressed: true, text: 'b' });
        }
        input.send('key 48 0');
        await nextEvent(d, 'key', (e) => !e.pressed);
        await Bun.sleep(100);
        expect(d.drain().filter((e) => e.type === 'key')).toEqual([]);

        s.updateConfig({ keyboard: 'none' });
        await nextEvent(d, 'keyboard-leave');
      } finally {
        await input.close();
      }
    }, 30000);

    test('on-demand keyboard focus comes with a click', async () => {
      const d = connect();
      const { width, height } = d.outputs()[0]!;
      const s = await show(d, { anchor: ['bottom', 'right'], width: 60, height: 60, margin: { bottom: 60, right: 60 }, exclusiveZone: -1, keyboard: 'on-demand' });
      const input = startVirtualInput(helper);
      try {
        input.send(`move 5 ${height - 5} ${width} ${height}`, 'sleep 30', `move ${width - 90} ${height - 90} ${width} ${height}`, 'sleep 30', 'button 272 1', 'button 272 0');
        expect((await nextEvent(d, 'keyboard-enter')).surfaceId).toBe(s.id);
      } finally {
        await input.close();
      }
    }, 30000);
  });
});
