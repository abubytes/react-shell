// modules/fingerBite/FingerBiteOverlay.qml: on every screen but the info strip,
// a click-through wave wash (left half red = slip, right half green = held,
// brighter on the half under the pointer) and the centred 480×360 card with the
// 1–4 + none rows, the think-lock countdown and the hints.
// QML draws the waves with waves.frag on the GPU. react-shell has no shaders, so
// the same formula is evaluated on a grid 1/12 of the screen and drawn
// (it is all soft gradients) into a buffer that small, which Hyprland stretches
// (Surface renderScale); it runs only while the card is on screen, on the
// QML's own 50 ms wave clock.
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Surface, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { finger, fingerDriver, HABITS, choose } from '../rice/fingerbite.ts';
import { popups } from '../rice/popups.ts';
import { pngDataUrl } from '../ui/png.ts';

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const RED = hex(C.red);
const GREEN = hex(C.green);
const GRID = 12;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const g = (y: number, c: number, k: number) => Math.exp(-(((y - c) * k) ** 2));

/** waves.frag, pixel for pixel on a w×h grid; straight-alpha RGBA. */
function waveField(w: number, h: number, time: number, hoverL: number, hoverR: number, buf: Uint8Array) {
  for (let j = 0; j < h; j++) {
    const y = (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / w;
      const side = smoothstep(0.46, 0.54, x);
      const hv = hoverL + (hoverR - hoverL) * side;
      const wash = 0.1 + 0.14 * hv;
      let waves = 0.55 * g(y, 0.18 + 0.05 * Math.sin(x * 7.2 + time * 0.55), 22);
      waves += 0.5 * g(y, 0.34 + 0.06 * Math.sin(x * 5.4 - time * 0.32 + 1.1), 20);
      waves += 0.48 * g(y, 0.5 + 0.07 * Math.sin(x * 6.1 + time * 0.41 + 2.4), 18);
      waves += 0.5 * g(y, 0.66 + 0.05 * Math.sin(x * 8.0 - time * 0.48 + 0.6), 21);
      waves += 0.52 * g(y, 0.82 + 0.045 * Math.sin(x * 4.8 + time * 0.28 + 3.0), 23);
      waves += 0.16 * (0.5 + 0.5 * Math.sin(x * Math.PI + time * 0.22 + y * 5.0));
      const a = Math.max(0, Math.min(0.52, wash + waves * (0.22 + 0.2 * hv)));
      const o = (j * w + i) * 4;
      buf[o] = Math.round((RED[0] + (GREEN[0] - RED[0]) * side) * 255);
      buf[o + 1] = Math.round((RED[1] + (GREEN[1] - RED[1]) * side) * 255);
      buf[o + 2] = Math.round((RED[2] + (GREEN[2] - RED[2]) * side) * 255);
      buf[o + 3] = Math.round(a * 255);
    }
  }
}

function Waves({ output, x, y, width, height }: { output: string; x: number; y: number; width: number; height: number }) {
  const f = useStore(finger, (s) => s);
  const lx = f.cursorX - x;
  const ly = f.cursorY - y;
  const here = lx >= 0 && ly >= 0 && lx < width && ly < height;
  const wantL = here && lx < width / 2 ? 1 : 0;
  const wantR = here && lx >= width / 2 ? 1 : 0;
  // Behavior on hoverL/hoverR { NumberAnimation { duration: 120 } }, stepped on the wave clock
  const hov = useRef({ l: 0, r: 0 });
  const step = 0.05 / 0.12;
  hov.current.l += Math.max(-step, Math.min(step, wantL - hov.current.l));
  hov.current.r += Math.max(-step, Math.min(step, wantR - hov.current.r));
  const w = Math.max(8, Math.round(width / GRID));
  const h = Math.max(8, Math.round(height / GRID));
  const buf = useRef(new Uint8Array(0));
  if (buf.current.length !== w * h * 4) buf.current = new Uint8Array(w * h * 4);
  waveField(w, h, f.waveTime, hov.current.l, hov.current.r, buf.current);
  const src = pngDataUrl(w, h, buf.current);
  // drawn at 1/GRID and stretched by the compositor: the shader's output is all soft gradients
  return (
    <Surface namespace="fingerbite-backdrop" output={output} layer="top" anchor={['top', 'bottom', 'left', 'right']} exclusiveZone={0} renderScale={1 / GRID}>
      <View pointerEvents="none" style={{ flex: 1 }}>
        <Image src={src} fit="fill" style={{ width: '100%', height: '100%' }} />
      </View>
    </Surface>
  );
}

