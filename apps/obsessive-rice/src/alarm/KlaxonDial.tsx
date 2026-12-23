// modules/alarm/KlaxonDial.qml: the analogue clock beside the hero. 60 ticks, Anton
// numerals, hands, one mark per alarm in the AM or PM window (morning window =
// 21:10..09:00 shows AM), a square on the next one, a hover box with its name.
// The Canvas becomes one SVG (strokes) plus Text views (numerals, clock, tooltip).
import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from '@react-shell/core';
import { C, F, withAlpha } from '../theme.ts';
import { OAlarm, setOAlarm } from '../rice/oalarm.ts';

const windowIsMorning = (now: Date) => { const m = now.getHours() * 60 + now.getMinutes(); return m >= 21 * 60 + 10 || m < 9 * 60; };
const inWindow = (a: any, now: Date) => { if (!a) return false; const am = new Date(a.ring_at).getHours() < 12; return windowIsMorning(now) ? am : !am; };

export function KlaxonDial({ width, height, ringing, live }: { width: number; height: number; ringing: boolean; live: boolean }) {
  const [, setTick] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  useEffect(() => { if (!live) return; const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, [live]);
  if (width <= 0 || height <= 0) return <View style={{ width, height }} />;
  const base = C.base;
  const ink = ringing ? base : C.text;
  const hair = ringing ? withAlpha(base, 0.3) : C.overlay;
  const muted = ringing ? withAlpha(base, 0.65) : C.muted;
  const subtext = ringing ? withAlpha(base, 0.55) : C.subtext;
  const passedC = ringing ? withAlpha(base, 0.4) : C.muted;
  const now = new Date();
  const morning = windowIsMorning(now);
  const S = Math.min(width, height), cx = width / 2, cy = height / 2, R = S / 2 - 12;
  const P = (ang: number, r: number) => [cx + Math.sin(ang) * r, cy - Math.cos(ang) * r] as const;
  const line = (a: readonly number[], b: readonly number[], c: string, w: number) => `<path d="M${a[0]!.toFixed(2)} ${a[1]!.toFixed(2)}L${b[0]!.toFixed(2)} ${b[1]!.toFixed(2)}" stroke="${c}" stroke-width="${w}" fill="none"/>`;
  let svg = '';
  if (height > width + 1) svg += line([10, cy - S / 2 + 0.5], [width - 10, cy - S / 2 + 0.5], hair, 1) + line([10, cy + S / 2 + 0.5], [width - 10, cy + S / 2 + 0.5], hair, 1);
  for (let i = 0; i < 60; i++) {
    const ang = (i / 60) * Math.PI * 2;
    svg += i % 5 ? line(P(ang, R - 5), P(ang, R), hair, 1) : line(P(ang, R - 10), P(ang, R), ink, 2);
  }
  const min = now.getMinutes() + now.getSeconds() / 60;
  svg += line([cx, cy], P(((now.getHours() % 12) + min / 60) / 12 * Math.PI * 2, R * 0.52), ink, 3);
  svg += line([cx, cy], P((min / 60) * Math.PI * 2, R * 0.74), ink, 2);
  svg += `<rect x="${cx - 3}" y="${cy - 3}" width="6" height="6" fill="${ink}"/>`;
  const marks: { id: string; x: number; y: number; a: any; color: string }[] = [];
  const next = (OAlarm.sortedAlarms || []).find((x: any) => x && x.state !== 'dismissed' && inWindow(x, now));
  for (const a of OAlarm.alarms || []) {
    if (!a || !inWindow(a, now)) continue;
    const t = new Date(a.ring_at);
    const passed = a.state === 'dismissed' || (a.state === 'waiting' && t < now);
    let color: string = OAlarm.isPrayer(a) ? C.green : ink;
    if (a.state === 'ringing') color = ringing ? ink : C.red;
    else if (a.state === 'snoozed') color = subtext;
    if (passed) color = passedC;
    const isNext = next && a.id === next.id;
    const ang = (((t.getHours() % 12) + t.getMinutes() / 60) / 12) * Math.PI * 2;
    const hov = a.id === hoverId;
    const len = passed ? 8 : isNext ? 18 : 12;
    const w = passed ? 1 : isNext || hov || a.state === 'ringing' ? 2.5 : 1.5;
    svg += line(P(ang, R - len), P(ang, R), color, w);
    if (isNext) { const p = P(ang, R - len - 4); svg += `<rect x="${p[0] - 2}" y="${p[1] - 2}" width="4" height="4" fill="${color}"/>`; }
    const m = P(ang, R - len / 2);
    marks.push({ id: a.id, x: m[0], y: m[1], a, color });
  }
  const src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}">${svg}</svg>`)}`;
  const nr = R - 20;
  const num = (t: string, x: number, y: number) => (
    <View key={t} pointerEvents="none" style={{ position: 'absolute', left: x - 20, top: y - 10, width: 40, height: 20, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: ink, fontFamily: F.display, fontSize: 13 }}>{t}</Text>
    </View>
  );
  const small = (t: string, y: number) => (
    <View key={'s' + t} pointerEvents="none" style={{ position: 'absolute', left: cx - 60, top: y - 7, width: 120, height: 14, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: muted, fontFamily: F.mono, fontSize: 9 }}>{t}</Text>
    </View>
  );
  const hov = marks.find((k) => k.id === hoverId);
  let tip = null;
  if (hov) {
    const a = hov.a;
    const name = String(a.label || a.raw_when || 'alarm').toUpperCase();
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const rt = new Date(a.ring_at);
    const dd = Math.floor((new Date(rt.getFullYear(), rt.getMonth(), rt.getDate()).getTime() - day0) / 864e5);
    const meta = (OAlarm.isPrayer(a) ? 'PRAYER' : OAlarm.classOf(a).toUpperCase()) + ' · ' + String(a.state).toUpperCase() + (dd > 0 ? ' · +' + dd + 'D' : '');
    const bw = Math.max(name.length * 5.6, meta.length * 5, 60) + 22, bh = 52;
    let bx = hov.x > cx ? hov.x - 12 - bw : hov.x + 12;
    let by = hov.y > cy ? hov.y - 12 - bh : hov.y + 12;
    bx = Math.max(4, Math.min(width - bw - 4, bx));
    by = Math.max(4, Math.min(height - bh - 4, by));
    tip = (
      <View pointerEvents="none" style={{ position: 'absolute', left: bx, top: by, width: bw, height: bh, backgroundColor: C.base, borderWidth: 1, borderColor: C.text }}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, backgroundColor: hov.color }} />
        <Text style={{ position: 'absolute', left: 12, top: 7, color: muted, fontFamily: F.mono, fontSize: 9 }}>{name}</Text>
        <Text style={{ position: 'absolute', left: 12, top: 18, color: C.text, fontFamily: F.display, fontSize: 16 }}>{OAlarm.clockOf(a.ring_at)}</Text>
        <Text style={{ position: 'absolute', left: 12, top: 37, color: muted, fontFamily: F.mono, fontSize: 8 }}>{meta}</Text>
      </View>
    );
  }
  const hit = (x: number, y: number) => {
    let best: string | null = null, bd = 14;
    for (const k of marks) { const d = Math.hypot(k.x - x, k.y - y); if (d < bd) { bd = d; best = k.id; } }
    if (best !== hoverId) setHoverId(best);
  };
  return (
    <View
      style={{ width, height }}
      onLayout={(r) => { origin.current = { x: r.x, y: r.y }; }}
      onPointerMove={(e) => hit(e.x - origin.current.x, e.y - origin.current.y)}
      onHoverChange={(h) => { if (!h) setHoverId(null); }}
      onPointerDown={() => { if (hoverId) setOAlarm('selectedId', hoverId); }}
    >
      <Image src={src} width={width} height={height} />
      {num('12', cx, cy - nr)}{num('3', cx + nr, cy)}{num('6', cx, cy + nr)}{num('9', cx - nr, cy)}
      {small(OAlarm.clockOf(now), cy + R * 0.38)}{small(morning ? 'AM' : 'PM', cy + R * 0.5)}
      {tip}
    </View>
  );
}
