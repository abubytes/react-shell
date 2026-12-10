import { describe, expect, test } from 'bun:test';
import { StrictMode, Suspense, use, useEffect, useState } from 'react';
import { computeSurfaceLayout, type ShellNode } from './nodes.ts';
import { paintSurface } from './painter.ts';
import { Icon, Surface, Text, View } from './primitives.tsx';
import { createShellContainer } from './reconciler.ts';
import { recordingContext } from './testing.ts';

function mount(element: React.ReactNode, options = {}) {
  const container = createShellContainer({ sync: true, ...options });
  container.render(element);
  return container;
}
const tree = (node: ShellNode): any => (node.children.length ? [node.type, ...node.children.map(tree)] : node.type);
const keys = (node: ShellNode) => node.children.map((c) => c.props.id);

describe('tree operations', () => {
  test('inserts, reorders and removes children in both the scene and the layout', () => {
    const list = (ids: string[]) => (
      <View>
        {ids.map((id) => (
          <View key={id} {...({ id } as object)} style={{ height: 10 }} />
        ))}
      </View>
    );
    const c = mount(list(['a', 'b', 'c']));
    const parent = c.root.children[0]!;
    const b = parent.children[1]!;
    for (const order of [['c', 'a', 'b'], ['b', 'd', 'a'], ['d'], [], ['x', 'b', 'y']]) {
      c.render(list(order));
      expect(keys(parent)).toEqual(order);
      expect(parent.layoutNode.children.map((n) => n.data.props.id)).toEqual(order);
    }
    expect(b.disposed).toBe(true);
    c.unmount();
    expect(parent.disposed).toBe(true);
  });

  test('keeps surfaces nested in views out of the layout', () => {
    const c = mount(
      <Surface width={100} height={50}>
        <View style={{ height: 5 }} />
        <Surface width={10} height={10} />
        <View style={{ height: 7 }} />
      </Surface>,
    );
    const outer = c.root.children[0]!;
    computeSurfaceLayout(outer, 100, 50);
    expect(tree(outer)).toEqual(['surface', 'view', 'surface', 'view']);
    expect(outer.children[2]!.rect.y).toBe(5);
    c.unmount();
  });

  test('joins and updates text, including nested and removed pieces', () => {
    const c = mount(<Text>one</Text>);
    const text = () => c.root.children[0]!.textContent;
    expect(text()).toBe('one');
    c.render(<Text>{'a'}{1}<Text>{'b'}</Text></Text>);
    expect(text()).toBe('a1b');
    c.render(<Text>{'a'}{2}<Text>{'c'}</Text></Text>);
    expect(text()).toBe('a2c');
    c.render(<Text>{null}</Text>);
    expect(text()).toBe('');
    c.render(<Text>two</Text>);
    expect(text()).toBe('two');
    c.unmount();
  });

  test('a render that changes nothing visible invalidates nothing', () => {
    const App = ({ n }: { n: number }) => (
      <Surface width={100} height={50}>
        <View className="bg-red-500 p-2" style={{ shadow: { offsetX: 0, offsetY: n * 0, blur: 1, spread: 0, color: { r: 0, g: 0, b: 0, a: 1 } } }} onClick={() => n}>
          <Text>same</Text>
        </View>
      </Surface>
    );
    const c = mount(<App n={1} />);
    const surface = c.root.children[0]!;
    surface.needsLayout = surface.needsPaint = false;
    c.render(<App n={2} />);
    expect([surface.needsLayout, surface.needsPaint]).toEqual([false, false]);
    c.unmount();
  });

  test('paint-only changes do not cause a layout', () => {
    const App = ({ cls }: { cls: string }) => (
      <Surface width={100} height={50}><View className={`h-4 ${cls}`} /></Surface>
    );
    const c = mount(<App cls="bg-red-500" />);
    const surface = c.root.children[0]!;
    surface.needsLayout = surface.needsPaint = false;
    c.render(<App cls="bg-blue-500" />);
    expect([surface.needsLayout, surface.needsPaint]).toEqual([false, true]);
    c.render(<App cls="bg-blue-500 w-4" />);
    expect(surface.needsLayout).toBe(true);
    c.unmount();
  });

  test('Suspense hides and shows what it already rendered', async () => {
    let resolve!: (v: string) => void;
    let promise: Promise<string> | null = null;
    const Child = () => <Text>{promise ? use(promise) : 'ready'}</Text>;
    const App = () => <Surface width={9} height={9}><Suspense fallback={<Icon name="clock" />}><Child /></Suspense></Surface>;
    const c = mount(<App />);
    const surface = c.root.children[0]!;
    promise = new Promise((r) => (resolve = r));
    c.render(<App />);
    expect(surface.children.map((n) => [n.type, n.style.display])).toEqual([['text', 'none'], ['icon', undefined]]);
    resolve('done');
    await promise;
    await Bun.sleep(350); // React throttles reveals
    c.flush();
    expect(surface.children.map((n) => [n.type, n.textContent, n.style.display])).toEqual([['text', 'done', undefined]]);
    c.unmount();
  });

  test('StrictMode runs effects twice and leaves one tree', () => {
    const log: string[] = [];
    const App = () => {
      const [n, setN] = useState(0);
      useEffect(() => {
        log.push('in');
        setN((v) => v + 1);
        return () => void log.push('out');
      }, []);
      return <Text>{`${n}`}</Text>;
    };
    const c = mount(<StrictMode><App /></StrictMode>);
    expect(log).toEqual(['in', 'out', 'in']);
    expect(c.root.children.map((n) => n.textContent)).toEqual(['2']);
    c.unmount();
  });

  test('reports uncaught errors and unknown elements', () => {
    const errors: unknown[] = [];
    const Bad = () => { throw new Error('boom'); };
    const c = mount(<Bad />, { onError: (e: unknown) => errors.push(e) });
    c.render(<div />);
    expect(errors.map(String)).toEqual(['Error: boom', expect.stringContaining('cannot render <div>')]);
    c.unmount();
  });
});

