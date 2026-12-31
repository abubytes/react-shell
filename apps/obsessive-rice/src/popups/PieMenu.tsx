// modules/pieMenu/PieMenu.qml + PieOverlay.qml + layout.js (run as-is).
// user intent (2026-12-10) -> a Kando-like pie / marking menu that opens in milliseconds on
// the left+right mouse chord, items in config/pie-menu.json. Strategy, as in QML: one
// overlay surface per screen stays mapped all the time and draws nothing, so its input
// region is empty (react-shell derives the region from what is drawn); opening only sets
// state, the full-screen catcher and ring appear, keyboard goes exclusive. Hyprland lua
// (hypr/custom/pie_chord.lua) writes the cursor to $XDG_RUNTIME_DIR/pie-menu-cursor; the
// port's `pie toggle` IPC reads it (QML: the quickshell:pieMenu global shortcut).
// Item actions (command, uri, hypr, keys) go through act(), so a dry run only logs them.
import { useEffect } from 'react';
import { Surface, Text, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, withAlpha } from '../theme.ts';
import { repoPath, shellPath } from '../rice/env.ts';
import { act, jsonFile, runCmd } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { hypr } from '../rice/hypr.ts';
import { ipcHandler } from '../rice/ipc.ts';

const Layout = loadQmlJs<any>(join(shellPath, 'modules/pieMenu/layout.js'));
const cfg = jsonFile(join(repoPath, 'config/pie-menu.json'), { settings: {} as any, root: { label: 'Menu', children: [] } as any });

interface Frame { node: any; cx: number; cy: number; back: number }
interface PieState { opened: boolean; screen: string; cx: number; cy: number; node: any; stack: Frame[]; hovered: number; pointerAngle: number; itemStates: Record<number, string>; openStamp: number }
const pie = createStore<PieState>({ opened: false, screen: '', cx: 0, cy: 0, node: null, stack: [], hovered: -1, pointerAngle: -1, itemStates: {}, openStamp: 0 });
let lastLatencyMs = -1;
const patch = (p: Partial<PieState>) => pie.set({ ...pie.get(), ...p });

const settings = () => cfg.get().data.settings || {};
const R = () => settings().radius || 110;
const DEAD = () => settings().deadZone || 38;
const FLICK = () => settings().flickDistance || 150;
const rootNode = () => cfg.get().data.root || { label: 'Menu', children: [] };
const kids = (s = pie.get()): any[] => (s.node && s.node.children) || [];
function ringOf(s = pie.get()) {
  const parentAngle = s.stack.length ? s.stack[s.stack.length - 1]!.back : null;
  return Layout.angles(kids(s).map((c) => (typeof c.angle === 'number' ? c.angle : null)), parentAngle) as { items: number[]; back: number | null };
}
// An item pinned onto the way back owns that direction; Back stays on Backspace / right-click.
const backShadowed = (r: { items: number[]; back: number | null }) => r.back !== null && r.items.some((a) => Layout.dist(a, r.back) < 10);

function shown(i: number, s = pie.get()) {
  const c = kids(s)[i];
  if (!c) return null;
  const key = s.itemStates[i];
  if (key === undefined) return c;
  const st = c.states ? c.states[key] : null;
  if (st) return { ...c, ...st };
  if (c.stateLabel && key) return { ...c, label: c.stateLabel.replace('{}', key) };
  return c;
}
// Items with "stateCommand": one async sh per ring shown; the ring opens at once with the
// static label and updates when the answer lands.
async function probeStates() {
  patch({ itemStates: {} });
  const cs = kids();
  let script = '';
  for (let i = 0; i < cs.length; i++) if (cs[i].stateCommand) script += `printf '%s\\t%s\\n' ${i} "$(${cs[i].stateCommand} 2>/dev/null)"; `;
  if (!script) return;
  const node = pie.get().node;
  const out = await runCmd(['sh', '-c', script]).catch(() => '');
  if (pie.get().node !== node) return;
  const m: Record<number, string> = {};
  for (const line of out.split('\n')) {
    const t = line.indexOf('\t');
    if (t >= 0) m[Number(line.slice(0, t))] = line.slice(t + 1).trim();
  }
  patch({ itemStates: m });
}

const screenAt = (gx: number, gy: number) => {
  const ms = hypr.get().monitors;
  return ms.find((s) => gx >= s.x && gx < s.x + s.width && gy >= s.y && gy < s.y + s.height) ?? ms[0];
};
const screenObj = () => hypr.get().monitors.find((m) => m.name === pie.get().screen);
function clampCentre(s: { width: number; height: number }, x: number, y: number): [number, number] {
  const m = R() + 44;
  return [Math.max(m, Math.min(s.width - m, x)), Math.max(m, Math.min(s.height - m, y))];
}

export function openAt(gx: number, gy: number, stamp = Date.now()) {
  const s = screenAt(gx, gy);
  if (!s) return;
  const [cx, cy] = clampCentre(s, gx - s.x, gy - s.y);
  pie.set({ opened: true, screen: s.name, cx, cy, node: rootNode(), stack: [], hovered: -1, pointerAngle: -1, itemStates: {}, openStamp: stamp });
  void probeStates();
}
export const close = () => patch({ opened: false, hovered: -1, stack: [] });

