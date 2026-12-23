// HoverPopup.qml: hover a bar cell -> after 80 ms a popup opens under it, centred on
// the cell and slid inside the screen; it stays while the cell or the popup is
// hovered and closes 200 ms after both are left. Surface colour, 1px border,
// 14/12 padding, content width = widthHint (or the content's own width).
// react-shell has no xdg_popup, so the popup is a layer surface: anchored top-left
// with exclusiveZone 0, the compositor puts it right under the bars' exclusive
// zones, and the cell's onLayout rect gives the horizontal position.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Surface, View, type LayoutRect } from '@react-shell/core';
import { C } from '../theme.ts';

export const BarContext = createContext<{ output: string; width: number }>({ output: '', width: 1920 });

export function Hover({ widthHint = 0, popup, children, hPad = 14, vPad = 12 }: { widthHint?: number; popup: () => ReactNode; children: ReactNode; hPad?: number; vPad?: number }) {
  const { output, width: screenW } = useContext(BarContext);
  const [rect, setRect] = useState<LayoutRect | null>(null);
  const [src, setSrc] = useState(false);
  const [pop, setPop] = useState(false);
  const [open, setOpen] = useState(false);
  const [measured, setMeasured] = useState(widthHint > 0 ? widthHint + hPad * 2 : 0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const want = src || pop;
    if (timer.current) clearTimeout(timer.current);
    if (want !== open) timer.current = setTimeout(() => setOpen(want), want ? 80 : 200);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [src, pop, open]);
  const w = widthHint > 0 ? widthHint + hPad * 2 : measured;
  const left = rect ? Math.max(0, Math.min(screenW - w, Math.round(rect.x + rect.width / 2 - w / 2))) : 0;
  return (
    <View onLayout={setRect} onHoverChange={setSrc} style={{ flexDirection: 'row' }}>
      {children}
      {open && rect ? (
        <Surface namespace="obsessive-rice-popup" output={output} layer="overlay" anchor={['top', 'left']} margin={{ left }} exclusiveZone={0}>
          <View
            onHoverChange={setPop}
            onLayout={(r) => { if (widthHint <= 0 && Math.round(r.width) !== measured) setMeasured(Math.round(r.width)); }}
            style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: hPad, paddingVertical: vPad }}
          >
            <View style={widthHint > 0 ? { width: widthHint } : undefined}>{popup()}</View>
          </View>
        </Surface>
      ) : null}
    </View>
  );
}
