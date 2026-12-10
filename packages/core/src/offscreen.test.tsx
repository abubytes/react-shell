import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useState } from 'react';
import { AnimatedValue, createAnimatedStyle } from '@react-shell/animation';
import { OffscreenSurface } from '@react-shell/native';
import { collectDamage } from './damage.ts';
import { computeSurfaceLayout } from './nodes.ts';
import { paintSurface } from './painter.ts';
import { createShellContainer } from './reconciler.ts';
import { ShellRuntime } from './runtime.ts';
import { FakeBackend, settle } from './testing.ts';
import { NativePaintContext } from './wayland.ts';
import { Icon, iconNames, Image, Input, renderOffscreen, renderToPng, Surface, Text, View, type OffscreenRender } from './index.ts';

let render: OffscreenRender | null = null;
const draw = (...args: Parameters<typeof renderOffscreen>) => (render = renderOffscreen(...args));
afterEach(() => {
  render?.dispose();
  render = null;
});
const rgb = (x: number, y: number) => {
  const { r, g, b, a } = render!.pixel(x, y);
  return [r, g, b, a];
};
const inked = (x: number, y: number, w: number, h: number) => {
  let n = 0;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (render!.pixel(i, j).a > 40) n++;
  return n;
};

describe('pixels', () => {
  test('boxes, rounded corners, borders and transparency', () => {
    draw(
      <Surface width={100} height={50}>
        <View className="w-[40px] h-[40px] rounded-[20px]" style={{ backgroundColor: '#ff0000', borderColor: '#0000ff', borderWidth: 4 }} />
      </Surface>,
    );
    expect(rgb(20, 20)).toEqual([255, 0, 0, 255]);
    expect(rgb(20, 1)).toEqual([0, 0, 255, 255]);
    expect(rgb(1, 1)[3]).toBe(0);
    expect(rgb(80, 20)).toEqual([0, 0, 0, 0]);
  });

  test('gradients, opacity groups, clipping and transforms', () => {
    draw(
      <View className="w-[200px] h-[60px]">
        <View className="absolute w-[100px] h-[20px]" style={{ backgroundGradient: { angleDeg: 90, stops: [{ offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { offset: 0.5, color: { r: 0, g: 1, b: 0, a: 1 } }, { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } }] } }} />
        <View className="absolute top-[30px] w-[20px] h-[20px] opacity-50 overflow-hidden" style={{ backgroundColor: '#ffffff' }}>
          <View className="w-[90px] h-[10px]" style={{ backgroundColor: '#000000' }} />
        </View>
        <View className="absolute left-[120px] top-[20px] w-[40px] h-[10px]" style={{ backgroundColor: '#00ff00', transform: { rotateDeg: 90 } }} />
      </View>,
    );
    expect(rgb(0, 10)[0]).toBeGreaterThan(245);
    expect(rgb(50, 10)[1]).toBeGreaterThan(245);
    expect(rgb(99, 10)[2]).toBeGreaterThan(245);
    expect(rgb(10, 45)[3]).toBeWithin(126, 130);
    expect(rgb(10, 35)).toEqual([0, 0, 0, rgb(10, 45)[3]!]); // one group: no white shows through
    expect(rgb(50, 35)[3]).toBe(0);
    expect(rgb(140, 8)).toEqual([0, 255, 0, 255]);
    expect(rgb(125, 25)[3]).toBe(0);
  });

  test('shadows fall outside the box', () => {
    draw(<View className="p-[30px]"><View className="w-[40px] h-[40px]" style={{ shadow: { offsetX: 0, offsetY: 5, blur: 10, spread: 0, color: { r: 0, g: 0, b: 0, a: 1 } } }} /></View>);
    expect(rgb(50, 75)[3]).toBeGreaterThan(40);
    expect(rgb(50, 50)[3]).toBe(0);
  });

  test('text is drawn, fits its measured box, wraps and ellipsizes', () => {
    draw(
      <View className="w-[200px] items-start text-white">
        <Text className="text-base">Hello</Text>
        <Text className="text-sm w-[80px]">several words that wrap</Text>
        <Text className="text-sm w-[80px] truncate">several words that do not wrap</Text>
      </View>,
    );
    const [one, wrapped, cut] = render!.surface.children[0]!.children.map((n) => n.rect);
    expect(one!.width).toBeWithin(30, 60);
    expect(inked(one!.x, one!.y, one!.width, one!.height)).toBeGreaterThan(50);
    expect(inked(one!.width + 3, one!.y, 60, one!.height)).toBe(0);
    expect(wrapped!.height).toBe(cut!.height * Math.round(wrapped!.height / cut!.height));
    expect(wrapped!.height / cut!.height).toBeGreaterThanOrEqual(2);
    expect(inked(82, cut!.y, 100, cut!.height)).toBe(0);
  });

  test('every icon draws something inside its box', () => {
    draw(<View className="flex-row w-[2000px] h-[24px]">{iconNames.map((n) => <Icon key={n} name={n} size={24} color="#ffffff" />)}</View>);
    iconNames.forEach((name, i) => expect([name, inked(i * 24, 0, 24, 24) > 15]).toEqual([name, true]));
  });

  test('an input shows its text', () => {
    draw(<Input value="abc" onChangeText={() => {}} className="w-[100px] h-[20px]" style={{ color: '#ffffff' }} />);
    expect(inked(0, 0, 100, 20)).toBeGreaterThan(20);
  });

  test('repaints after state changes and keeps state across updates', () => {
    let set!: (c: string) => void;
    const Box = ({ size }: { size: number }) => {
      const [color, setColor] = useState('#ff0000');
      set = setColor;
      return <View style={{ width: size, height: 10, backgroundColor: color }} />;
    };
    draw(<Box size={10} />);
    set('#0000ff');
    render!.repaint();
    expect(rgb(5, 5)).toEqual([0, 0, 255, 255]);
    render!.update(<Box size={30} />);
    expect([render!.width, rgb(25, 5)]).toEqual([30, [0, 0, 255, 255]]);
  });
});

