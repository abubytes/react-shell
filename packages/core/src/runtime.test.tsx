import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { useEffect, useState } from 'react';
import { AnimatedValue, createAnimatedStyle, getFrameClock, useAnimatedStyle, useSpringValue, withTiming } from '@react-shell/animation';
import { inputRegion, nodesAt } from './input.ts';
import { useOutputs } from './outputs.ts';
import { Input, Pressable, ScrollView, Shell, Surface, Text, View } from './primitives.tsx';
import { ShellRuntime } from './runtime.ts';
import { SceneView, ShellNode, type KeyEvent, type PointerEvent } from './scene.ts';
import { FakeBackend, settle, type FakeSurface } from './testing.ts';

let backend: FakeBackend;
let runtime: ShellRuntime;

beforeEach(() => {
  backend = new FakeBackend();
  runtime = new ShellRuntime(backend);
});
afterEach(() => runtime.destroy());

/** Renders, configures and shows the first frame. */
async function show(element: React.ReactNode) {
  runtime.render(element);
  await settle();
  await backend.configure();
  await backend.vblank();
  await backend.vblank();
  return backend.live[0]!;
}

describe('overlays', () => {
  test('a press outside of a surface is not a click on it', async () => {
    const log: string[] = [];
    const surface = await show(
      <Surface width={100} height={50} keyboardInteractivity="exclusive" onPressOutside={() => log.push('outside')}>
        <View className="w-full h-full" onClick={() => log.push('click')} />
      </Surface>,
    );
    await backend.click(surface, 10, 10);
    expect(log).toEqual(['click']);
    await backend.click(surface, -40, 10);
    await backend.click(surface, 50, 50.5);
    expect(log).toEqual(['click', 'outside', 'outside']);
  });

  test('a surface of one color is filled, not painted', async () => {
    const App = ({ opacity = 1, text = '' }) => (
      <Surface width={300} height={200}>
        <View className="absolute inset-0 bg-black"><View className="w-full h-full bg-white" style={{ opacity }} /></View>
        {text ? <Text>{text}</Text> : null}
      </Surface>
    );
    runtime.render(<App opacity={0.5} />);
    await settle();
    const surface = backend.live[0]!;
    surface.canFill = true;
    await backend.configure();
    await backend.vblank();
    expect(surface.fills).toEqual([{ r: 0.5, g: 0.5, b: 0.5, a: 1 }]);
    expect(surface.frames).toHaveLength(0);

    runtime.render(<App opacity={0.5} text="hello" />);
    await backend.vblank();
    expect(surface.fills).toHaveLength(1);
    expect(surface.frames).toHaveLength(1);

    runtime.render(<App opacity={1} />);
    await backend.vblank();
    expect(surface.fills.at(-1)).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  });
});

