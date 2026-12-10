import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useState } from 'react';
import { Icon, iconNames, Input, renderOffscreen, renderToPng, Surface, Text, View, type OffscreenRender } from './index.ts';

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