test('picks a surface by id and reports errors', () => {
  const shell = <><Surface id="a" width={10} height={10} /><Surface id="b" width={20} height={10} /></>;
  expect(draw(shell, { surface: 'b' }).width).toBe(20);
  expect(() => renderOffscreen(shell, { surface: 'c' })).toThrow('no visible surface "c"');
  const Bad = () => { throw new Error('boom'); };
  expect(() => renderOffscreen(<Bad />)).toThrow('boom');
  expect(() => renderOffscreen(<Surface width={10} height={10}><Bad /></Surface>)).toThrow('boom');
});

test('renderToPng writes a file', async () => {
  const path = join(tmpdir(), `core-${process.pid}.png`);
  const result = await renderToPng(<View className="bg-red-500" />, { width: 40, height: 20, path });
  expect(result).toEqual({ path, width: 40, height: 20 });
  expect(existsSync(path)).toBe(true);
  rmSync(path);
});

describe('layers', () => {
  const opacity = new AnimatedValue(1);
  const y = new AnimatedValue(0);
  const scale = new AnimatedValue(1);
  const panel = createAnimatedStyle(() => ({ opacity: opacity.value, transform: { translateY: y.value, scale: scale.value } }));
  const rowY = new AnimatedValue(0);
  const row = createAnimatedStyle(() => ({ opacity: 1 - rowY.value / 20, transform: { translateY: rowY.value } }));

  const Scene = ({ color = 'bg-red-500', extra = false }) => (
    <Surface width={200} height={200}>
      <View className="absolute top-[40px] left-[40px]" animatedStyle={panel}>
        <View className="w-[120px] h-[110px] rounded-xl bg-indigo-900 p-2 gap-1 shadow-lg">
          <View className={`w-[30px] h-[20px] ${color}`} />
          <View animatedStyle={row} className="w-full">
            <View className="flex-row gap-1 bg-emerald-600">
              {[1, 2, 3].map((i) => <View key={i} className="w-[10px] h-[10px] bg-white"><View className="w-[4px] h-[4px] bg-black" /></View>)}
            </View>
          </View>
          {extra ? <View className="absolute bottom-[4px] right-[4px] w-[16px] h-[16px] bg-amber-400" /> : null}
        </View>
      </View>
    </Surface>
  );
  const set = (o: number, dy: number, s: number, ry: number) => {
    opacity.value = o;
    y.value = dy;
    scale.value = s;
    rowY.value = ry;
  };

  test('look the same as drawing without, through motion and changes', async () => {
    set(1, 0, 1, 0);
    const direct = renderOffscreen(<Scene />);
    const layered = renderOffscreen(<Scene />, { layers: true });
    const compare = async (tolerance: number, element = <Scene />) => {
      await Bun.sleep(40); // the animated styles
      direct.update(element);
      layered.update(element);
      let worst = 0;
      for (let py = 0; py < 200; py += 2) {
        for (let px = 0; px < 200; px += 2) {
          const a = direct.pixel(px, py);
          const b = layered.pixel(px, py);
          worst = Math.max(worst, ...(['r', 'g', 'b'] as const).map((c) => Math.abs(a[c] * a.a - b[c] * b.a) / 255));
        }
      }
      expect(worst).toBeLessThanOrEqual(tolerance);
    };
    try {
      await compare(0);
      expect(layered.surface.layers.size).toBe(0);
      set(0.5, 10, 1, 0);
      await compare(3);
      expect(layered.surface.layers.size).toBe(1);
      set(0.8, 20, 1, 6);
      await compare(4);
      expect(layered.surface.layers.size).toBe(2); // the row too
      await compare(4, <Scene color="bg-blue-500" />);
      await compare(4, <Scene color="bg-blue-500" extra />);
      set(0.8, 20, 1, 9);
      await compare(4, <Scene color="bg-blue-500" />); // something went
      set(0.3, 0, 1, 0);
      await compare(4);
      set(1, 0, 1, 12);
      await compare(4);
      set(1, 0, 1, 0);
      await compare(0);
      expect(layered.surface.layers.size).toBe(0);
    } finally {
      direct.dispose();
      layered.dispose();
    }
  });

  test('are dropped for a crisp picture when the motion ends away from the natural place', async () => {
    set(1, 0, 0.9, 0);
    const backend = new FakeBackend();
    const runtime = new ShellRuntime(backend);
    try {
      runtime.render(<Scene />);
      await settle();
      Object.assign(backend.live[0]!, { layers: true });
      await backend.configure();
      const last = () => backend.live[0]!.frames.at(-1)!.calls.map(([op]) => op);
      expect(last()).toContain('drawLayer');
      await backend.vblank();
      expect(last()).not.toContain('drawLayer');
      const count = backend.live[0]!.frames.length;
      await backend.vblank();
      expect(backend.live[0]!.frames).toHaveLength(count);
    } finally {
      runtime.destroy();
    }
  });
});