describe('surfaces', () => {
  test('creates surfaces with the right configuration', async () => {
    const bar = await show(
      <Shell>
        <Surface id="bar" anchor={['top', 'left', 'right']} exclusiveZone={40} margin={{ top: 4 }} />
        <Surface layer="overlay" anchor={{ right: true }} width={300} height={200} keyboardInteractivity="exclusive" />
        <Surface visible={false} width={10} height={10} />
      </Shell>,
    );
    expect(backend.live).toHaveLength(2);
    expect(bar.config).toMatchObject({
      layer: 'top', width: 0, height: 40, exclusiveZone: 40, keyboardInteractivity: 'none',
      anchor: { top: true, left: true, right: true, bottom: false }, margin: { top: 4, left: 0 }, namespace: 'react-shell-bar',
    });
    expect(backend.live[1]!.config).toMatchObject({ layer: 'overlay', width: 300, height: 200, keyboardInteractivity: 'exclusive' });
  });

  test('sizes a surface to its content and follows it', async () => {
    const App = ({ text }: { text: string }) => (
      <Surface anchor={['bottom']}><View className="p-2"><Text style={{ fontSize: 10, lineHeight: 12 }}>{text}</Text></View></Surface>
    );
    const surface = await show(<App text="abcd" />);
    expect([surface.config.width, surface.config.height]).toEqual([36, 28]);
    runtime.render(<App text="abcdefgh" />);
    await backend.vblank();
    expect(surface.config.width).toBe(56);
    expect(backend.surfaces).toHaveLength(1);
  });

  test('updates in place, but recreates for what cannot change', async () => {
    const first = await show(<Surface width={100} height={20} />);
    await show(<Surface width={150} height={20} margin={3} />);
    expect(backend.live).toEqual([first]);
    expect(first.config).toMatchObject({ width: 150, margin: { left: 3 } });
    await show(<Surface width={150} height={20} layer="bottom" />);
    expect(first.destroyed).toBe(true);
    expect(backend.live).toHaveLength(1);
  });

  test('hiding removes the surface but keeps state', async () => {
    let bump!: () => void;
    const Counter = () => {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      return <Text>{`n=${n}`}</Text>;
    };
    const App = ({ visible }: { visible: boolean }) => <Surface width={99} height={20} visible={visible}><Counter /></Surface>;
    const first = await show(<App visible />);
    bump();
    await backend.vblank();
    await show(<App visible={false} />);
    expect(first.destroyed).toBe(true);
    const second = await show(<App visible />);
    expect(second.frames[0]!.calls.find(([op]) => op === 'drawText')?.[1]).toBe('n=1');
  });

  test('output="all" gives each monitor a copy', async () => {
    const App = () => <><Text>{`${useOutputs().length}`}</Text><Surface output="all" width={50} height={10} /></>;
    await show(<App />);
    expect(backend.live.map((s) => s.config.output)).toEqual(['FAKE-1']);
    backend.outputList = [...backend.outputList, { ...backend.outputList[0]!, index: 1, name: 'FAKE-2' }];
    await backend.send({ type: 'outputs' });
    expect(backend.live.map((s) => s.config.output)).toEqual(['FAKE-1', 'FAKE-2']);
    backend.outputList = backend.outputList.slice(0, 1);
    await backend.send({ type: 'outputs' });
    expect(backend.live.map((s) => s.config.output)).toEqual(['FAKE-1']);
  });

  test('a new runtime takes over surfaces it also has', async () => {
    const [a, b] = (await show(<><Surface id="a" width={50} height={10} /><Surface id="b" width={50} height={10} /></>), backend.live);
    const keep = runtime.release();
    runtime = new ShellRuntime(backend, { keep });
    runtime.render(<Surface id="a" width={50} height={10}><Text>new</Text></Surface>);
    await settle();
    expect([a!.destroyed, b!.destroyed]).toEqual([false, true]);
    expect(backend.surfaces).toHaveLength(2);
    expect(a!.frames.at(-1)!.calls.some(([op, text]) => op === 'drawText' && text === 'new')).toBe(true);
  });
});

describe('crashes', () => {
  const Bad = ({ on }: { on: boolean }) => {
    if (on) throw new Error('boom');
    return <Text>fine</Text>;
  };
  const BadAbove = ({ on }: { on: boolean }) => {
    if (on) throw new Error('above');
    return <Surface id="above" width={10} height={10} />;
  };
  const App = ({ inside = false, above = false }) => (
    <Shell>
      <Surface id="bar" anchor={['top', 'left', 'right']} height={40} exclusiveZone={40}><Bad on={inside} /></Surface>
      <BadAbove on={above} />
      <Surface id="good" width={50} height={10} />
    </Shell>
  );
  const names = () => backend.live.map((s) => s.config.namespace);
  const texts = (surface: FakeSurface) => surface.frames.at(-1)!.calls.filter(([op]) => op === 'drawText').map(([, text]) => text);

  test('an error inside a surface shows up there, and nowhere else', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    const bar = await show(<App />);
    await show(<App inside />);
    expect(log).toHaveBeenCalled();
    expect(names()).toEqual(['react-shell-bar', 'react-shell-above', 'react-shell-good']);
    expect(bar.destroyed).toBe(false);
    expect(bar.config).toMatchObject({ height: 40, exclusiveZone: 40 });
    expect(texts(bar)).toEqual(['Crashed: boom']);

    // Retried in a while, when rendered again.
    await show(<App />);
    expect(texts(bar)).toEqual(['Crashed: boom']);
    const now = spyOn(performance, 'now').mockImplementation(() => 1e9);
    await show(<App />);
    now.mockRestore();
    await backend.vblank();
    expect(texts(bar)).toEqual(['fine']);
    log.mockRestore();
  });

  test('an error in a component around a surface removes only that one', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    await show(<App />);
    await show(<App above />);
    expect(names()).toEqual(['react-shell-bar', 'react-shell-good']);
    log.mockRestore();
  });
});