function Choice({ id, label, accent }: { id: string; label: string; accent: string }) {
  const f = { can: useStore(finger, (s) => s.canAnswer), on: useStore(finger, (s) => !!s.selected[id]) };
  const [hover, setHover] = useState(false);
  const lit = f.on || (hover && f.can);
  return (
    <Pressable
      onPress={() => choose(id)}
      onHoverChange={setHover}
      style={{ height: 28, borderWidth: 1, borderColor: lit ? accent : C.border, backgroundColor: lit ? C.overlay : 'transparent', opacity: f.can ? 1 : 0.4, justifyContent: 'center', paddingLeft: 10 }}
    >
      <Text style={{ color: lit ? accent : C.text, fontFamily: F.mono, fontSize: F.base }}>{label}</Text>
    </Pressable>
  );
}

function Card({ output }: { output: string }) {
  const f = { msg: useStore(finger, (s) => s.message), lock: useStore(finger, (s) => s.lockRemaining), can: useStore(finger, (s) => s.canAnswer) };
  const inner = 480 - 64;
  return (
    <Surface namespace="fingerbite" output={output} layer="overlay" width={480} height={360}>
      {/* mask: Region { item: choiceCol }: only the rows take clicks, the rest of the card passes them on */}
      <View pointerEvents="box-none" style={{ width: 480, height: 360, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
        <View pointerEvents="box-none" style={{ width: inner, gap: 14 }}>
          <Text style={{ width: inner, color: C.text, fontFamily: F.mono, fontSize: F.title, fontWeight: 'bold', textAlign: 'center' }}>{f.msg}</Text>
          <View style={{ width: inner, gap: 4 }}>
            {HABITS.map((hb, i) => <Choice key={hb.id} id={hb.id} label={`${i + 1}  ${hb.label}`} accent={C.red} />)}
            <Choice id="none" label="none" accent={C.green} />
          </View>
          <View pointerEvents="none" style={{ width: inner, height: 18, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.subtext, fontFamily: F.mono, fontSize: F.base }}>{f.lock > 0 ? 'be honest — think first' : '1–4 toggle · left commit · none / right held'}</Text>
          </View>
          <View pointerEvents="none" style={{ width: inner, height: 32, alignItems: 'center', justifyContent: 'center' }}>
            {f.lock > 0
              ? <Text style={{ color: C.orange, fontFamily: F.mono, fontSize: 28, fontWeight: 'bold' }}>{String(f.lock)}</Text>
              : <Text style={{ color: f.can ? C.green : C.muted, fontFamily: F.mono, fontSize: F.large, fontWeight: 'bold' }}>{f.can ? 'ready' : '…'}</Text>}
          </View>
        </View>
      </View>
    </Surface>
  );
}

/** One per non-info screen, shown while the check-in has its turn in Popups. */
export function FingerBite({ screens }: { screens: { name: string; x: number; y: number; width: number; height: number }[] }) {
  useStore(fingerDriver, () => 0);
  const active = useStore(finger, (s) => s.active);
  const current = useStore(popups, (s) => s.current);
  if (!active || current !== 'fingerbite') return null;
  return (
    <>
      {screens.map((s) => (
        <Waves key={`w-${s.name}`} output={s.name} x={s.x} y={s.y} width={s.width} height={s.height} />
      ))}
      {screens.map((s) => <Card key={`c-${s.name}`} output={s.name} />)}
    </>
  );
}
