// A ListView of fixed-height rows (QML ListView + FastWheel + the 2px scrollbar).
// ScrollView has no programmatic scroll, and TaskList needs one (the slot index
// jumps to its slot), so this keeps its own offset and clips the rows itself.
import { useEffect, useState, type ReactNode } from 'react';
import { View } from '@react-shell/core';
import { C } from '../theme.ts';

const NOTCH = 150; // Appearance.scroll.notchPx: one wheel notch, in pixels

export interface ListBoxProps {
  width: number;
  height: number;
  /** Height of every row, in order. */
  heights: number[];
  /** Row i, already sized by the caller. */
  render: (i: number) => ReactNode;
  /** Changing this resets the scroll to the top (QML: a new model on a tab switch). */
  scopeKey?: string;
  /** Set to { index, n } to put row `index` at the top; `n` makes repeats count. */
  jump?: { index: number; n: number } | null;
}

export function ListBox({ width, height, heights, render, scopeKey = '', jump }: ListBoxProps) {
  const [y, setY] = useState(0);
  const total = heights.reduce((a, b) => a + b, 0);
  const maxY = Math.max(0, total - height);
  const clamp = (v: number) => Math.max(0, Math.min(maxY, v));
  useEffect(() => setY(0), [scopeKey]);
  useEffect(() => {
    if (!jump) return;
    let acc = 0;
    for (let i = 0; i < jump.index && i < heights.length; i++) acc += heights[i]!;
    setY(clamp(acc));
  }, [jump?.n]);
  const top = clamp(y);
  // Only rows that touch the viewport are built: a ListView's delegates are lazy too.
  const items: ReactNode[] = [];
  let acc = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i]!;
    if (acc + h > top && acc < top + height) {
      items.push(
        <View key={i} style={{ position: 'absolute', left: 0, top: acc - top, width, height: h }}>
          {render(i)}
        </View>,
      );
    }
    acc += h;
  }
  const bar = total > height;
  const barH = Math.max(18, (height / total) * height);
  const barY = Math.min(height - barH, Math.max(0, (top / total) * height));
  return (
    <View
      style={{ width, height, overflow: 'hidden' }}
      onScroll={(e) => {
        const d = e.deltaY;
        // a wheel sends whole notches (15 per click); a touchpad sends small steps
        const step = Math.abs(d) >= 10 && Math.abs(d) % 15 === 0 ? (d / 15) * Math.min(NOTCH, height * 0.8) : d;
        setY((v) => clamp(clamp(v) + step));
      }}
    >
      {items}
      {bar ? <View style={{ position: 'absolute', left: width - 2, top: barY, width: 2, height: barH, borderRadius: 1, backgroundColor: C.subtext, opacity: 0.55 }} /> : null}
    </View>
  );
}
