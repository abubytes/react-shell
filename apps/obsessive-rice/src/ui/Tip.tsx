// common/widgets/Tip.qml: a Qt Quick Controls ToolTip in the window's overlay, 4px under
// its parent, centred, kept 4px inside the window, after 350 ms of hover. Mono 11, base
// background, 1px border, radius 4, padding 4/8, wraps past 300px.
// react-shell has no in-window overlay above a clipped parent, so the tip is a layer
// surface over the same output (exclusiveZone -1, measured from the output's top-left,
// which is where the InfoBar's own surface starts), clamped to the window `bounds`.
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Surface, View, type LayoutRect } from '@react-shell/core';
import { BarContext } from './HoverPopup.tsx';
import { C, F } from '../theme.ts';
import { T } from './common.tsx';

export function Tip({ text, children, bounds, delay = 350 }: { text: string; children: ReactNode; bounds?: { width: number; height: number }; delay?: number }) {
  const { output, width: screenW, height: winH } = useContext(BarContext);
  const [rect, setRect] = useState<LayoutRect | null>(null);
  const [hov, setHov] = useState(false);
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (hov && text) timer.current = setTimeout(() => setOpen(true), delay);
    else setOpen(false);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [hov, text]);
  const W = bounds?.width ?? screenW;
  const H = bounds?.height ?? winH ?? 100000;
  const x = rect ? Math.max(4, Math.min(W - size.w - 4, Math.round(rect.x + (rect.width - size.w) / 2))) : 0;
  // Qt Popup (allowVerticalFlip): if it doesn't fit under the parent it mirrors above it.
  const below = rect ? Math.round(rect.y + rect.height + 4) : 0;
  const above = rect ? Math.round(rect.y - 4 - size.h) : 0;
  const y = below + size.h <= H - 4 || above < 4 ? Math.max(4, Math.min(H - size.h - 4, below)) : above;
  return (
    <View onLayout={setRect} onHoverChange={setHov} style={{ flexDirection: 'row' }}>
      {children}
      {open && rect ? (
        <Surface namespace="obsessive-rice-tip" output={output} layer="overlay" anchor={['top', 'left']} margin={{ left: x, top: y }} exclusiveZone={-1}>
          <View
            pointerEvents="none"
            onLayout={(r) => { const w = Math.round(r.width), h = Math.round(r.height); if (w !== size.w || h !== size.h) setSize({ w, h }); }}
            style={{ backgroundColor: C.base, borderWidth: 1, borderColor: C.border, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 316 }}
          >
            <T color={C.text} family={F.mono} size={11}>{text}</T>
          </View>
        </Surface>
      ) : null}
    </View>
  );
}