function nearest(a: number) {
  const r = ringOf();
  let best = -1;
  let bd = 1e9;
  for (let i = 0; i < r.items.length; i++) {
    const d = Layout.dist(a, r.items[i]);
    if (d < bd) { bd = d; best = i; }
  }
  if (r.back !== null && !backShadowed(r) && Layout.dist(a, r.back) < bd) best = -2;
  return best;
}

function pointer(px: number, py: number) {
  const s = pie.get();
  if (!s.opened) return;
  const dx = px - s.cx;
  const dy = py - s.cy;
  const d = Math.hypot(dx, dy);
  if (d < DEAD()) { if (s.hovered !== -1 || s.pointerAngle !== -1) patch({ hovered: -1, pointerAngle: -1 }); return; }
  const a = Layout.norm((Math.atan2(dx, -dy) * 180) / Math.PI);
  const hovered = nearest(a);
  patch({ pointerAngle: a, hovered });
  // user intent (2026-12-10) -> only the root ring selects by gesture; in a submenu
  // hovering just highlights and a click or Enter picks.
  if (s.stack.length === 0 && d > FLICK() && hovered !== -1) take(hovered, px, py);
}

function take(i: number, px: number | null, py: number | null) {
  if (i === -2) { back(); return; }
  const s = pie.get();
  const item = kids(s)[i];
  if (!item) return;
  if (item.children && item.children.length) {
    const a = ringOf(s).items[i]!;
    let nx = px;
    let ny = py;
    if (nx === null || ny === null) {
      nx = s.cx + R() * Math.sin((a * Math.PI) / 180);
      ny = s.cy - R() * Math.cos((a * Math.PI) / 180);
    }
    const so = screenObj();
    const [cx, cy] = so ? clampCentre(so, nx, ny) : [nx, ny];
    patch({ stack: [...s.stack, { node: s.node, cx: s.cx, cy: s.cy, back: Layout.norm(a + 180) }], node: item, cx, cy, hovered: -1, pointerAngle: -1 });
    void probeStates();
    return;
  }
  close();
  run(item);
}

function back() {
  const s = pie.get();
  if (!s.stack.length) { close(); return; }
  const top = s.stack[s.stack.length - 1]!;
  patch({ stack: s.stack.slice(0, -1), node: top.node, cx: top.cx, cy: top.cy, hovered: -1, pointerAngle: -1 });
  void probeStates();
}

function keyPick(letter: string) {
  const l = letter.toLowerCase();
  const cs = kids();
  for (let i = 0; i < cs.length; i++) {
    const k = String(cs[i].key || (cs[i].label || '').charAt(0)).toLowerCase();
    if (k === l) { take(i, null, null); return; }
  }
}
const arrow = (angle: number) => patch({ pointerAngle: angle, hovered: nearest(angle) });

// Keys and dispatches act on the focused window: give focus back (the overlay just dropped
// keyboard focus) before sending, as the QML's 40 ms timer does.
function run(item: any) {
  let argv: string[] | null = null;
  if (item.command) argv = ['sh', '-c', item.command];
  else if (item.uri) argv = ['xdg-open', item.uri];
  else if (item.hypr) argv = ['hyprctl', 'dispatch', item.hypr];
  else if (item.keys) {
    const parts = String(item.keys).split('+');
    const key = parts.pop()!;
    argv = ['wtype'];
    for (const m of parts) argv.push('-M', m);
    argv.push('-k', key);
    for (const m of parts.slice().reverse()) argv.push('-m', m);
  }
  if (argv) { const a = argv; setTimeout(() => act(`pie ${item.label || ''}`, a), 40); }
}

function openFromCursorFile() {
  const t = Date.now();
  try {
    const p = readFileSync(join(process.env.XDG_RUNTIME_DIR || '/tmp', 'pie-menu-cursor'), 'utf8').trim().split(/\s+/).map(Number);
    if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) openAt(p[0]!, p[1]!, t);
  } catch {}
}

ipcHandler('pie', {
  toggle: () => { pie.get().opened ? close() : openFromCursorFile(); return ''; },
  openAt: (x, y) => { openAt(Number(x), Number(y)); return ''; },
  close: () => { close(); return ''; },
  hover: (x, y) => { pointer(Number(x), Number(y)); return ''; },
  latency: () => String(lastLatencyMs),
  state: () => { const s = pie.get(); return JSON.stringify({ opened: s.opened, screen: s.screen, node: (s.node || rootNode()).label || '', depth: s.stack.length, hovered: s.hovered, cx: s.cx, cy: s.cy }); },
});

