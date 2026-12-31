// modules/snip/SnipOverlay.qml: one per screen. On open, the screen is copied while the
// overlay is still unmapped (one compositor copy, wlr-screencopy), then shown frozen under
// a dim; dragging leaves the rectangle clear with four slabs around it and a 1px accent
// frame. Releasing a rectangle of at least 8x8 crops the freeze (snip-encode.sh); Esc, a
// click or a tiny rectangle closes.
import { useEffect, useRef, useState } from 'react';
import { Image, Surface, View, captureOutput, type ScreenCapture } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C } from '../theme.ts';
import { Snip, snip } from '../rice/snip.ts';

const DIM = 'rgba(13,13,18,0.45)'; // Qt.rgba(0.05, 0.05, 0.07, 0.45)

export function SnipOverlay({ output, width, height }: { output: string; width: number; height: number }) {
  const active = useStore(snip, (s) => s.active);
  const [freeze, setFreeze] = useState<ScreenCapture | null>(null);
  const [sel, setSel] = useState<{ sx: number; sy: number; cx: number; cy: number; dragging: boolean } | null>(null);
  const drag = useRef<typeof sel>(null);

  useEffect(() => {
    if (!active) return;
    // Copied before this screen's overlay exists, so it is not in the frame.
    const cap = captureOutput(output);
    if (!cap) {
      console.warn('[snip] screen copy failed on', output);
      return;
    }
    setFreeze(cap);
    return () => {
      setFreeze(null);
      setSel(null);
      drag.current = null;
      cap.release();
    };
  }, [active, output]);

  if (!active || !freeze) return null;

  const update = (next: typeof sel) => { drag.current = next; setSel(next); };
  const s = sel;
  const selX = s ? Math.min(s.sx, s.cx) : 0, selY = s ? Math.min(s.sy, s.cy) : 0;
  const selW = s ? Math.abs(s.cx - s.sx) : 0, selH = s ? Math.abs(s.cy - s.sy) : 0;
  const hasSel = !!s && s.dragging && selW >= 2 && selH >= 2;

  const commit = (x: number, y: number, w: number, h: number) => {
    const sx = freeze.width / width, sy = freeze.height / height;
    const path = '/tmp/qs-snip-' + Date.now() + '.png';
    if (!freeze.savePng(path)) {
      console.warn('[snip] saving the freeze failed');
      Snip.close();
      return;
    }
    Snip.encode(path, Math.round(w * sx), Math.round(h * sy), Math.round(x * sx), Math.round(y * sy));
    Snip.close();
  };

  return (
    <Surface
      output={output}
      namespace="quickshell:screenshot"
      layer="overlay"
      anchor={{ top: true, bottom: true, left: true, right: true }}
      exclusiveZone={-1}
      keyboardInteractivity="exclusive"
      onKeyDown={(e) => { if (e.key === 'Escape') Snip.close(); }}
    >
      <View
        style={{ flex: 1, backgroundColor: 'black', cursor: 'crosshair' } as any}
        onPointerDown={(e) => { if (e.button === 0) update({ sx: e.x, sy: e.y, cx: e.x, cy: e.y, dragging: true }); }}
        onPointerMove={(e) => { const d = drag.current; if (d?.dragging) update({ ...d, cx: e.x, cy: e.y }); }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (e.button !== 0 || !d?.dragging) return;
          update({ ...d, dragging: false });
          const x = Math.min(d.sx, d.cx), y = Math.min(d.sy, d.cy), w = Math.abs(d.cx - d.sx), h = Math.abs(d.cy - d.sy);
          if (w < 8 || h < 8) Snip.close();
          else commit(x, y, w, h);
        }}
      >
        <Image src={freeze.src} width={width} height={height} fit="fill" style={{ position: 'absolute', left: 0, top: 0 }} />
        {!hasSel ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height, backgroundColor: DIM }} /> : (
          <>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height: selY, backgroundColor: DIM }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: selY + selH, width, height: Math.max(0, height - selY - selH), backgroundColor: DIM }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: selY, width: selX, height: selH, backgroundColor: DIM }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: selX + selW, top: selY, width: Math.max(0, width - selX - selW), height: selH, backgroundColor: DIM }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: selX, top: selY, width: selW, height: selH, borderWidth: 1, borderColor: C.accent }} />
          </>
        )}
      </View>
    </Surface>
  );
}