test('an opacity group is clipped to what it draws', async () => {
  const surface = await show(
    <Surface width={900} height={500}>
      <View style={{ position: 'absolute', left: 100, top: 50, transform: { scale: 2 } }}>
        <View style={{ width: 40, height: 20, opacity: 0.5, backgroundColor: '#ff0000' }}>
          <View style={{ width: 10, height: 10, backgroundColor: '#00ff00' }} />
        </View>
      </View>
    </Surface>,
  );
  const calls = surface.frames[0]!.calls;
  const push = calls.findIndex(([op]) => op === 'pushOpacity');
  const [, clip] = calls.slice(0, push).filter(([op]) => op === 'clipRect').at(-1)!;
  // In the scaled parent's coordinates, a little more than the box.
  expect(clip.x).toBeWithin(96, 100);
  expect(clip.y).toBeWithin(46, 50);
  expect(clip.x + clip.width).toBeWithin(141, 145);
  expect(clip.y + clip.height).toBeWithin(71, 75);
});

test('a lone fill fades without a group', async () => {
  const surface = await show(
    <Surface width={90} height={50}><View style={{ width: 40, height: 20, opacity: 0.5, backgroundColor: 'rgba(255, 0, 0, 0.5)' }} /></Surface>,
  );
  const calls = surface.frames[0]!.calls;
  expect(calls.some(([op]) => op === 'pushOpacity')).toBe(false);
  expect(calls.find(([op]) => op === 'fillRect')![3].a).toBeCloseTo(0.25, 2);
});

