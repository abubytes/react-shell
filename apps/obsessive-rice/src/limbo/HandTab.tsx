// modules/limbo/HandTab.qml + hand/CardItem.qml (tab 02): today's pool as a Balatro-
// style hand. Pick a card, drag it to the stage to play it (timeline start), drag the
// running card to DONE / CANCEL or back to the hand (pause); wallet cards spend earned
// break / social time; right click opens the card menu; double click plays.
// Same layout and spring physics (hand/hand.js, loaded as is).
// Not ported: the card edition shaders (foil / holo / polychrome) and the burn shader:
// react-shell paints with Cairo and has no fragment shaders, so cards show their face
// and the burn is an opacity fade. SoundBank plays through rice/sound.ts.
import { useEffect, useReducer, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { join } from 'node:path';
import { F, withAlpha } from '../theme.ts';
import { iconsPath, shellPath } from '../rice/env.ts';
import { act } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { Painter, Duration } from '../rice/painter.ts';
import { timeline, blockClock, startBlock, endBlock, runCli } from '../rice/timeline.ts';
import { soundBank } from '../rice/sound.ts';
import { setLockout } from '../rice/limbo.ts';
import { stripesSvg } from '../ui/svgfx.ts';

const Hand = loadQmlJs<any>(join(shellPath, 'modules/limbo/hand/hand.js'));
const ink = '#3b1d0e', wood = '#8a4a1f', trim = '#a0582a';
const pixel = (n: string) => `${iconsPath}pixel/${n}.png`;
const clockAt = (ms: number | null | undefined) => { if (ms == null) return '--:--'; const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const labelKey = (t: string) => String(t || '').toLowerCase().replace(/\d+/g, (d) => ('0000000' + d).slice(-8));
const groupOf = (b: any) => (b && b.extra && b.extra.group ? String(b.extra.group) : 'other');
const walletOf = (tl: any, name: string) => tl.wallets?.[name] || (name === 'break' ? tl.bank : null) || null;
const walletBalance = (tl: any, n: string) => Number(walletOf(tl, n)?.balance || 0);
const walletEarned = (tl: any, n: string) => Number(walletOf(tl, n)?.earned || 0);
// SoundBank.qml (enabled: root.live): the tab is mounted only while shown.
const sfx = soundBank();

type Slot = { x: number; y: number; r: number; s: number; jr: number; js: number; vx: number; dissolve: number; delay: number; via?: string | null; lit?: boolean; flash?: number; burn?: boolean; onBurnt?: (() => void) | null; rise?: boolean; zone?: string; lastState?: string; order?: number };

function Card({ b, slot, deco, z }: { b: any; slot: Slot; deco: any; z: number }) {
  const ks = Hand.kindStyle(b.kind);
  const W = Hand.CARD_W, H = Hand.CARD_H;
  const stampColor = deco.stamp === 'done' ? '#7fd23a' : deco.stamp === 'paused' ? '#ffb020' : deco.stamp === 'recharge' ? '#5fb4ff' : '#ff4d5e';
  const stampText = deco.stamp === 'done' ? 'DONE' : deco.stamp === 'paused' ? 'PAUSED' : deco.stamp === 'recharge' ? 'RECHARGE' : deco.stamp === 'wasted' ? 'WASTED' : 'CANCELLED';
  const fade = (1 - slot.dissolve) * (deco.trace ? 0.35 : 1);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: slot.x, top: slot.y, width: W, height: H, zIndex: z, opacity: fade, transform: { rotateDeg: (slot.r * 180) / Math.PI, scale: slot.s + slot.js } }}>
      {deco.glow ? [0, 1, 2, 3].map((i) => { const g = 6 + i * 7; return <View key={i} style={{ position: 'absolute', left: -g, top: -g, width: W + 2 * g, height: H + 2 * g, borderRadius: 14 + g, borderWidth: 7, borderColor: `rgba(255,209,89,${(0.3 - i * 0.065).toFixed(3)})` }} />; }) : null}
      <View style={{ position: 'absolute', left: 7, top: 8, width: W, height: H, borderRadius: 14, backgroundColor: '#140a04', opacity: 0.45 }} />
      <View style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, borderRadius: 14, backgroundColor: '#f8e3ae', borderWidth: 4, borderColor: deco.picked ? '#d23a2a' : ink }}>
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 10, borderWidth: 3, borderColor: '#e8a24c' }} />
      </View>
      {deco.progress > 0.005 ? (
        <View style={{ position: 'absolute', left: 7, width: W - 14, height: Math.max(4, (H - 14) * Math.min(1, deco.progress)), top: H - 7 - Math.max(4, (H - 14) * Math.min(1, deco.progress)), borderRadius: 9, overflow: 'hidden', backgroundGradient: { angleDeg: 180, stops: [{ offset: 0, color: { r: 1, g: 0.878, b: 0.4, a: 0.784 } }, { offset: 1, color: { r: 1, g: 0.761, b: 0.227, a: 0.565 } }] } as any }}>
          <View style={{ height: 3, backgroundColor: '#ffffff' }} />
          <View style={{ height: 2, backgroundColor: withAlpha('#c8902a', 0.5) }} />
        </View>
      ) : null}
      <View style={{ position: 'absolute', left: 7, top: 7, width: W - 14, height: 26, borderRadius: 3, backgroundColor: ks.bg, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: ks.bd }} />
        <Text style={{ color: ks.fg, fontFamily: F.mono, fontSize: 13, fontWeight: 'heavy' as any, letterSpacing: 1.5, marginTop: -2 }}>{String(b.kind || '').toUpperCase()}</Text>
      </View>
      <View style={{ position: 'absolute', left: (W - 64) / 2, top: 40, width: 64, height: 64, opacity: deco.locked ? 0.55 : 1 }}>
        <Image src={pixel(Painter.iconFor(b || {}))} width={64} height={64} />
      </View>
      {deco.locked ? <View style={{ position: 'absolute', left: (W - 64) / 2 + 64 + 14 - 30, top: 40 + 64 - 30 }}><Image src={pixel('lock')} width={30} height={30} /></View> : null}
      <View style={{ position: 'absolute', left: 12, top: 110, width: W - 24, gap: 2 }}>
        <Text numberOfLines={2} style={{ color: ink, fontFamily: F.mono, fontSize: 16, fontWeight: 'bold', textAlign: 'center', lineHeight: 0.95 }}>{b.label || ''}</Text>
        {b.goal ? <Text numberOfLines={1} style={{ color: wood, fontFamily: F.mono, fontSize: 12, textAlign: 'center' }}>{'▸ ' + b.goal}</Text> : null}
        {b.note ? <Text markup numberOfLines={1} style={{ color: '#a0724a', fontFamily: F.mono, fontSize: 11, textAlign: 'center' }}>{'<i>' + String(b.note).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</i>'}</Text> : null}
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: (deco.durSub ? 22 : 10), alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', gap: 4, marginBottom: 3 }}>
          {(b.actions || []).slice(0, 2).map((a: any, i: number) => (
            <View key={i} style={{ height: 17, paddingHorizontal: 5, borderRadius: 3, backgroundColor: '#fbe9bd', borderWidth: 2, borderColor: trim, justifyContent: 'center' }}>
              <Text style={{ color: '#6b3a1a', fontFamily: F.mono, fontSize: 10, fontWeight: 'bold' }}>{(a.symbol ? a.symbol + ' ' : '') + (a.label || a.id || '') + (a.auto_start ? ' · auto' : '')}</Text>
            </View>
          ))}
        </View>
        <Text style={{ color: ink, fontFamily: F.mono, fontSize: 26, fontWeight: 'bold' }}>{deco.durLabel}</Text>
      </View>
      {deco.durSub ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' }}><Text style={{ color: wood, fontFamily: F.mono, fontSize: 12, fontWeight: 'bold' }}>{deco.durSub}</Text></View> : null}
      {deco.stamp ? (
        <>
          <View style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, borderRadius: 14, backgroundColor: deco.stamp === 'done' || deco.stamp === 'recharge' ? withAlpha(ink, 0x55 / 255) : deco.stamp === 'paused' ? withAlpha(ink, 0x30 / 255) : withAlpha('#281008', 0x88 / 255) }} />
          <View style={{ position: 'absolute', left: 0, right: 0, top: H / 2 - 50 - 20, alignItems: 'center' }}>
            <View style={{ height: 40, paddingHorizontal: 11, borderRadius: 5, borderWidth: 4, borderColor: stampColor, justifyContent: 'center', transform: { rotateDeg: -14 } }}>
              <Text style={{ color: stampColor, fontFamily: F.display, fontSize: 24, letterSpacing: 2 }}>{stampText}</Text>
            </View>
          </View>
        </>
      ) : null}
      {(deco.flash || 0) > 0.01 ? <View style={{ position: 'absolute', left: -4, top: -4, width: W + 8, height: H + 8, borderRadius: 16, backgroundColor: '#fffbe6', opacity: deco.flash * 0.85, borderWidth: 6, borderColor: '#ffe27a' }} /> : null}
    </View>
  );
}