describe('Image', () => {
  const svg = (color: string, size = 'width="40" height="20"') =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${size}><rect width="100%" height="100%" fill="${color}"/></svg>`)}`;

  test('has its natural size, or shape, unless told otherwise', () => {
    const r = draw(
      <Surface width={200} height={200}>
        <View className="items-start">
          <Image src={svg('red')} />
          <Image src={svg('lime')} width={80} />
          <Image src={svg('blue')} className="w-[10px] h-[10px]" />
        </View>
      </Surface>,
    );
    const sizes = r.surface.children[0]!.children.map((n) => [n.rect.width, n.rect.height]);
    expect(sizes).toEqual([[40, 20], [80, 40], [10, 10]]);
    expect(rgb(39, 10)).toEqual([255, 0, 0, 255]);
    expect(rgb(79, 50)).toEqual([0, 255, 0, 255]);
    expect(rgb(5, 65)).toEqual([0, 0, 255, 255]);
  });

  test('is clipped to its corners, inside its border, and shows the fallback when there is no picture', () => {
    draw(
      <Surface width={200} height={60}>
        <View className="flex-row">
          <Image src={svg('red')} fit="cover" className="w-[60px] h-[60px] rounded-[30px]" style={{ borderWidth: 4, borderColor: '#0000ff' }} />
          <Image src="/no/such.png" fallback={<View className="w-[60px] h-[60px] bg-white" />} />
          <Image src={null} fallback={<View className="w-[60px] h-[60px] bg-black" />} />
        </View>
      </Surface>,
    );
    expect(rgb(30, 30)).toEqual([255, 0, 0, 255]);
    expect(rgb(2, 30)).toEqual([0, 0, 255, 255]);
    expect(rgb(3, 3)[3]).toBe(0);
    expect(rgb(90, 30)).toEqual([255, 255, 255, 255]);
    expect(rgb(150, 30)).toEqual([0, 0, 0, 255]);
  });

  test('changes with its source', () => {
    const App = ({ color }: { color: string }) => <Surface width={40} height={20}><Image src={svg(color)} /></Surface>;
    const r = draw(<App color="red" />);
    expect(rgb(5, 5)).toEqual([255, 0, 0, 255]);
    r.update(<App color="blue" />);
    expect(rgb(5, 5)).toEqual([0, 0, 255, 255]);
  });
});

test('a partial repaint leaves no seams, not even at the edges of clipped boxes', async () => {
  // What a compositor sees: only the damage is redrawn. Compared with drawing everything.
  const target = new OffscreenSurface(120, 60);
  const context = new NativePaintContext(target.draw);
  const Scene = ({ n = 0, y = 20 }) => (
    <Surface width={120} height={60}>
      <View className={`absolute left-0 top-0 w-[40px] bg-emerald-500`} style={{ height: y, opacity: n % 2 ? 0.5 : 1 }} />
      <View className="absolute left-[4px] w-[100px] h-[8px] rounded-full bg-zinc-700 overflow-hidden" style={{ top: 20 }}>
        <View className="w-[60px] h-full rounded-full bg-sky-400" />
      </View>
    </Surface>
  );
  const reference = renderOffscreen(<Scene />);
  const container = createShellContainer({ sync: true });
  try {
    for (const [i, scene] of [<Scene />, <Scene n={1} />, <Scene n={2} y={18} />, <Scene n={3} y={18} />, <Scene n={4} y={18} />, <Scene n={5} y={19} />, <Scene n={6} y={19} />, <Scene n={7} y={17} />, <Scene n={8} y={17} />, <Scene n={4} y={20} />].entries()) {
      container.render(scene);
      const surface = container.root.children[0]!;
      computeSurfaceLayout(surface, 120, 60);
      const damage = collectDamage(surface);
      const partial = i > 0 && target.beginFrameDamage(damage) === 'partial';
      if (i === 0) target.beginFrame();
      paintSurface(context, surface, partial ? damage : null);
      target.endFrame();
      reference.update(scene);
      for (let py = 0; py < 60; py++) {
        for (let px = 0; px < 120; px++) {
          const [a, b] = [target.getPixel(px, py), reference.pixel(px, py)];
          if (a.r !== b.r || a.g !== b.g || a.b !== b.b || a.a !== b.a) throw new Error(`step ${i}, ${px},${py}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
        }
      }
    }
  } finally {
    target.destroy();
    reference.dispose();
    container.unmount();
  }
});