describe('frames', () => {
  test('draws at most once per frame event and stops when nothing changes', async () => {
    let set!: (n: number) => void;
    const App = () => {
      const [n, setN] = useState(0);
      set = setN;
      return <Surface width={100} height={20}><Text>{`${n}`}</Text></Surface>;
    };
    const surface = await show(<App />);
    const before = surface.frames.length;
    for (let i = 1; i <= 5; i++) {
      set(i);
      await Bun.sleep(1);
    }
    expect(surface.frames.length).toBe(before + 1);
    await backend.vblank();
    expect(surface.frames.length).toBe(before + 2);
    await backend.vblank();
    await backend.vblank();
    expect(surface.frames.length).toBe(before + 2);
  });

  test('retries when the compositor holds every buffer', async () => {
    const App = ({ c }: { c: string }) => <Surface width={100} height={20} className={c} />;
    const surface = await show(<App c="bg-red-500" />);
    const before = surface.frames.length;
    surface.busy = true;
    runtime.render(<App c="bg-blue-500" />);
    await settle();
    expect(surface.frames.length).toBe(before);
    surface.busy = false;
    await Bun.sleep(40);
    expect(surface.frames.length).toBe(before + 1);
  });

  test('repaints only what changed', async () => {
    const App = ({ c, x, show = true }: { c: string; x: number; show?: boolean }) => (
      <Surface width={200} height={100}>
        <View className={`absolute top-[10px] left-[10px] w-[20px] h-[20px] ${c}`} />
        <View className="absolute top-[50px] w-[20px] h-[20px] bg-white" style={{ left: x }} />
        {show ? <View className="absolute top-[80px] left-[150px] w-[10px] h-[10px] bg-white" /> : null}
      </Surface>
    );
    const surface = await show(<App c="bg-red-500" x={100} />);
    const next = async (element: React.ReactNode) => {
      runtime.render(element);
      await backend.vblank();
      return surface.frames.at(-1)!;
    };
    let frame = await next(<App c="bg-blue-500" x={100} />);
    expect(frame.damage).toEqual([{ x: 8, y: 8, width: 24, height: 24 }]);
    expect(frame.calls.filter(([op]) => op === 'fillRect')).toHaveLength(1);
    frame = await next(<App c="bg-blue-500" x={60} />);
    expect(frame.damage).toEqual([{ x: 58, y: 48, width: 64, height: 24 }]); // old and new place
    frame = await next(<App c="bg-blue-500" x={60} show={false} />);
    expect(frame.damage![0]!.x).toBeLessThanOrEqual(149);
    expect(frame.damage![0]!.x + frame.damage![0]!.width).toBeGreaterThanOrEqual(160);
  });

  test('two changes far apart leave what is between them alone', async () => {
    const App = ({ c }: { c: string }) => (
      <Surface width={900} height={40}>
        <View className={`absolute left-0 w-[20px] h-[20px] ${c}`} />
        <View className="absolute left-[400px] w-[20px] h-[20px] bg-white" />
        <View className={`absolute left-[800px] w-[20px] h-[20px] ${c}`} />
      </Surface>
    );
    const surface = await show(<App c="bg-red-500" />);
    runtime.render(<App c="bg-blue-500" />);
    await backend.vblank();
    const frame = surface.frames.at(-1)!;
    expect(frame.damage!.map(({ x, width }) => [x, width])).toEqual([[-2, 24], [798, 24]]);
    expect(frame.calls.filter(([op]) => op === 'fillRect')).toHaveLength(2);
  });

  test('text that keeps its size is repainted without a new layout', async () => {
    const App = ({ time }: { time: string }) => (
      <Surface width={200} height={40}><View className="flex-row gap-10"><Text>{time}</Text><Text>after</Text></View></Surface>
    );
    const surface = await show(<App time="10:59" />);
    const next = async (time: string) => {
      runtime.takeStats();
      runtime.render(<App time={time} />);
      await backend.vblank();
      const texts = surface.frames.at(-1)!.calls.filter(([op]) => op === 'drawText').map(([, text]) => text);
      return { texts, layouts: runtime.takeStats().layouts };
    };
    expect(await next('11:00')).toEqual({ texts: ['11:00'], layouts: 0 });
    expect(await next('11:01')).toEqual({ texts: ['11:01'], layouts: 0 });
    expect(await next('noon, or so')).toMatchObject({ layouts: 1, texts: ['noon, or so', 'after'] });
    expect(await next('11:02, sharp')).toMatchObject({ layouts: 1 });
  });
});

describe('animation', () => {
  test('animated styles reach the scene without React renders, one step per frame', async () => {
    let renders = 0;
    const x = new AnimatedValue(0);
    const handle = createAnimatedStyle(() => ({ transform: `translateX(${x.value}px)`, opacity: 1 - x.value / 200, width: 20 + x.value }));
    const App = () => {
      renders++;
      return <Surface width={300} height={50}><View className="h-4 bg-white" animatedStyle={handle} /></Surface>;
    };
    const surface = await show(<App />);
    const node = () => runtime.container.root.children[0]!.children[0]!;
    const before = [surface.frames.length, renders];
    x.animate(withTiming(100, { duration: 120 }));
    await settle();
    for (let i = 0; i < 20; i++) {
      await Bun.sleep(10);
      await backend.vblank();
    }
    expect(x.value).toBe(100);
    expect(node().style).toMatchObject({ width: 120, opacity: 0.5, transform: { translateX: 100 } });
    expect(node().rect.width).toBe(120);
    expect(renders).toBe(before[1]!);
    expect(surface.frames.length - before[0]!).toBeGreaterThan(5);
    const settled = surface.frames.length;
    await Bun.sleep(60);
    await backend.vblank();
    expect(surface.frames.length).toBe(settled);
    expect((getFrameClock() as any).wanted).toBe(false);
  });

  test('keeps moving without frame events, and unsubscribes on unmount', async () => {
    let value!: AnimatedValue;
    const App = ({ to }: { to: number }) => {
      value = useSpringValue(to, { stiffness: 400, damping: 30 });
      const style = useAnimatedStyle(() => ({ opacity: value.value }), [value]);
      return <Surface width={30} height={50}><View className="h-4 bg-white" animatedStyle={style} /></Surface>;
    };
    await show(<App to={0} />);
    runtime.render(<App to={1} />);
    await Bun.sleep(350); // no vblank: the screen is off
    expect(value.value).toBeGreaterThan(0);
    runtime.render(null);
    await settle();
    expect(value._dependents.size).toBe(0);
    expect(value.isAnimating).toBe(false);
  });

  test('a hidden surface still lets animations finish', async () => {
    const v = new AnimatedValue(0);
    runtime.render(<Surface visible={false} width={1} height={1} />);
    v.animate(withTiming(1, { duration: 50 }));
    await Bun.sleep(200);
    expect(v.value).toBe(1);
  });
});