function DeckSlot({ x, y, w, h, title, icon, count, accent, hot }: { x: number; y: number; w: number; h: number; title: string; icon: string; count: number; accent: string; hot: boolean }) {
  return (
    <View style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 6, backgroundColor: hot ? '#5a2e10' : '#4a2410', borderWidth: hot ? 4 : 3, borderColor: hot ? accent : '#2a1206', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      <View style={{ opacity: hot ? 1 : 0.85 }}><Image src={pixel(icon)} width={64} height={64} /></View>
      <Text style={{ color: accent, fontFamily: F.display, fontSize: 18, letterSpacing: 2 }}>{title}</Text>
      <Text style={{ color: '#fbe6b0', fontFamily: F.mono, fontSize: 36, fontWeight: 'bold' }}>{String(count)}</Text>
    </View>
  );
}

function MenuItem({ text, active = true, onPress }: { text: string; active?: boolean; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={() => active && onPress()} onHoverChange={setHov} style={{ height: 34, borderRadius: 4, justifyContent: 'center', paddingHorizontal: 10, backgroundColor: hov && active ? '#b8672e' : 'transparent' }}>
      <Text numberOfLines={1} style={{ color: active ? '#fbe6b0' : '#c8a888', fontFamily: F.mono, fontSize: 15, fontWeight: 'bold' }}>{text}</Text>
    </Pressable>
  );
}
function Ctl({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ height: 28, paddingHorizontal: 11, borderRadius: 5, justifyContent: 'center', backgroundColor: on ? '#ff4d5e' : hov ? '#5a2e10' : ink, borderWidth: 2, borderColor: on ? '#ffe0e4' : trim }}>
      <Text style={{ color: '#fbe6b0', fontFamily: F.mono, fontSize: 13, fontWeight: 'bold' }}>{text}</Text>
    </Pressable>
  );
}
function GroupTab({ name, count, on, onPress }: { name: string; count: number; on: boolean; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ height: 24, paddingHorizontal: 9, borderRadius: 4, justifyContent: 'center', backgroundColor: on ? '#fbe6b0' : hov ? '#5a2e10' : ink, borderWidth: 1, borderColor: '#fbe6b0' }}>
      <Text style={{ color: on ? ink : '#fbe6b0', fontFamily: F.mono, fontSize: 12, fontWeight: 'bold' }}>{name.toUpperCase() + ' ' + count}</Text>
    </Pressable>
  );
}