const SYM = 'Material Symbols Rounded';
const DARK = 'rgba(18,18,28,0.92)'; // Qt.rgba(0.07, 0.07, 0.11, 0.92)
const Circle = ({ x, y, d, bg, border, bw = 1, children }: any) => (
  <View style={{ position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: bg, borderWidth: border ? bw : 0, borderColor: border, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
);

export function PieOverlay({ output }: { output: string }) {
  const s = useStore(pie, (v) => v);
  useStore(cfg, (v) => v.data);
  const here = s.opened && s.screen === output;
  // Latency probe: open -> this commit (QML measures to the first frame swap).
  useEffect(() => { if (here && s.openStamp) { lastLatencyMs = Date.now() - s.openStamp; s.openStamp = 0; } }, [here, s.openStamp]);
  return (
    <Surface output={output} namespace="pie-menu" layer="overlay" anchor={{ top: true, bottom: true, left: true, right: true }} exclusiveZone={-1} keyboardInteractivity={here ? 'exclusive' : 'none'}
      onKeyDown={(e: any) => {
        if (!here) return;
        const k = String(e.key);
        if (k === 'Escape') close();
        else if (k === 'Backspace') back();
        else if (k === 'ArrowUp') arrow(0);
        else if (k === 'ArrowRight') arrow(90);
        else if (k === 'ArrowDown') arrow(180);
        else if (k === 'ArrowLeft') arrow(270);
        else if (k === 'Enter' || k === 'KP_Enter' || k === ' ') { if (pie.get().hovered !== -1) take(pie.get().hovered, null, null); }
        else if (e.text && e.text.length === 1 && /[a-z0-9]/i.test(e.text)) keyPick(e.text);
      }}>
      {here ? <Ring s={s} /> : null}
    </Surface>
  );
}

function Ring({ s }: { s: PieState }) {
  const r = R();
  const dead = DEAD();
  const ring = ringOf(s);
  const cs = kids(s);
  const rad = (a: number) => (a * Math.PI) / 180;
  const txt = s.hovered === -2 ? 'Back' : s.hovered >= 0 && cs[s.hovered] ? shown(s.hovered, s)?.label || '' : s.node ? s.node.label || '' : '';
  const L = r + 60; // rotation box half-size around the centre
  return (
    <View
      style={{ flex: 1 }}
      onPointerMove={(e) => pointer(e.x, e.y)}
      onPointerDown={(e) => {
        if (e.button === 2 || e.button === 1) { back(); return; }
        const h = pie.get().hovered;
        if (h !== -1) take(h, null, null);
        else close();
      }}
    >
      {s.pointerAngle >= 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: s.cx - L, top: s.cy - L, width: 2 * L, height: 2 * L, transform: { rotateDeg: s.pointerAngle } }}>
          <View style={{ position: 'absolute', left: L - 1.5, top: L - r + 30, width: 3, height: r - 30 - dead + 8, borderRadius: 1.5, backgroundColor: withAlpha(C.accent, 0.55) }} />
        </View>
      ) : null}
      <Circle x={s.cx} y={s.cy} d={2 * dead} bg={DARK} border={C.accent} bw={2}>
        <Text style={{ fontFamily: SYM, fontSize: 26, color: C.text }}>{s.node && s.node.icon ? s.node.icon : 'radio_button_checked'}</Text>
      </Circle>
      {txt ? (
        <View style={{ position: 'absolute', left: s.cx - 200, width: 400, top: s.cy + r + 38, alignItems: 'center' }}>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: DARK }}>
            <Text style={{ color: C.text, fontSize: 13 }}>{txt}</Text>
          </View>
        </View>
      ) : null}
      {ring.back !== null && !backShadowed(ring) ? (() => {
        const hot = s.hovered === -2;
        const d = hot ? 40 : 32;
        return (
          <Circle x={s.cx + r * 0.72 * Math.sin(rad(ring.back))} y={s.cy - r * 0.72 * Math.cos(rad(ring.back))} d={d} bg={hot ? C.accent : 'rgba(48,51,69,0.92)'}>
            <Text style={{ fontFamily: SYM, fontSize: 18, color: hot ? C.base : C.subtext }}>undo</Text>
          </Circle>
        );
      })() : null}
      {cs.map((c, i) => {
        const a = ring.items[i] || 0;
        const hot = s.hovered === i;
        const sub = !!(c.children && c.children.length);
        const d = hot ? 64 : 52;
        const it = shown(i, s) || c;
        const ic = String(it.icon || (it.label || '?').charAt(0));
        return (
          <Circle key={i} x={s.cx + r * Math.sin(rad(a))} y={s.cy - r * Math.cos(rad(a))} d={d} bg={hot ? C.accent : DARK} border={hot ? C.accent : C.border}>
            <Text style={{ fontFamily: ic.length > 2 ? SYM : undefined, fontSize: hot ? 30 : 24, color: hot ? C.base : C.text }}>{ic}</Text>
            {sub ? <View style={{ position: 'absolute', left: d / 2 + (d / 2 - 2) * Math.sin(rad(a)) - 3, top: d / 2 - (d / 2 - 2) * Math.cos(rad(a)) - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: hot ? C.base : C.accent }} /> : null}
          </Circle>
        );
      })}
    </View>
  );
}