describe('layout and painting', () => {
  const paint = (element: React.ReactNode, w = 200, h = 100) => {
    const c = mount(element);
    const surface = c.root.children[0]!;
    computeSurfaceLayout(surface, w, h);
    const ctx = recordingContext();
    paintSurface(ctx, surface);
    c.unmount();
    return ctx.calls;
  };
  const only = (calls: any[], ...ops: string[]) => calls.filter(([op]) => ops.includes(op));

  test('paints boxes where the layout put them', () => {
    const calls = paint(
      <Surface width={200} height={100} className="p-2 flex-row gap-2">
        <View className="w-4 h-4 bg-white rounded-lg" />
        <View className="flex-1 bg-black" />
      </Surface>,
    );
    expect(only(calls, 'fillRect').map(([, rect, radii]) => [rect, radii])).toEqual([
      [{ x: 8, y: 8, width: 16, height: 16 }, [8, 8, 8, 8]],
      [{ x: 32, y: 8, width: 160, height: 84 }, [0, 0, 0, 0]],
    ]);
  });

  test('orders shadow, fill, gradient, border, children; respects z-index', () => {
    const calls = paint(
      <Surface width={200} height={100}>
        <View className="h-10 bg-white bg-gradient-to-r from-red-500 to-blue-500 border border-black shadow-lg">
          <Text style={{ zIndex: 2 }}>top</Text>
          <Text>under</Text>
        </View>
      </Surface>,
    );
    expect(only(calls, 'drawShadow', 'fillRect', 'fillGradient', 'strokeRect', 'drawText').map((c) => (c[0] === 'drawText' ? c[1] : c[0])))
      .toEqual(['drawShadow', 'fillRect', 'fillGradient', 'strokeRect', 'under', 'top']);
  });

  test('groups opacity, clips overflow and transforms around the center', () => {
    const calls = paint(
      <Surface width={200} height={100}>
        <View className="w-10 h-10 opacity-50 overflow-hidden" style={{ transform: { translateX: 5, scale: 2, rotateDeg: 90 } }}>
          <View className="w-20 h-20 bg-white" />
        </View>
        <View className="opacity-0 bg-white h-2" />
        <View className="hidden bg-white h-2" />
      </Surface>,
    );
    expect(calls.map(([op]) => op)).toEqual([
      'save', 'save', 'translate', 'rotate', 'scale', 'translate', 'pushOpacity', 'save', 'clipRect',
      'save', 'fillRect', 'restore', 'restore', 'popOpacity', 'restore', 'restore',
    ]);
    expect(only(calls, 'translate').map((c) => c.slice(1))).toEqual([[25, 20], [-20, -20]]);
    expect(only(calls, 'rotate')[0]![1]).toBeCloseTo(Math.PI / 2);
  });

  test('inherits text styles and passes ellipsis and alignment on', () => {
    const calls = paint(
      <Surface width={200} height={100} className="text-red-500 font-bold">
        <Text className="truncate text-center w-[100px]">hello</Text>
      </Surface>,
    );
    const [, text, x, , , font, color, options] = only(calls, 'drawText')[0]!;
    expect([text, x, font.weight, options]).toEqual(['hello', 0, 700, { maxWidth: 100, maxLines: 1, ellipsize: true, align: 'center' }]);
    expect(color.r).toBeGreaterThan(0.8);
  });
});