describe('pointer', () => {
  test('hit-tests through transforms, clips and z-order', async () => {
    await show(
      <Surface width={200} height={100}>
        <View {...({ id: 'a' } as object)} className="absolute w-[20px] h-[20px]" style={{ transform: { translateX: 100, scale: 2, rotateDeg: 45 } }} />
        <View {...({ id: 'clip' } as object)} className="absolute top-[50px] w-[30px] h-[30px] overflow-hidden">
          <View {...({ id: 'b' } as object)} className="absolute w-[100px] h-[30px]" />
        </View>
        <View {...({ id: 'c' } as object)} className="absolute top-[50px] left-[60px] w-[30px] h-[30px]" style={{ zIndex: 5 }} />
        <View {...({ id: 'd' } as object)} className="absolute top-[50px] left-[60px] w-[30px] h-[30px]" />
      </Surface>,
    );
    const surface = runtime.container.root.children[0]!;
    const at = (x: number, y: number) => nodesAt(surface, x, y)[0]?.props.id;
    expect(at(110, 10)).toBe('a');
    expect(at(110, 34)).toBe('a'); // the rotated corner
    expect(at(126, 26)).toBeUndefined(); // in the bounding box, outside the diamond
    expect(at(10, 10)).toBeUndefined(); // where it would be without the transform
    expect(at(10, 60)).toBe('b');
    expect(at(45, 60)).toBeUndefined(); // clipped
    expect(at(70, 60)).toBe('c');
    expect(at(500, 500)).toBeUndefined();
  });

  test('hover, press, click and cursor', async () => {
    const log: string[] = [];
    const surface = await show(
      <Surface width={200} height={100}>
        <View onClick={() => log.push('outer click')}>
          <Pressable
            className="w-[50px] h-[20px] bg-white" hoverClassName="bg-red-500" pressedClassName="w-[60px]"
            onPress={() => log.push('press')} onClick={(e) => { log.push('click'); e.stopPropagation(); }}
            onPressIn={() => log.push('in')} onPressOut={() => log.push('out')}
            onHoverIn={() => log.push('hover')} onHoverOut={() => log.push('leave')}
          />
        </View>
      </Surface>,
    );
    const node = runtime.container.root.children[0]!.children[0]!.children[0]!;
    await backend.move(surface, 10, 10);
    expect([backend.cursor, node.props.className]).toEqual(['pointer', 'w-[50px] h-[20px] bg-white bg-red-500']);
    await backend.button(surface, 10, 10, true);
    expect(node.props.className).toContain('w-[60px]');
    await backend.button(surface, 10, 10, false);
    await backend.move(surface, 10, 90);
    expect(backend.cursor).toBe('default');
    expect(log).toEqual(['hover', 'in', 'out', 'press', 'click', 'leave']);
    // Dragged off before releasing: no click.
    log.length = 0;
    await backend.move(surface, 10, 10);
    await backend.button(surface, 10, 10, true);
    await backend.button(surface, 190, 90, false);
    expect(log).toEqual(['hover', 'in', 'out']);
  });

  test('drags stay with the pressed node; disabled pressables ignore input', async () => {
    const xs: number[] = [];
    let pressed = 0;
    const surface = await show(
      <Surface width={200} height={100}>
        <View className="w-[20px] h-[20px]" onPointerMove={(e) => e.button === 0 && xs.push(e.x)} />
        <Pressable disabled className="w-[20px] h-[20px]" onPress={() => pressed++} />
      </Surface>,
    );
    await backend.button(surface, 5, 5, true);
    await backend.move(surface, 150, 90);
    await backend.button(surface, 150, 90, false);
    await backend.move(surface, 8, 8);
    expect(xs).toEqual([150]);
    await backend.click(surface, 5, 30);
    expect(pressed).toBe(0);
  });

  test('a throwing handler does not stop the others', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    let outer = 0;
    const surface = await show(
      <Surface width={200} height={100} style={{}}>
        <View onClick={() => outer++}><View className="h-4" onClick={() => { throw new Error('x'); }} /></View>
      </Surface>,
    );
    await backend.click(surface, 5, 5);
    expect(outer).toBe(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  test('wheel events bubble, then scroll a ScrollView', async () => {
    const deltas: number[] = [];
    let stop = false;
    const surface = await show(
      <Surface width={100} height={50}>
        <ScrollView className="h-[50px]" onScroll={(e) => { deltas.push(e.deltaY); if (stop) e.preventDefault(); }}>
          <View className="h-[120px] shrink-0 bg-white" />
        </ScrollView>
      </Surface>,
    );
    const scroll = () => backend.send({ type: 'scroll', surfaceId: surface.id, deltaX: 0, deltaY: 50 });
    const view = runtime.container.root.children[0]!.children[0]!;
    await backend.move(surface, 10, 10);
    await scroll();
    expect(view.scrollY).toBe(50);
    await backend.vblank();
    expect(view.children[0]!.rect.y).toBe(-50);
    await scroll();
    expect(view.scrollY).toBe(70);
    stop = true;
    await backend.send({ type: 'scroll', surfaceId: surface.id, deltaX: 0, deltaY: -50 });
    expect(view.scrollY).toBe(70);
    expect(deltas).toEqual([50, 50, -50]);
  });

  test('only painted and interactive areas take input', async () => {
    const surface = await show(
      <Surface width={200} height={100}>
        <View className="absolute left-[10px] top-[10px] w-[20px] h-[20px] bg-white"><Pressable className="w-[5px] h-[5px]" /></View>
        <View className="absolute left-[100px] top-[10px] w-[20px] h-[20px]" onClick={() => {}} style={{ transform: { translateX: 10 } }} />
        <View className="absolute left-[150px] w-[20px] h-[20px]"><Text>just text</Text></View>
        <View className="absolute left-[180px] w-[20px] h-[20px] bg-white opacity-0" />
      </Surface>,
    );
    expect(surface.region).toEqual([
      { x: 10, y: 10, width: 20, height: 20 },
      { x: 110, y: 10, width: 20, height: 20 },
    ]);
    expect(inputRegion(runtime.container.root.children[0]!)).toEqual(surface.region);
  });

  test('pointerEvents none is drawn but lets clicks through', async () => {
    const surface = await show(
      <Surface width={200} height={100}>
        <View pointerEvents="none" className="absolute left-0 top-0 w-[200px] h-[100px] bg-white">
          <Pressable className="w-[5px] h-[5px] bg-black" />
        </View>
        <View className="absolute left-[50px] top-[10px] w-[20px] h-[20px] bg-white" />
        <View pointerEvents="box-none" className="absolute left-[100px] top-0 w-[60px] h-[60px] bg-white">
          <Pressable className="w-[10px] h-[10px]" />
        </View>
      </Surface>,
    );
    expect(surface.region).toEqual([{ x: 50, y: 10, width: 20, height: 20 }, { x: 100, y: 0, width: 10, height: 10 }]);
  });

  test('clicks go through a pointerEvents none overlay to what is below', async () => {
    let pressed = 0;
    const surface = await show(
      <Surface width={100} height={100}>
        <Pressable onPress={() => pressed++} className="w-[100px] h-[100px] bg-black" />
        <View pointerEvents="none" className="absolute left-0 top-0 w-[100px] h-[100px] border border-white" />
      </Surface>,
    );
    await backend.click(surface, 50, 50);
    expect(pressed).toBe(1);
  });
});

describe('keyboard', () => {
  function Field({ initial = '', onSubmit, onKey }: { initial?: string; onSubmit?: () => void; onKey?: (k: string) => void }) {
    const [value, setValue] = useState(initial);
    return (
      <Surface width={200} height={30} onKeyDown={(e) => onKey?.(e.key)}>
        <Input autoFocus value={value} onChangeText={setValue} onSubmit={onSubmit} placeholder="Search" className="h-[30px]" />
      </Surface>
    );
  }
  const value = () => runtime.container.root.children[0]!.children[0]!.children[0]!;

  test('typing, moving and deleting in an Input', async () => {
    let submitted = 0;
    const surface = await show(<Field onSubmit={() => submitted++} />);
    expect([value().textContent, value().props.caretIndex]).toEqual(['Search', 0]);
    for (const key of ['h', 'é', 'l', 'o', 'ArrowLeft', 'l', 'Home', '>', 'End', '😀', 'Backspace', '!']) await backend.key(surface, key);
    expect(value().textContent).toBe('>héllo!');
    await backend.key(surface, ' ');
    await backend.key(surface, 'x');
    await backend.key(surface, 'w', { ctrlKey: true });
    expect(value().textContent).toBe('>héllo! ');
    await backend.key(surface, 'u', { ctrlKey: true });
    expect(value().textContent).toBe('Search');
    await backend.key(surface, 'Enter');
    expect(submitted).toBe(1);
  });

  test('keys typed before React re-renders are not lost', async () => {
    const surface = await show(<Field />);
    await Promise.all(['a', 'b', 'c'].map((k) => backend.key(surface, k)));
    expect(value().textContent).toBe('abc');
  });

  test('unfocused keys reach the surface; clicking focuses and Tab cycles', async () => {
    const keys: string[] = [];
    const focus: string[] = [];
    const Box = ({ id }: { id: string }) => <View {...({ focusable: true, onFocusChange: (f: boolean) => focus.push(`${id}${f ? '+' : '-'}`) } as object)} className="h-[10px]" />;
    const surface = await show(<Surface width={100} height={40} onKeyDown={(e) => keys.push(e.key)}><Box id="a" /><Box id="b" /></Surface>);
    await backend.key(surface, 'Escape');
    expect(keys).toEqual(['Escape']);
    await backend.click(surface, 5, 5);
    await backend.key(surface, 'Tab');
    await backend.key(surface, 'Tab', { shiftKey: true });
    await backend.click(surface, 5, 35); // keeps the focus
    expect(focus).toEqual(['a+', 'a-', 'b+', 'b-', 'a+']);
  });

  test('autofocus works again when a surface is shown again', async () => {
    const App = ({ visible }: { visible: boolean }) => (
      <Surface width={100} height={30} visible={visible}><Input autoFocus value="" onChangeText={() => {}} /></Surface>
    );
    await show(<App visible />);
    expect(runtime.input.focused).not.toBeNull();
    await show(<App visible={false} />);
    expect(runtime.input.focused).toBeNull();
    await show(<App visible />);
    expect(runtime.input.focused).not.toBeNull();
  });
});

test('destroy unmounts, removes surfaces and restores the clock', async () => {
  let cleaned = false;
  const App = () => {
    useEffect(() => () => void (cleaned = true), []);
    return <Surface width={10} height={10} />;
  };
  await show(<App />);
  const during = getFrameClock();
  runtime.destroy();
  expect([cleaned, backend.live.length, backend.destroyed]).toEqual([true, 0, true]);
  expect(getFrameClock()).not.toBe(during);
});

describe('for other libraries on the scene', () => {
  test('every button and key arrives, with coordinates', async () => {
    const log: string[] = [];
    const at = (name: string) => (e: PointerEvent) => log.push(`${name} ${e.button} ${e.x},${e.y}`);
    const surface = await show(
      <Surface width={100} height={50} onKeyDown={(e) => log.push(`down ${e.key}`)} onKeyUp={(e) => log.push(`up ${e.key}`)}>
        <View className="w-full h-full" onPointerDown={at('down')} onPointerUp={at('up')} onContextMenu={at('menu')} onClick={at('click')} />
      </Surface>,
    );
    const button = (n: number, pressed: boolean, x = 10) =>
      backend.send({ type: 'pointerbutton', surfaceId: surface.id, x, y: 20, button: n, pressed });
    await button(0, true);
    await button(0, false, 12);
    expect(log.splice(0)).toEqual(['down 0 10,20', 'up 0 12,20', 'click 0 12,20']);
    await button(2, true);
    await button(2, false);
    await button(1, true);
    await button(1, false);
    expect(log.splice(0)).toEqual(['down 2 10,20', 'menu 2 10,20', 'up 2 10,20', 'down 1 10,20', 'up 1 10,20']);
    // Another button meanwhile doesn't end a press.
    await button(0, true);
    await button(2, true);
    await button(2, false);
    await button(0, false);
    expect(log.splice(0).filter((l) => l.startsWith('click'))).toHaveLength(1);
    const key = { type: 'key' as const, surfaceId: surface.id, repeat: false, key: 'a', text: 'a', keysym: 0, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    await backend.send({ ...key, pressed: true });
    await backend.send({ ...key, pressed: false });
    expect(log).toEqual(['down a', 'up a']);
  });

  test('class variants follow the pointer, the focus and attributes, without React', async () => {
    let renders = 0;
    const App = ({ open = false }) => {
      renders++;
      return (
        <Surface width={100} height={50}>
          <View className="w-[50px] h-[50px] bg-black hover:bg-white active:bg-red-500 data-[open=true]:rounded-lg" data-open={open} />
          <Pressable disabled className="w-[10px] h-[10px] disabled:opacity-50" />
        </Surface>
      );
    };
    const surface = await show(<App />);
    const box = () => runtime.container.root.children[0]!.children[0]!;
    const before = renders;
    expect(box().style.backgroundColor).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    await backend.move(surface, 10, 10);
    expect(box().style.backgroundColor).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    await backend.button(surface, 10, 10, true);
    expect((box().style.backgroundColor as { g: number }).g).toBeLessThan(0.5);
    await backend.button(surface, 10, 10, false);
    await backend.send({ type: 'pointerleave', surfaceId: surface.id });
    expect(box().style.backgroundColor).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(renders).toBe(before);
    expect(runtime.container.root.children[0]!.children[1]!.style.opacity).toBe(0.5);
    expect(box().style.borderRadius).toBeUndefined();
    runtime.render(<App open />);
    expect(box().style.borderRadius).toBe(8);
  });

  test('a scene view holds nodes that React does not know, and they can take the focus', async () => {
    let host: ShellNode | null = null;
    const ref = (node: ShellNode | null) => void (host = node);
    const keys: string[] = [];
    const surface = await show(<Surface width={100} height={50}><SceneView ref={ref} className="w-full h-full" /></Surface>);
    const child = new ShellNode('view', { focusable: true, className: 'w-[20px] h-[20px] bg-black focus:bg-white', onKeyDown: (e: KeyEvent) => keys.push(e.key) });
    host!.appendChild(child);
    await backend.vblank();
    expect(surface.frames.at(-1)!.calls.filter(([op]) => op === 'fillRect')).toHaveLength(1);

    child.focus();
    await backend.key(surface, 'x');
    expect(keys).toEqual(['x']);
    expect(child.style.backgroundColor).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    child.blur();
    await backend.key(surface, 'y');
    runtime.focus(child);
    await backend.key(surface, 'z');
    expect(keys).toEqual(['x', 'z']);

    runtime.render(<Surface width={100} height={50} />);
    expect(child.disposed).toBe(true);
  });
});

describe('onLayout', () => {
  test('reports the surface-local rect once, and again when it moves', async () => {
    const seen: string[] = [];
    const App = ({ pad }: { pad: number }) => (
      <Surface width={200} height={40}>
        <View style={{ flexDirection: 'row', paddingLeft: pad }}>
          <View style={{ width: 30, height: 20 }} />
          <View style={{ width: 50, height: 10 }} onLayout={(r) => seen.push(`${r.x},${r.y},${r.width},${r.height}`)} />
        </View>
      </Surface>
    );
    await show(<App pad={0} />);
    await settle();
    expect(seen).toEqual(['30,0,50,10']);
    runtime.render(<App pad={5} />);
    await settle();
    await backend.vblank();
    await settle();
    expect(seen).toEqual(['30,0,50,10', '35,0,50,10']);
  });
});