export function HandTab({ width, height }: { width: number; height: number }) {
  const tl = useStore(timeline, (s) => s);
  const nowMs = tl.nowMs;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const st = useRef({
    slots: {} as Record<string, Slot>, pending: {} as Record<string, { zone: string; at: number }>,
    pickedId: '', hoverId: '', dragId: '', dragging: false, grabX: 0, grabY: 0, pressX: 0, pressY: 0, cursorX: -9999, cursorY: -9999,
    deckHover: '', menuId: '', menuX: 0, menuY: 0, toast: '', toastT: null as any, clock: 0, timer: null as any, lastPress: 0, lastPressId: '',
  }).current;
  const [groupTab, setGroupTab] = useState('all');

  // ── derived like the QML properties
  const dayStartMs = tl.lastWakeMs >= 0 && nowMs - tl.lastWakeMs < 20 * 3600000 ? tl.lastWakeMs : tl.anchorMs;
  const handAll = tl.pool
    .filter((b: any) => (b.state === 'pool' || !b.state) && (!b.plan_day || b.plan_day === tl.today) && !(b.extra && b.extra.from_bank))
    .sort((a: any, b: any) => { const ga = groupOf(a), gb = groupOf(b); if (ga !== gb) return ga === 'other' ? 1 : gb === 'other' ? -1 : ga < gb ? -1 : 1; const la = labelKey(a.label), lb = labelKey(b.label); return la < lb ? -1 : la > lb ? 1 : 0; });
  const counts: Record<string, number> = {}; const names: string[] = [];
  for (const b of handAll) { const g = groupOf(b); if (!(g in counts)) { counts[g] = 0; names.push(g); } counts[g]!++; }
  names.sort((a, b) => (a === 'other' ? 1 : b === 'other' ? -1 : a.localeCompare(b)));
  const groupTabs = [{ name: 'all', count: handAll.length }, ...names.map((g) => ({ name: g, count: counts[g]! }))];
  const activeGroup = groupTabs.some((t) => t.name === groupTab) ? groupTab : 'all';
  const running = tl.active;
  const walletPlaying = (w: string) => !!(running && running.extra && running.extra.from_bank && (running.extra.wallet || 'break') === w);
  const walletCards = ['break', 'social'].filter((w) => !walletPlaying(w)).map((w) => {
    const bal = walletBalance(tl, w);
    const why = bal < 1 ? 'empty — recharge first' : tl.asleep ? 'asleep' : tl.active ? 'another block is running' : '';
    return { id: 'wallet:' + w, wallet: w, label: w === 'social' ? 'Social' : 'Break', kind: 'break', planned_min: bal, state: 'pool', color: w === 'social' ? 'mauve' : 'yellow', extra: { wallet: w, icon: w === 'social' ? 'heart' : 'break' }, can_start: why === '', start_blocked_reason: why };
  });
  const handBlocks = [...walletCards, ...(activeGroup === 'all' ? handAll : handAll.filter((b: any) => groupOf(b) === activeGroup))];
  const played = tl.blocks.filter((b: any) => b.kind !== 'sleep' && b.start_ms != null && b.start_ms >= dayStartMs && (b.state === 'ended' || b.state === 'running')).sort((a: any, b: any) => a.start_ms - b.start_ms);
  const doneBlocks = played.filter((b: any) => b.state === 'ended' && b.outcome === 'done');
  const cancelBlocks = played.filter((b: any) => b.state === 'ended' && (b.outcome === 'cancelled' || b.outcome === 'wasted'));
  const byId: Record<string, any> = {};
  for (const b of tl.blocks) byId[b.id] = b;
  for (const b of tl.pool) byId[b.id] = b;
  for (const b of walletCards) byId[b.id] = b;
  const spentSec = (b: any) => (b ? blockClock(b, nowMs).spentMs / 1000 : 0);
  let wasteSinceMs = tl.currentWasteStartMs;
  if (!(wasteSinceMs >= 0)) {
    wasteSinceMs = dayStartMs;
    for (const b of tl.blocks) if (b.kind !== 'sleep' && b.state === 'ended' && b.ended_at != null) { const e = Math.min(nowMs, b.end_ms ?? tl.anchorMs + b.ended_at * 60000); if (e > wasteSinceMs) wasteSinceMs = e; }
  }

  // ── geometry
  const colW = Math.min(width - 48, 1640), deckW = 180, headH = 46;
  const topH = headH + Hand.CARD_H * Hand.ROW_S + 16;
  const stackH = topH + 20 + Hand.HAND_H;
  const sx = (width - colW) / 2, sy = (height - stackH) / 2;
  const stage = { x: sx + deckW + 14, y: sy, w: colW - 2 * (deckW + 14), h: topH };
  const tray = { x: sx, y: sy + topH + 20, w: colW, h: Hand.HAND_H };
  const doneDeck = { x: sx + colW - deckW, y: sy, w: deckW, h: topH };
  const cancelDeck = { x: sx, y: sy, w: deckW, h: topH };
  const rowBox = { x: stage.x + 16, y: stage.y + headH, w: stage.w - 32 };
  const runningId = running ? running.id : '';

  const chainRoot = (id: string) => { let b = byId[id], g = 0; while (b && b.resumes && byId[b.resumes] && g++ < 50) b = byId[b.resumes]; return b ? b.id : id; };
  const zoneOf = (id: string) => { const s = st.slots[id]; if (s && s.via) return s.via; const p = st.pending[id]; if (p) return p.zone; const b = byId[id]; return b && (b.state === 'running' || b.state === 'ended') ? 'row' : 'hand'; };
  const zoneIds = () => {
    const z: any = { hand: [], row: [], done: [], cancel: [], trace: {} };
    const seen: Record<string, boolean> = {}, places: string[] = [], tip: Record<string, string> = {};
    const add = (id: string) => {
      if (seen[id] || !byId[id]) return;
      seen[id] = true;
      const zone = zoneOf(id), b = byId[id];
      const onTable = b.state === 'running' || b.state === 'ended';
      if (zone !== 'row') z[zone].push(id);
      if (zone !== 'row' && !(onTable && (zone === 'done' || zone === 'cancel'))) return;
      const r = chainRoot(id);
      if (!(r in tip)) places.push(r);
      tip[r] = id;
    };
    for (const b of played) add(b.id);
    for (const id in st.pending) add(id);
    for (const b of walletCards) add(b.id);
    const shown: Record<string, boolean> = {};
    for (const b of handBlocks) shown[b.id] = true;
    for (const b of handAll) { if (shown[b.id]) add(b.id); const r = b.resumes ? chainRoot(b.id) : ''; if (r && r in tip) z.trace[tip[r]!] = true; }
    z.places = places.map((r) => (zoneOf(tip[r]!) === 'row' ? tip[r] : '_gap_' + r));
    z.row = z.places.filter((id: string) => id.indexOf('_gap_') !== 0);
    return z;
  };
  const rowPlaces = (() => { const seen: Record<string, boolean> = {}; let n = 0; for (const b of played) { const r = chainRoot(b.id); if (!seen[r]) { seen[r] = true; n++; } } return n; })();
  const nextSlot = Hand.rowTargets(Array.from({ length: rowPlaces }, (_, i) => '_' + i), rowBox.x, rowBox.y, rowBox.w, 1)._next;
  const targetsNow = () => {
    const z = zoneIds();
    for (const k of ['hand', 'row', 'done', 'cancel']) z[k].forEach((id: string, i: number) => { if (st.slots[id]) st.slots[id]!.order = i; });
    const T = Hand.targets(z.hand, tray.w, st.pickedId);
    for (const id in T) { T[id].x += tray.x; T[id].y += tray.y; }
    const R = Hand.rowTargets(z.places, rowBox.x, rowBox.y, rowBox.w, running ? 0 : 1);
    for (const id of z.row) T[id] = R[id];
    const dp = Hand.deckPose(doneDeck.x, doneDeck.y, deckW, topH), cp = Hand.deckPose(cancelDeck.x, cancelDeck.y, deckW, topH);
    for (const id of z.done) T[id] = dp;
    for (const id of z.cancel) T[id] = cp;
    if (st.dragging && st.dragId) T[st.dragId] = { x: st.cursorX - st.grabX, y: st.cursorY - st.grabY, r: 0, s: Hand.DRAG_S };
    return { T, z };
  };
  const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const zoneAt = (x: number, y: number) => (inRect(doneDeck, x, y) ? 'done' : inRect(cancelDeck, x, y) ? 'cancel' : inRect(stage, x, y) ? 'row' : inRect(tray, x, y) ? 'hand' : '');
  const toast = (t: string) => { st.toast = t; clearTimeout(st.toastT); st.toastT = setTimeout(() => { st.toast = ''; bump(); }, 3500); bump(); };

  // ── sync slots with the targets (syncCards): create / drop slots
  const { T, z } = targetsNow();
  for (const id in T) {
    if (!byId[id] || st.slots[id]) continue;
    const b = byId[id];
    const parent = b.resumes ? st.slots[b.resumes] : b.extra && b.extra.from_bank ? st.slots['wallet:' + (b.extra.wallet || 'break')] : null;
    const s: Slot = Hand.newSlot(width + 40, tray.y + 40);
    if (parent) Object.assign(s, { x: parent.x, y: parent.y, r: parent.r, s: parent.s });
    st.slots[id] = s;
  }
  for (const id in st.slots) if (!T[id]) delete st.slots[id];
  if (st.pickedId && !st.slots[st.pickedId]) st.pickedId = '';

  // ── frame loop (FrameAnimation): runs while anything moves
  const kick = () => {
    if (st.timer) return;
    let last = Date.now();
    st.timer = setInterval(() => {
      const now = Date.now(), dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
      st.clock += dt;
      const { T } = targetsNow();
      let moving = false;
      for (const id in st.slots) {
        const c = st.slots[id]!, t = T[id];
        if (!t) continue;
        if (c.burn) { c.dissolve = Math.min(1, c.dissolve + dt / 0.7); if (c.dissolve >= 1) { c.burn = false; const f = c.onBurnt; c.onBurnt = null; f?.(); } moving = true; continue; }
        if (c.rise) { c.dissolve = Math.max(0, c.dissolve - dt / 0.5); if (c.dissolve <= 0) c.rise = false; moving = true; }
        const arrived = Math.abs(c.x - t.x) + Math.abs(c.y - t.y) < 3;
        if (c.via === 'done' && arrived) { if (!c.lit) { c.lit = true; c.flash = 1; sfx.play('holo1', 1, 0.5); } else if ((c.flash || 0) <= 0.05) { c.via = null; c.lit = false; } }
        if (c.via === 'cancel' && arrived) {
          if (!c.lit) { c.lit = true; sfx.play('negative', 1, 0.5); }
          c.dissolve = Math.min(1, c.dissolve + dt / 0.7);
          if (c.dissolve >= 1) { c.via = null; c.lit = false; const t2 = targetsNow().T[id]; if (t2) Hand.snap(c, t2); c.rise = true; }
          moving = true; continue;
        }
        if (Hand.step(c, t, dt, id === st.hoverId)) moving = true;
        if ((c.flash || 0) > 0) { c.flash = Math.max(0, c.flash! - dt / 0.9); moving = true; }
      }
      bump();
      if (!moving) { clearInterval(st.timer); st.timer = null; }
    }, 16);
  };
  useEffect(() => { kick(); });
  useEffect(() => () => { clearInterval(st.timer); clearTimeout(st.toastT); }, []);
  // pending plays settle (or time out after 5 s with the CLI's error)
  useEffect(() => {
    const ids = Object.keys(st.pending);
    if (!ids.length) return;
    const t = setInterval(() => {
      let changed = false;
      for (const id of Object.keys(st.pending)) { const b = byId[id]; if (!b || b.state !== 'pool' || Date.now() - st.pending[id]!.at > 5000) { delete st.pending[id]; changed = true; } }
      if (changed) { bump(); kick(); }
    }, 1000);
    return () => clearInterval(t);
  });

  const moveTo = (id: string, zone: string) => {
    st.menuId = '';
    const b = byId[id];
    if (!b) return;
    const from = zoneOf(id), s = st.slots[id];
    if (from === 'hand' && b.wallet) {
      if (zone === 'row' && b.can_start) {
        st.pending[id] = { zone: 'row', at: Date.now() }; st.pickedId = '';
        const bal = walletBalance(tl, b.wallet);
        if (bal > 0 && bal <= walletBalance(tl, b.wallet) && !tl.active && !tl.asleep) runCli(['spend-break', String(bal), '--wallet', b.wallet]);
        sfx.play('card1', 1, 0.6); sfx.play('cardFan2', 1, 0.45);
      } else if (zone === 'row' || zone === 'cancel') { sfx.play('cardSlide2', 1, 0.3); toast(zone === 'cancel' ? "earned time can't be burned" : "can't play " + b.label + ': ' + b.start_blocked_reason); if (s) Hand.juice(s); }
      else if (zone === 'done') toast('play ' + b.label + ' first');
      return kick();
    }
    if (from === 'hand') {
      if (zone === 'row') {
        if (!(b.can_start === true)) { sfx.play('cardSlide2', 1, 0.3); toast("can't play " + b.label + ': ' + (b.start_blocked_reason || 'locked')); if (s) Hand.juice(s); return kick(); }
        st.pending[id] = { zone: 'row', at: Date.now() }; st.pickedId = '';
        startBlock(id);
        sfx.play('card1', 1, 0.6); sfx.play('cardFan2', 1, 0.45);
      } else if (zone === 'cancel') { if (s) { s.burn = true; s.onBurnt = () => runCli(['drop', id]); } sfx.play('negative', 1, 0.45); }
      else if (zone === 'done') toast('play ' + b.label + ' first');
      return kick();
    }
    if (b.state === 'running' && (zone === 'done' || zone === 'cancel' || zone === 'hand')) {
      if (zone === 'cancel' && b.extra && b.extra.from_bank) { sfx.play('cardSlide2', 1, 0.3); toast("earned time can't be burned — drop it on done or back in the hand"); if (s) Hand.juice(s); return kick(); }
      if (b.end_rule === 'locked') { sfx.play('cardSlide2', 1, 0.3); toast(b.label + ' is unescapable until ' + clockAt(blockClock(b, nowMs).planEndMs)); if (s) Hand.juice(s); return kick(); }
      const outcome = zone === 'done' ? 'done' : zone === 'cancel' ? 'cancelled' : 'partial';
      if (s && zone !== 'hand') { s.via = zone; s.lit = false; }
      endBlock(id, outcome, '', b.end_rule === 'emergency');
      sfx.play('card1', 1, 0.6); sfx.play('cardSlide1', 1, 0.65);
    }
    kick();
  };
  const cardAt = (x: number, y: number) => {
    const hit = (id: string) => st.slots[id] && Hand.hit(st.slots[id], x, y, 0, 0);
    if (runningId && hit(runningId)) return runningId;
    for (let i = z.row.length - 1; i >= 0; i--) if (hit(z.row[i])) return z.row[i];
    for (const id of [st.hoverId, st.pickedId]) if (id && z.hand.includes(id) && hit(id)) return id;
    for (let i = z.hand.length - 1; i >= 0; i--) if (hit(z.hand[i])) return z.hand[i];
    return '';
  };
  const draggable = (id: string) => { const b = byId[id]; return !!b && (b.state === 'running' || zoneOf(id) === 'hand'); };

  // ── decorate (per-card face state)
  const traces = z.trace;
  const decoOf = (id: string) => {
    const b = byId[id], s = st.slots[id]!, zone = zoneOf(id);
    if (s.lastState === 'running' && b.state === 'ended' && b.outcome === 'done' && !s.via) s.flash = 1;
    s.zone = zone; s.lastState = b.state;
    const d: any = { picked: id === st.pickedId, flash: s.flash || 0 };
    if (b.wallet) {
      const bal = walletBalance(tl, b.wallet), earned = walletEarned(tl, b.wallet);
      return { ...d, progress: earned > 0 ? bal / earned : 0, locked: bal >= 1 && !b.can_start, stamp: bal < 1 ? 'recharge' : '', durLabel: Duration.mmss(bal * 60), durSub: bal < 1 ? 'finish work to refill' : 'wallet' };
    }
    const clk = blockClock(b, nowMs), spent = clk.spentMs / 1000, ended = b.state === 'ended' && !s.via;
    return {
      ...d,
      progress: clk.plannedMs > 0 ? (spent * 1000) / clk.plannedMs : 0,
      locked: zone === 'hand' && b.can_start !== true,
      stamp: !ended ? '' : b.outcome === 'done' ? 'done' : b.outcome === 'cancelled' || b.outcome === 'wasted' ? b.outcome : 'paused',
      trace: !!traces[id], glow: b.state === 'running' && zone === 'row',
      durLabel: zone === 'hand' && spent > 0 ? Duration.mmss(clk.leftMs / 1000) : zone !== 'hand' ? Duration.mmss(spent) : Hand.dur(b.planned_min),
      durSub: zone === 'hand' && spent > 0 ? 'left of ' + Hand.dur(b.planned_min) : zone !== 'hand' ? 'of ' + Hand.dur(b.planned_min) : '',
    };
  };
  const zOf = (id: string) => {
    const c = st.slots[id]!;
    return id === st.dragId && st.dragging ? 500 : c.via || c.dissolve > 0 || (c.flash || 0) > 0 ? 400 : id === st.hoverId ? 300 : id === st.pickedId ? 250 : c.zone === 'row' ? 200 + (c.order || 0) : 100 + (c.order || 0);
  };
  const infoLine = (b: any) => {
    if (!b) return '';
    if (b.wallet) { const bal = walletBalance(tl, b.wallet); return b.label + ' wallet  ·  ' + Duration.mmss(bal * 60) + ' left today' + (bal < 1 ? '  ·  recharge: ' + (b.wallet === 'break' ? 'finish work' : 'earn social time') : '  ·  play it, then drop it on done or back here to stop'); }
    const parts = [b.label, b.kind];
    if (b.state === 'ended' || b.state === 'running') {
      parts.push(clockAt(b.start_ms) + (b.state === 'ended' ? '–' + clockAt(b.end_ms) : ' →'));
      parts.push(Duration.mmss(spentSec(b)) + ' of ' + Hand.dur(b.planned_min));
      if (b.state === 'ended') parts.push(b.outcome === 'partial' ? 'paused' : b.outcome || 'ended');
      if (b.escaped) parts.push('emergency end');
    } else parts.push(Hand.dur(b.planned_min));
    if (b.goal) parts.push('goal: ' + b.goal);
    if (b.policy) parts.push('⌂ workspace lock');
    for (const a of b.actions || []) parts.push((a.symbol ? a.symbol + ' ' : '') + (a.label || a.id || ''));
    if (b.state === 'pool' && b.can_start !== true) parts.push('🔒 ' + (b.start_blocked_reason || 'locked'));
    if (b.note) parts.push(b.note);
    return parts.join('  ·  ');
  };
  const stageHot = st.dragging && inRect(stage, st.cursorX, st.cursorY);
  const trayHot = st.dragging && inRect(tray, st.cursorX, st.cursorY);
  const dragRun = st.dragging && st.dragId === runningId;
  const deckList = (st.deckHover === 'done' ? doneBlocks : st.deckHover === 'cancel' ? cancelBlocks : []).slice().reverse();
  const menuB = st.menuId ? byId[st.menuId] : null;
  const menuRunning = !!menuB && menuB.state === 'running';

  return (
    <View
      style={{ width, height, overflow: 'hidden' }}
      onPointerMove={(e) => {
        st.cursorX = e.x; st.cursorY = e.y;
        if (st.dragId && !st.dragging && Math.hypot(e.x - st.pressX, e.y - st.pressY) > 6) { st.dragging = true; st.pickedId = ''; sfx.play('cardSlide1', 1, 0.7);
          // HandTab.qml decorate(): the card's edition, whose sound plays as it lifts
          const db = byId[st.dragId];
          if (db) sfx.edition(db.wallet ? 'holo' : db.state === 'running' || zoneOf(st.dragId) === 'row' ? 'polychrome' : Hand.editionFor(db.kind)); }
        if (!st.dragging) { const h = cardAt(e.x, e.y); if (h && h !== st.hoverId) sfx.hover(); st.hoverId = h; }
        const zn = zoneAt(e.x, e.y);
        st.deckHover = zn === 'done' || zn === 'cancel' ? zn : '';
        bump();
        if (st.dragging || zn === 'row' || zn === 'hand' || st.hoverId) kick();
      }}
      onHoverChange={(h) => { if (!h) { st.hoverId = ''; st.deckHover = ''; st.cursorX = -9999; st.cursorY = -9999; bump(); kick(); } }}
      onPointerDown={(e) => {
        if (st.menuId) { st.menuId = ''; return bump(); }
        const id = cardAt(e.x, e.y);
        if (e.button === 2) { if (id && draggable(id)) { st.menuId = id; st.menuX = e.x; st.menuY = e.y; bump(); } return; }
        // onDoubleClicked: a second press on the same hand card within 400 ms plays it
        const now = Date.now();
        if (id && id === st.lastPressId && now - st.lastPress < 400 && zoneOf(id) === 'hand') { st.lastPress = 0; st.dragId = ''; return moveTo(id, 'row'); }
        st.lastPress = now; st.lastPressId = id;
        st.pressX = e.x; st.pressY = e.y;
        st.dragId = id && draggable(id) ? id : '';
        if (st.dragId) { const s = st.slots[id]!; st.grabX = e.x - s.x; st.grabY = e.y - s.y; Hand.juice(s); kick(); }
      }}
      onPointerUp={(e) => {
        if (e.button === 2) return;
        const id = st.dragId, was = st.dragging;
        st.dragId = ''; st.dragging = false;
        if (!id) return;
        if (!was) { if (zoneOf(id) === 'hand') { st.pickedId = st.pickedId === id ? '' : id; sfx.play('card1', 1, 0.5); } bump(); return kick(); }
        const zn = zoneAt(e.x, e.y);
        if (zn && zn !== zoneOf(id)) moveTo(id, zn); else { sfx.play('cardSlide2', 1, 0.3); kick(); }
        bump();
      }}
    >
      <DeckSlot x={cancelDeck.x} y={sy} w={deckW} h={topH} title="CANCEL" icon="cancel" count={cancelBlocks.length} accent="#ff4d5e" hot={dragRun && st.deckHover === 'cancel'} />
      <View style={{ position: 'absolute', left: stage.x, top: stage.y, width: stage.w, height: stage.h, borderRadius: 6, overflow: 'hidden', backgroundColor: running ? '#ecc783' : '#3a0d12', borderWidth: 3, borderColor: running ? trim : stageHot ? '#ffd27a' : '#7a0010' }}>
        {!running ? <Image src={stripesSvg(stage.w - 6, stage.h - 6, '#4a0a12', 14, 5 / Math.SQRT2, 0, true)} width={stage.w - 6} height={stage.h - 6} /> : null}
        <View style={{ position: 'absolute', left: 16, top: 8, height: headH - 12, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Text style={{ color: running ? wood : '#ff4d5e', fontFamily: F.display, fontSize: 18, letterSpacing: 2 }}>{running ? 'NOW PLAYING' : tl.asleep ? 'ASLEEP' : 'WASTE'}</Text>
          {running ? <View style={{ maxWidth: stage.w * 0.35 }}><Text numberOfLines={1} style={{ color: ink, fontFamily: F.mono, fontSize: 18, fontWeight: 'bold' }}>{running.label}</Text></View> : null}
          <Text style={{ color: running ? ink : '#ff4d5e', fontFamily: F.mono, fontSize: 28, fontWeight: 'bold' }}>
            {running ? Duration.mmss(spentSec(running)) + (running.planned_min > 0 ? ' / ' + Hand.dur(running.planned_min) : '') : tl.asleep ? '' : Duration.mmss((nowMs - wasteSinceMs) / 1000)}
          </Text>
        </View>
        <View style={{ position: 'absolute', right: 16, top: 8, height: headH - 12, justifyContent: 'center' }}>
          <Text style={{ color: running ? wood : '#ffb0b8', fontFamily: F.mono, fontSize: 14 }}>
            {tl.asleep ? 'wake up first, then play a card' : !running ? '' : running.end_rule === 'locked' ? 'unescapable until ' + clockAt(blockClock(running, nowMs).planEndMs) : '→ done   ← cancel   ↓ pause'}
          </Text>
        </View>
        {st.toast ? (
          <View style={{ position: 'absolute', right: 10, bottom: 10, maxWidth: stage.w - 24, height: 34, paddingHorizontal: 12, borderRadius: 5, backgroundColor: ink, borderWidth: 2, borderColor: '#ff4d5e', justifyContent: 'center', zIndex: 5 }}>
            <Text numberOfLines={1} style={{ color: '#ffe0e4', fontFamily: F.mono, fontSize: 14, fontWeight: 'bold' }}>{st.toast}</Text>
          </View>
        ) : null}
      </View>
      <DeckSlot x={doneDeck.x} y={sy} w={deckW} h={topH} title="DONE" icon="done" count={doneBlocks.length} accent="#7fd23a" hot={dragRun && st.deckHover === 'done'} />
      <View style={{ position: 'absolute', left: tray.x, top: tray.y, width: tray.w, height: tray.h, borderRadius: 8, overflow: 'hidden', backgroundColor: '#7a4019', borderWidth: 4, borderColor: dragRun && trayHot ? '#ffd27a' : ink }}>
        {Array.from({ length: Math.ceil(tray.w / 122) }, (_, i) => <View key={i} style={{ position: 'absolute', left: i * 122 + 118, top: 0, width: 4, bottom: 0, backgroundColor: '#6b3714' }} />)}
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, height: 6, backgroundColor: '#5a2e10' }} />
        <View style={{ position: 'absolute', left: 10, top: 8, width: tray.w - (groupTabs.length > 2 ? 0 : 0) - 28 - (groupTabs.length > 2 ? groupTabs.length * 70 : 0) }}>
          <Text numberOfLines={1} style={{ color: '#fbe6b0', fontFamily: F.mono, fontSize: 14 }}>{infoLine(byId[st.hoverId || st.pickedId])}</Text>
        </View>
        {handBlocks.length === 0 ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#f3c98a', fontFamily: F.mono, fontSize: 16 }}>empty — agents deal blocks with the timeline CLI</Text></View> : null}
      </View>
      {!running && !tl.asleep && nextSlot ? <View style={{ position: 'absolute', left: nextSlot.x, top: nextSlot.y, width: Hand.CARD_W * Hand.ROW_S, height: Hand.CARD_H * Hand.ROW_S, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)', borderWidth: 3, borderColor: stageHot ? '#ffd27a' : '#9c3040' }} /> : null}
      {Object.keys(st.slots).filter((id) => byId[id]).sort((a, b) => zOf(a) - zOf(b)).map((id) => <Card key={id} b={byId[id]} slot={st.slots[id]!} deco={decoOf(id)} z={zOf(id)} />)}
      {groupTabs.length > 2 ? (
        <View style={{ position: 'absolute', right: tray.x + 12, top: tray.y + 8, flexDirection: 'row', gap: 4, zIndex: 600 }}>
          {groupTabs.map((t) => <GroupTab key={t.name} name={t.name} count={t.count} on={t.name === activeGroup} onPress={() => { setGroupTab(t.name); sfx.play('cardSlide1', 1, 0.5); }} />)}
        </View>
      ) : null}
      <View style={{ position: 'absolute', right: width - (sx + colW), top: Math.max(8, sy - 28 - 10), flexDirection: 'row', gap: 8, zIndex: 600 }}>
        {/* Lock: SessionLock is a framework gap in the port (no ext-session-lock); logged */}
        <Ctl text="LOCK" on={false} onPress={() => act('session lock (manual)', ['true'])} />
        <Ctl text={tl.lockout ? 'LOCKOUT ON' : 'LOCKOUT OFF'} on={tl.lockout} onPress={() => setLockout(!tl.lockout)} />
      </View>
      {st.deckHover && !st.dragging && deckList.length ? (
        <View style={{ position: 'absolute', left: st.deckHover === 'done' ? doneDeck.x + deckW - 420 : cancelDeck.x, top: sy + topH + 6, width: 420, padding: 10, gap: 4, borderRadius: 6, backgroundColor: '#f8e3ae', borderWidth: 3, borderColor: ink, zIndex: 600 }}>
          {deckList.slice(0, 12).map((b: any) => (
            <View key={b.id} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={{ color: wood, fontFamily: F.mono, fontSize: 13 }}>{clockAt(b.start_ms)}</Text>
              <View style={{ width: 400 - 190 }}><Text numberOfLines={1} style={{ color: ink, fontFamily: F.mono, fontSize: 13, fontWeight: 'bold' }}>{b.label}</Text></View>
              <Text style={{ color: wood, fontFamily: F.mono, fontSize: 13 }}>{Duration.mmss(spentSec(b)) + ' / ' + Hand.dur(b.planned_min)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {menuB ? (
        <View style={{ position: 'absolute', left: Math.min(st.menuX, width - 220 - 8), top: Math.min(st.menuY, height - 200), width: 220, padding: 8, gap: 4, borderRadius: 6, backgroundColor: wood, borderWidth: 4, borderColor: ink, zIndex: 700 }}>
          {!menuRunning ? <MenuItem text={menuB.can_start ? '▶  Play' : '▶  Play (' + (menuB.start_blocked_reason || 'locked') + ')'} active={menuB.can_start === true} onPress={() => moveTo(st.menuId, 'row')} /> : null}
          {!menuRunning ? <MenuItem text="✕  Drop from hand" onPress={() => moveTo(st.menuId, 'cancel')} /> : null}
          {menuRunning ? <MenuItem text="✓  Done" onPress={() => moveTo(st.menuId, 'done')} /> : null}
          {menuRunning ? <MenuItem text="⏸  Pause (back to hand)" onPress={() => moveTo(st.menuId, 'hand')} /> : null}
          {menuRunning ? <MenuItem text="✕  Cancel" onPress={() => moveTo(st.menuId, 'cancel')} /> : null}
        </View>
      ) : null}
    </View>
  );
}
