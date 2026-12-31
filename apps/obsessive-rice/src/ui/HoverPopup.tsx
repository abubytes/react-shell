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

export const BarContext = createContext<{ output: string; width: number; height?: number }>({ output: '', width: 1920 });
/**
 * preferredSide "left" with an anchorItem (TaskList.qml): the popup's right edge
 * meets the anchor's left edge, centred on it vertically and slid to fit (SlideY).
 * The info strip's left edge is the main screen's right edge, so a layer surface
 * on `output`, anchored right, stands in for the xdg_popup crossing onto it.
 * `centerY` is in screen pixels; `topInset` is that output's top bar zone.
 */
export const SideAnchor = createContext<{ output: string; centerY: number; topInset: number; screenH: number }>({ output: '', centerY: 0, topInset: 0, screenH: 1440 });

// QML HoverPopup: the 1px border lies inside the padding (content at hPad/vPad from the outer edge).
export function Hover({ widthHint = 0, popup, children, hPad = 14, vPad = 12, side = 'bottom', openMs = 80, closeMs = 200, disabled = false }: { widthHint?: number; popup: () => ReactNode; children: ReactNode; hPad?: number; vPad?: number; side?: 'bottom' | 'left' | 'leftInScreen'; openMs?: number; closeMs?: number; disabled?: boolean }) {
  const { output, width: screenW } = useContext(BarContext);
  const sideAnchor = useContext(SideAnchor);
  const [popH, setPopH] = useState(0);
  const [rect, setRect] = useState<LayoutRect | null>(null);
  const [src, setSrc] = useState(false);
  const [pop, setPop] = useState(false);
  const [open, setOpen] = useState(false);
  const [measured, setMeasured] = useState(widthHint > 0 ? widthHint + hPad * 2 : 0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const want = !disabled && (src || pop);
    if (timer.current) clearTimeout(timer.current);
    if (want !== open) timer.current = setTimeout(() => setOpen(want), want ? openMs : closeMs);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [src, pop, open, disabled]);
  const w = widthHint > 0 ? widthHint + hPad * 2 : measured;
  // Hyprland slides an xdg_popup that would cross the output's right edge back to 4px short of it.
  const left = rect ? Math.max(0, Math.min(screenW - w - 4, Math.round(rect.x + rect.width / 2 - w / 2))) : 0;
  return (
    <View onLayout={setRect} onHoverChange={setSrc} style={{ flexDirection: 'row' }}>
      {children}
      {/* side "left": Qt anchors the popup's right edge to the item's left, which is rect.x into
          the next screen, so it reaches past this output's edge by that much. */}
      {open && rect && side === 'left' ? (
        <Surface namespace="obsessive-rice-popup" output={sideAnchor.output} layer="overlay" anchor={['top', 'right']} margin={{ top: Math.max(0, Math.min(sideAnchor.screenH - sideAnchor.topInset - popH, Math.round(sideAnchor.centerY - popH / 2 - sideAnchor.topInset))), right: -Math.round(rect.x) }} exclusiveZone={0}>
          <View
            onHoverChange={setPop}
            style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: hPad - 1, paddingVertical: vPad - 1, height: popH || undefined }}
          >
            {/* The window (and so the box) is the content's height truncated, as Quickshell's. */}
            <View
              onLayout={(r) => { const h = Math.trunc((r.exactHeight ?? r.height) + vPad * 2); if (h !== popH) setPopH(h); }}
              style={widthHint > 0 ? { width: widthHint } : undefined}
            >{popup()}</View>
          </View>
        </Surface>
      ) : null}
      {/* HoverPopup preferredSide "left" for an item whose left is the same screen (the strip):
          right edge at the item's left, centred on it vertically. Needs BarContext (output, width).
          exclusiveZone -1: the InfoBar's own zone must not push it down; the item's rect is
          measured from the output top too, because the InfoBar is anchored there. */}
      {open && rect && side === 'leftInScreen' ? (
        <Surface namespace="obsessive-rice-popup" output={output} layer="overlay" anchor={['top', 'right']} margin={{ top: Math.max(0, Math.round(rect.y + rect.height / 2 - popH / 2)), right: Math.round(screenW - rect.x) }} exclusiveZone={-1}>
          <View
            onHoverChange={setPop}
            style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: hPad - 1, paddingVertical: vPad - 1, height: popH || undefined }}
          >
            {/* The window (and so the box) is the content's height truncated, as Quickshell's. */}
            <View
              onLayout={(r) => { const h = Math.trunc((r.exactHeight ?? r.height) + vPad * 2); if (h !== popH) setPopH(h); }}
              style={widthHint > 0 ? { width: widthHint } : undefined}
            >{popup()}</View>
          </View>
        </Surface>
      ) : null}
      {open && rect && side === 'bottom' ? (
        <Surface namespace="obsessive-rice-popup" output={output} layer="overlay" anchor={['top', 'left']} margin={{ left }} exclusiveZone={0}>
          <View
            onHoverChange={setPop}
            onLayout={(r) => { if (widthHint <= 0 && Math.round(r.width) !== measured) setMeasured(Math.round(r.width)); }}
            style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: hPad - 1, paddingVertical: vPad - 1 }}
          >
            <View style={widthHint > 0 ? { width: widthHint } : undefined}>{popup()}</View>
          </View>
        </Surface>
      ) : null}
    </View>
  );
}
