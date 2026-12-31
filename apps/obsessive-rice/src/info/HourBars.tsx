// infoBar/HourBars.qml: the day as 24 hour bars, columns (the InfoBar's default view,
// minutes top->bottom) or rows (limbo's week: 24 x days rows, oldest day on top).
// Pixel icons + icon-tiled fills, striped red waste, dim remaining plan, pink bleed,
// glowing running block, dashed prayer guides, her class lanes, habit ticks, and hover
// that lights the WHOLE block across hours with its detail card beside the pointer.
// Wheel / chips flip days. Focus (FocusView) covers the bars on single-day hosts.
// Not ported: the 140 ms glide of a day flip (the port lands on the new day at once),
// and asking the timeline service to load days beyond its loaded window.
import { limboKeys } from '../rice/limbo.ts';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, View, type LayoutRect } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, blockColor, prayerColor, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { Tip } from '../ui/Tip.tsx';
import { stripesSvg } from '../ui/svgfx.ts';
import { qtPixelImage, type QtPixels } from '../ui/qtimage.ts';
import { centred, pinned } from '../ui/qtgeom.ts';
import { iconsPath } from '../rice/env.ts';
import { timeline, blockClock } from '../rice/timeline.ts';
import { clock, prayer, type Workstation } from '../rice/services.ts';
import { Painter, Duration } from '../rice/painter.ts';
import { focusCan, focusFile, focusToggleView, Machine, sessionOf } from '../rice/focus.ts';
import { classesOn, isShown, offLabel, scheduleAvailable, scheduleChip, scheduleFile, scheduleShown, toggleShown } from '../rice/schedule.ts';
import { FocusView } from './FocusView.tsx';
import { AnkiBlockHover } from './AnkiBlockHover.tsx';

export { Painter, Duration };
const pixel = (n: string) => `${iconsPath}pixel/${n}.png`;
const tile = (n: string) => `${iconsPath}pixel/tile/${n}.png`;

const accentOf = (b: any) => (Painter.isWaste(b) ? '#d4102c' : blockColor(b.color));
const colourOf = (b: any) => (Painter.isWaste(b) ? (b.state === 'running' || b.ended_at == null ? '#9c0014' : '#7a0010') : blockColor(b.color));
function spansOf(b: any): [number, number, string][] {
  const actual = b.started_at != null ? b.actualMin : 0;
  if (Painter.isWaste(b)) return [[b.top, b.top + Math.max(actual, b.displayedMin || 0), 'waste']];
  if (b.escaped) return [[b.top, b.top + actual, 'esc']];
  if (b.started_at == null) return [[b.top, b.bottom, 'plan']];
  const plan = b.planMin != null ? b.planMin : b.planned_min > 0 ? b.planned_min : actual;
  const done = b.ended_at != null;
  const out: [number, number, string][] = [[b.top, b.top + Math.min(actual, plan), done ? 'done' : 'run']];
  if (actual > plan) out.push([b.top + plan, b.top + actual, done ? 'bleedDone' : 'bleed']);
  else if (!done && plan > actual) out.push([b.top + actual, Math.min(b.top + plan, b.bottom), 'remain']);
  return out;
}

// HeaderChip: a blocked chip still explains itself on hover (not `enabled`).
function Chip({ text, tip, active, allowed = true, onPress }: { text: string; tip: string; active?: boolean; allowed?: boolean; onPress?: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Tip text={tip}>
      <Pressable
        onPress={() => { if (allowed) onPress?.(); }}
        onHoverChange={setHov}
        style={{ minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 4, borderWidth: 1, borderColor: active ? C.red : C.overlay, backgroundColor: active ? withAlpha(C.red, 0.22) : hov ? C.overlay : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: allowed ? 1 : 0.35 }}
      >
        <T color={C.text} family={F.mono} size={11} weight="bold">{text}</T>
      </Pressable>
    </Tip>
  );
}

const LBL_H = 21; // odd, as LBL_HR
const LBL_HR = 11; // odd: the core centres the text line on a whole pixel
type Seg = { a: number; b: number; kind: string; colour: string; primary: boolean; label: string; block: any };

// A Qt smooth:false Image as whole device pixels, placed in a parent whose device origin is (ox, oy).
function QtImg({ p, ox, oy, opacity }: { p: QtPixels | null; ox: number; oy: number; opacity?: number }) {
  if (!p) return null;
  const lx = pinned(p.x - ox), ly = pinned(p.y - oy);
  return <Image src={p.src} width={p.w} height={p.h} fit="fill" style={{ position: 'absolute', left: lx.at, top: ly.at, width: p.w, height: p.h, opacity, transform: lx.shift || ly.shift ? { translateX: lx.shift, translateY: ly.shift } : undefined }} />;
}

// (ox, oy): the segment's device origin (Qt's fractional position).
const Segment = memo(function Segment({ s, along, thick, vertical, hot, ox, oy }: { s: Seg; along: number; thick: number; vertical: boolean; hot: boolean; ox: number; oy: number }) {
  const k = s.kind;
  const blk = s.block;
  const isWaste = k === 'waste', isEsc = k === 'esc';
  const live = Painter.isActive(blk);
  const a0 = Math.round((s.a / 60) * along);
  const len = Math.max(1, Math.round((s.b / 60) * along) - a0 - 1);
  const W = vertical ? thick : len, H = vertical ? len : thick;
  const bg = isWaste ? s.colour : isEsc ? withAlpha(C.playhead, 0.24) : k === 'bleed' || k === 'bleedDone' ? C.playhead : s.colour;
  const bgOp = isWaste || isEsc || k === 'run' || k === 'bleed' ? 1 : k === 'remain' ? 0.28 : k === 'plan' ? 0.06 : 0.3;
  const m = Math.min(len - 2, thick - 4);
  const iconSz = !s.primary || isEsc ? 0 : m >= 24 ? 24 : m >= 16 ? 16 : m >= 12 ? 12 : 0;
  const off = iconSz > 0 ? iconSz + 6 : 3;
  const boxLen = len - off - 3;
  const showLabel = s.primary && boxLen >= 24 && thick >= 10;
  // Qt centres the label item on (thick / 2, off + boxLen / 2) and rotates it about that point
  const lblX = centred(thick / 2, boxLen), lblY = centred(off + boxLen / 2, LBL_H), lblR = centred(thick / 2, LBL_HR);
  const icon = Painter.iconFor(blk);
  const sx = ox + (vertical ? 0 : a0), sy = oy + (vertical ? a0 : 0);
  const tilePx = !isWaste && !isEsc && k !== 'remain' && len >= 6 ? qtPixelImage(tile(icon), sx, sy, W, H, { tile: true, ox: Math.trunc((W - 40) / 2), oy: Math.trunc((H - 40) / 2) }) : null;
  const iconPx = iconSz > 0 ? qtPixelImage(pixel(icon), sx + (vertical ? (W - iconSz) / 2 : 3), sy + (vertical ? 3 : (H - iconSz) / 2), iconSz, iconSz, { source: 32 }) : null;
  const fill = { position: 'absolute', left: 0, top: 0, width: W, height: H } as const;
  const labelColor = isWaste ? '#ffd9dd' : isEsc ? C.red : k === 'run' || k === 'bleed' ? C.base : s.colour;
  const fs = Math.min(11, Math.max(7, thick - 4));
  return (
    <View style={{ position: 'absolute', left: vertical ? 0 : a0, top: vertical ? a0 : 0, width: W, height: H, overflow: 'hidden' }}>
      <View style={{ ...fill, borderRadius: 2, backgroundColor: bg, opacity: bgOp }} />
      <QtImg p={tilePx} ox={sx} oy={sy} opacity={k === 'run' || k === 'bleed' ? 0.26 : k === 'plan' ? 0.12 : 0.16} />
      {isWaste || isEsc ? (
        <Image src={stripesSvg(W, H, isWaste ? (live || blk.ended_at == null ? '#d4102c' : '#b0001e') : withAlpha(C.playhead, 0.68), isWaste ? 14 : 8, isWaste ? 5 : 1, a0, vertical)} width={W} height={H} fit="fill" style={fill} />
      ) : null}
      {k === 'plan' ? <View style={{ ...fill, borderRadius: 2, borderWidth: 1, borderColor: s.colour, opacity: 0.55 }} /> : null}
      {live && !isWaste && k !== 'remain' ? <View style={{ ...fill, borderRadius: 3, borderWidth: 1, borderColor: s.colour, opacity: 0.28 }} /> : null}
      {(live && !isWaste && k !== 'remain') || isWaste ? (
        <View style={{ ...fill, borderRadius: 2, borderWidth: isWaste ? (blk.ended_at == null ? 2 : 1) : 1.5, borderColor: isWaste ? (blk.ended_at == null ? '#ff3b4f' : '#3d0008') : s.colour }} />
      ) : null}
      {/* hover: the whole block lights up, in every hour it spans */}
      {hot ? <View style={{ ...fill, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1.5, borderColor: C.text }} /> : null}
      <QtImg p={iconPx} ox={sx} oy={sy} opacity={k === 'done' || k === 'bleedDone' ? 0.75 : 1} />
      {showLabel ? (
        vertical ? (
          // Qt rotates the label box about its centre (thick / 2, off + boxLen / 2), fractional.
          // Lay it out on whole pixels and move the centre there with a translate.
          <View style={{ position: 'absolute', width: boxLen, height: LBL_H, left: lblX.at, top: lblY.at, justifyContent: 'center', transform: { translateX: lblX.shift, translateY: lblY.shift, rotateDeg: -90 } }}>
            <T color={labelColor} family={F.mono} size={fs} weight="bold" lines={1} aa="gray" style={{ textAlign: 'right', width: boxLen }}>{s.label}</T>
          </View>
        ) : (
          <View style={{ position: 'absolute', width: boxLen, height: LBL_HR, left: off, top: lblR.at, justifyContent: 'center', transform: { translateY: lblR.shift } }}>
            <T color={labelColor} family={F.mono} size={fs} weight="bold" lines={1} aa="subpixel">{s.label}</T>
          </View>
        )
      ) : null}
    </View>
  );
});

// 2px dash / 4px gap guide line (prayer times), 1px thick, along the bar.
function DashLine({ length, vertical, colour, opacity }: { length: number; vertical: boolean; colour: string; opacity: number }) {
  const dashes: number[] = [];
  for (let x = 0; x < length; x += 6) dashes.push(x);
  return (
    <>
      {dashes.map((x) => (
        <View key={x} style={{ position: 'absolute', left: vertical ? x : 1, top: vertical ? 1 : x, width: vertical ? Math.min(2, length - x) : 1, height: vertical ? 1 : Math.min(2, length - x), backgroundColor: colour, opacity }} />
      ))}
    </>
  );
}

type Tip = { kind: '' | 'block' | 'text' | 'her'; x: number; y: number; text: string; accent: string; block: any | null };

export function HourBars({ width, height, vertical = true, days = 1, live = true, workstation = null, showHabitMarks = false, habitEvents = [], todayOffsetMins = 0 }: { width: number; height: number; vertical?: boolean; days?: number; live?: boolean; workstation?: Workstation | null; showHabitMarks?: boolean; habitEvents?: any[]; todayOffsetMins?: number }) {
  const tl = useStore(timeline);
  const prayers = useStore(prayer, (p) => p.prayers);
  const byDay = useStore(prayer, (p) => p.byDay);
  useStore(scheduleFile, (s) => s.data);
  useStore(scheduleShown, (s) => s.shown);
  const fsState = useStore(focusFile, (s) => sessionOf(s.data).state);
  const hyperFocus = days === 1 && Machine.isFocusView(fsState);
  const nowMins = tl.nowMins;
  const todayMins = Math.floor(nowMins / 1440) * 1440;
  const firstDayMins = Math.floor(tl.rangeStartMins / 1440) * 1440;
  const lastDayMins = Math.floor((tl.rangeEndMins - 1) / 1440) * 1440;
  const [dayMinsState, setDayMins] = useState<number | null>(null); // null = follow today
  const dayMins = dayMinsState ?? todayMins - (days - 1) * 1440;
  const windowLastDayMins = dayMins + (days - 1) * 1440;
  const showsToday = todayMins >= dayMins && todayMins <= windowLastDayMins;
  const hourCount = 24 * days;
  const headerH = 24;
  const dayStripW = days > 1 ? 16 : 0;
  const hourW = 36 + dayStripW;
  const dayGap = 10;
  const rowH = Math.max(days > 1 ? 4 : 8, (height - headerH - (days - 1) * dayGap) / hourCount);
  const rowY = (i: number) => i * rowH + Math.floor(i / 24) * dayGap;
  const barW = Math.max(10, width - hourW - 10);
  const labelH = 14, railH = 12;
  const colW = Math.max(6, (width - 8) / 24);
  const bodyH = height - headerH;
  const colH = bodyH - 4;
  const along = vertical ? colH - labelH - railH : barW;
  const thick = vertical ? Math.max(4, colW - 2) : Math.max(4, rowH - 2);
  const herLane = Math.max(2, Math.round(thick * 0.24));
  const view = { now: nowMins, nowMs: tl.anchorMs + nowMins * 60000, clock: blockClock, anchorMs: tl.anchorMs };
  const blocks = tl.timelineBlocks || [];
  const laid = useMemo(() => Painter.layout(blocks, view), [blocks, nowMins]);
  const rows = useMemo(() => {
    const out: Seg[][] = Array.from({ length: hourCount }, () => []);
    const d0 = dayMins, d1 = d0 + 1440 * days;
    for (const b of laid) {
      if (b.top == null || b.bottom <= d0 || b.top >= d1) continue;
      const colour = colourOf(b);
      const mine: [number, Seg][] = [];
      for (const [s0, s1, kind] of spansOf(b)) {
        const s = Math.max(s0, d0), e = Math.min(s1, d1);
        if (e <= s) continue;
        for (let h = Math.floor((s - d0) / 60); h < hourCount && d0 + h * 60 < e; h++) {
          const hs = d0 + h * 60;
          const a = Math.max(s, hs) - hs, z = Math.min(e, hs + 60) - hs;
          if (z <= a) continue;
          const seg = { a, b: z, kind, colour, primary: false, label: b.label || b.kind || '', block: b };
          out[h]!.push(seg);
          mine.push([h, seg]);
        }
      }
      const best: Record<number, Seg> = {};
      for (const [h, seg] of mine) if (best[h] === undefined || seg.b - seg.a > best[h]!.b - best[h]!.a) best[h] = seg;
      for (const h in best) best[h]!.primary = true;
    }
    return out;
  }, [laid, dayMins, days]);
  const dateOfDay = (mins: number) => new Date(tl.anchorMs + (mins + 720) * 60000);
  const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // markers on past/future days too, at that date's times; today keeps is_passed
  const marks: { key: string; time: string; passed: boolean; h: number; min: number; colour: string }[] = [];
  for (let d = 0; d < days; d++) {
    const dayStart = dayMins + d * 1440;
    const isToday = dayStart === todayMins;
    const list: any[] = isToday && prayers.length ? prayers : byDay[isoOf(dateOfDay(dayStart))] || [];
    for (const p of list) {
      const m = Painter.parseHHMM(p.time);
      if (m == null) continue;
      const rel = d * 1440 + m;
      marks.push({ key: p.key, time: p.time, passed: isToday ? !!p.is_passed : dayStart < todayMins, h: Math.floor(rel / 60), min: rel % 60, colour: prayerColor(p.key) });
    }
  }
  const habits: { h: number; min: number; label: string }[] = [];
  if (showHabitMarks) for (const e of habitEvents) {
    if (e.mins == null) continue;
    const rel = e.mins + todayOffsetMins - dayMins;
    if (rel < 0 || rel >= 1440 * days) continue;
    habits.push({ h: Math.floor(rel / 60), min: rel % 60, label: String(e.label || 'generic') });
  }
  const herOn = isShown() && scheduleAvailable();
  const herRows: { a: number; b: number; cls: any }[][] = Array.from({ length: hourCount }, () => []);
  if (herOn) for (let d = 0; d < days; d++) for (const c of classesOn(dateOfDay(dayMins + d * 1440))) {
    for (let h = Math.floor(c.from / 60); h < 24 && h * 60 < c.to; h++) {
      const a = Math.max(c.from, h * 60) - h * 60, z = Math.min(c.to, h * 60 + 60) - h * 60;
      if (z > a) herRows[d * 24 + h]!.push({ a, b: z, cls: c });
    }
  }
  // One line per bidi direction; \u200E keeps the digits after an Arabic name LTR.
  const herTip = (c: any) => c.short + (c.name !== c.short ? '  ' + c.name : '') + '\n\u200E' + [c.herFrom + '–' + c.herTo, c.type, c.section ? 'sec ' + c.section : ''].filter((s) => s).join(' · ') + (c.room ? '\n' + c.room : '');
  const herNow = (() => {
    if (!herOn) return '';
    const today = dateOfDay(todayMins);
    const off = offLabel(today);
    const list = classesOn(today);
    const m = nowMins - todayMins;
    const cur = list.find((c) => m >= c.from && m < c.to);
    if (cur) return cur.short + ' →' + Painter.fmt(todayMins + cur.to);
    const next = list.filter((c) => c.from > m).sort((x, y) => x.from - y.from)[0];
    if (next) return next.short + ' ' + Painter.fmt(todayMins + next.from);
    return off ? off : list.length ? 'done' : 'free';
  })();

  const running = blocks.find((b: any) => Painter.isActive(b) && b.kind !== 'waste' && b.kind !== 'sleep') ?? null;
  const anyActive = Painter.hasRunningBlock(blocks);
  const labelOf = (b: any) => Painter.labelFor(b, anyActive, view);
  const lab = running ? labelOf(running) : null;

  // ---- day flips ----
  const goToday = () => { setDayMins(null); clear(); };
  const stepDay = (dir: number, n = 1) => {
    const next = dayMins + dir * n * 1440;
    if (next < firstDayMins || next + (days - 1) * 1440 > Math.max(lastDayMins, todayMins)) return;
    setDayMins(next === todayMins - (days - 1) * 1440 ? null : next);
    clear();
  };
  const notch = useRef({ acc: 0, t: 0 });
  // ---- hover ----
  const [tip, setTip] = useState<Tip>({ kind: '', x: 0, y: 0, text: '', accent: C.overlay, block: null });
  const [hover, setHover] = useState({ id: '', hour: -1, min: 0 });
  const clear = () => { setHover({ id: '', hour: -1, min: 0 }); setTip((t) => (t.kind ? { ...t, kind: '', block: null, text: '' } : t)); };
  const [rect, setRect] = useState<LayoutRect | null>(null);
  const onMove = (ex: number, ey: number) => {
    if (!rect || hyperFocus) return;
    const x = ex - rect.x, y = ey - rect.y - headerH;
    let i = -1, mAlong = 0, across = 0;
    if (vertical) {
      i = Math.floor((x - 4) / colW);
      const ty = y - labelH - railH;
      if (i < 0 || i >= 24 || y < 0) return void clear();
      // prayer icon under the hour number
      if (ty < 0) {
        const p = marks.find((pm) => pm.h === i && y >= labelH - 2 && y <= labelH + 14 && Math.abs(x - (4 + i * colW + colW / 2)) <= 8);
        if (p) { setHover({ id: '', hour: i, min: 0 }); setTip({ kind: 'text', x, y: y + headerH, text: p.key.charAt(0).toUpperCase() + p.key.slice(1) + '  ' + p.time, accent: p.colour, block: null }); return; }
        return void clear();
      }
      if (ty >= along) return void clear();
      mAlong = ty; across = x - (4 + i * colW + 1);
    } else {
      let r = -1;
      for (let k = 0; k < hourCount; k++) if (y >= rowY(k) && y < rowY(k) + rowH) { r = k; break; }
      if (r < 0) return void clear();
      i = r;
      if (x < hourW + 4) {
        const p = marks.find((pm) => pm.h === i && Math.abs(x - (dayStripW + 8)) <= 8);
        if (p) { setHover({ id: '', hour: i, min: 0 }); setTip({ kind: 'text', x, y: y + headerH, text: p.key.charAt(0).toUpperCase() + p.key.slice(1) + '  ' + p.time, accent: p.colour, block: null }); return; }
        return void clear();
      }
      mAlong = x - hourW - 4; across = y - rowY(i) - 1;
      if (mAlong > along) return void clear();
    }
    const min = (mAlong / along) * 60;
    const hit = rows[i]!.find((s) => min >= s.a && min < s.b);
    const habit = habits.filter((h) => h.h === i).find((h) => (Math.abs(h.min - min) / 60) * along <= 4);
    const her = across >= thick - herLane - 2 ? herRows[i]!.find((s) => min >= s.a && min < s.b) : null;
    const tx = x, ty = y + headerH;
    if (her) { setHover({ id: '', hour: i, min }); setTip({ kind: 'her', x: tx, y: ty, text: herTip(her.cls), accent: her.cls.colour, block: null }); }
    else if (habit) { setHover({ id: '', hour: i, min }); setTip({ kind: 'text', x: tx, y: ty, text: 'slip  ' + habit.label, accent: C.red, block: null }); }
    else if (hit) { setHover({ id: hit.block.id, hour: i, min }); setTip((t) => ({ kind: 'block', x: tx, y: ty, text: '', accent: t.accent, block: t.block && t.block.id === hit.block.id ? t.block : hit.block })); }
    else { setHover({ id: '', hour: i, min }); setTip({ kind: 'text', x: tx, y: ty, text: Painter.fmt(dayMins + i * 60 + Math.floor(min)), accent: C.overlay, block: null }); }
  };
  useEffect(() => { if (hyperFocus) clear(); }, [hyperFocus]);

  const tipLabel = tip.kind === 'block' && tip.block ? labelOf(tip.block) : null;
  const dayLabel = days > 1
    ? Painter.dayLabel({ anchorMs: tl.anchorMs }, dayMins).replace(/ \w+$/, '') + ' – ' + Painter.dayLabel({ anchorMs: tl.anchorMs }, windowLastDayMins)
    : Painter.dayLabel({ anchorMs: tl.anchorMs }, dayMins);

  return (
    <View
      onLayout={setRect}
      onHoverChange={(h) => { if (!h) clear(); }}
      onPointerMove={(e) => onMove(e.x, e.y)}
      onWheel={(e) => {
        if (hyperFocus || limboKeys.ctrl) return; // limbo: ctrl+wheel is the tab cycler's
        // one day per wheel notch (15 units); a pause drops the leftover
        const n = notch.current, now = Date.now();
        if (now - n.t > 400) n.acc = 0;
        n.t = now;
        n.acc += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        const steps = Math.trunc(n.acc / 15);
        if (steps) { n.acc -= steps * 15; stepDay(steps > 0 ? 1 : -1, Math.abs(steps)); }
      }}
      style={{ width, height, backgroundColor: C.surface, overflow: 'hidden' }}
    >
      {/* header: ‹ day › · today · NOW · running chip ... schedule · focus. A QML Row: its
          texts sit at fractional x after the fractional date width (qtPos). */}
      <View style={{ position: 'absolute', left: 6, right: 6, top: 0, height: headerH, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <Chip text="‹" tip={days > 1 ? 'Previous week' : 'Previous day'} onPress={() => stepDay(-1, days)} />
          <Tip text="Shown day. Click to jump back to today">
            <Pressable onPress={goToday}>
              <T color={days === 1 && dayMins === todayMins ? C.green : C.text} family={F.mono} size={11} weight="bold" qtPos>{dayLabel}</T>
            </Pressable>
          </Tip>
          <Chip text="›" tip={days > 1 ? 'Next week' : 'Next day'} allowed={windowLastDayMins < lastDayMins} onPress={() => stepDay(1, days)} />
          {(days > 1 ? windowLastDayMins !== todayMins : dayMins !== todayMins) ? <Chip text="today" tip="Jump back to today" onPress={goToday} /> : null}
          {showsToday ? <T color={C.playhead} family={F.mono} size={10} weight="bold" qtPos>{`NOW ${Painter.fmt(nowMins)}${tl.nowTag ? ' · ' + tl.nowTag : ''}`}</T> : null}
        </View>
        {running && lab && !hyperFocus ? (
          <View style={{ marginLeft: 10, flexShrink: 1, overflow: 'hidden', marginRight: 8 }}>
            <Tip text="Running block and the time left in it">
              <RunChip lab={lab} running={running} live={live} />
            </Tip>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {days === 1 || scheduleAvailable() ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {scheduleAvailable() && !hyperFocus ? <Chip text={herOn ? scheduleChip() + ' ' + herNow : scheduleChip()} active={herOn} tip={herOn ? 'Hide the shared schedule overlay' : 'Show the shared schedule overlay on the hours'} onPress={toggleShown} /> : null}
            {days === 1 ? (
              <Chip
                text="◎ focus"
                active={hyperFocus}
                // a main-focus run ends only as done / failed: the chip can't close it
                allowed={focusCan(hyperFocus ? 'FOCUS_OFF' : 'FOCUS_ON')}
                tip={fsState === 'running' ? 'A main-focus run is going: end it with ✓ done or ✗ fail first' : hyperFocus ? 'Leave focus: back to the full day' : 'Focus: show only the current block and its tasks, right here'}
                onPress={focusToggleView}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {/* body */}
      <View style={{ position: 'absolute', left: 0, top: headerH, width, height: bodyH, overflow: 'hidden' }}>
        {/* day strips (multi-day rows): rotated day name down the left, rule between days */}
        {!vertical ? Array.from({ length: days }, (_, d) => {
          const mins = dayMins + d * 1440;
          const isToday = mins === todayMins;
          const bandH = 24 * rowH;
          return (
            <View key={'band' + d} style={{ position: 'absolute', left: 0, top: rowY(d * 24), width, height: bandH }}>
              {d > 0 ? <View style={{ position: 'absolute', left: 0, top: -dayGap / 2 - 1, width, height: 2, backgroundColor: C.subtext, opacity: 0.6 }} /> : null}
              {dayStripW > 0 ? (
                <View style={{ position: 'absolute', width: bandH, height: dayStripW, left: (dayStripW - bandH) / 2 + 1, top: (bandH - dayStripW) / 2, alignItems: 'center', justifyContent: 'center', transform: { rotateDeg: -90 } }}>
                  <T color={isToday ? C.green : C.subtext} family={F.mono} size={10} weight={isToday ? 'bold' : 'normal'}>{Painter.dayLabel({ anchorMs: tl.anchorMs }, mins)}</T>
                </View>
              ) : null}
            </View>
          );
        }) : null}
        {rows.map((segs, i) => {
          const hourOfDay = i % 24;
          const hourStart = dayMins + i * 60;
          const isNow = nowMins >= hourStart && nowMins < hourStart + 60;
          const future = hourStart >= nowMins;
          const hot = hover.hour === i;
          const here = marks.filter((p) => p.h === i);
          const hab = habits.filter((p) => p.h === i);
          const rx = vertical ? 4 + i * colW : 0, ry = vertical ? 0 : rowY(i);
          const rw = vertical ? colW : width, rh = vertical ? colH : rowH;
          const px = pinned(rx), py = pinned(ry);
          const tx = vertical ? 1 : hourW + 4, ty = vertical ? labelH + railH : 1;
          const tw = vertical ? thick : barW, th = vertical ? along : thick;
          const showNum = vertical || rowH >= 11 || hourOfDay % 3 === 0 || isNow || hot;
          const numSize = vertical ? Math.min(10, Math.max(7, colW / 2.4)) : Math.min(10, Math.max(7, rowH - 3));
          const at = (min: number) => Math.round((min / 60) * along);
          const line = (pos: number, thickness: number, color: string, opacity = 1, key?: string) => (
            <View key={key} style={{ position: 'absolute', left: vertical ? 0 : pos, top: vertical ? pos : 0, width: vertical ? tw : thickness, height: vertical ? thickness : th, backgroundColor: color, opacity }} />
          );
          return (
            // Qt keeps the column's fractional x (4 + i * colW): its antialiased edges and
            // filtered tiles straddle pixels, where a rounded left would snap them.
            <View key={i} style={{ position: 'absolute', left: px.at, top: py.at, width: rw, height: rh, transform: px.shift || py.shift ? { translateX: px.shift, translateY: py.shift } : undefined }}>
              {showNum ? (
                <View style={vertical ? { position: 'absolute', left: 0, top: 0, width: colW, height: labelH, alignItems: 'center', justifyContent: 'center' } : { position: 'absolute', left: hourW - 22, top: 0, width: 22, height: rowH, alignItems: 'flex-end', justifyContent: 'center' }}>
                  <T color={isNow ? C.green : hot ? C.text : C.muted} family={F.mono} size={numSize} weight={hot || isNow ? 'bold' : 'normal'} aa="subpixel">{(hourOfDay < 10 ? '0' : '') + hourOfDay}</T>
                </View>
              ) : null}
              {here.map((p) => (
                <Image key={p.key} src={`${iconsPath}prayer/${p.key}.svg`} width={12} height={12} style={{ position: 'absolute', left: vertical ? (colW - 12) / 2 : dayStripW + 2, top: vertical ? labelH : (rowH - 12) / 2, opacity: p.passed ? 0.5 : 1 }} />
              ))}
              <View style={{ position: 'absolute', left: tx, top: ty, width: tw, height: th, overflow: 'hidden' }}>
                <View style={{ position: 'absolute', left: 0, top: 0, width: tw, height: th, borderRadius: 2, backgroundColor: hot ? C.overlay : C.base, opacity: future ? 0.55 : 1, borderWidth: isNow ? 1 : 0, borderColor: C.green }} />
                {[0, 1, 2].map((k) => line(Math.round((along * (k + 1)) / 4), 1, C.overlay, k === 1 ? 0.9 : 0.5, 'q' + k))}
                {here.map((p) => (
                  <View key={'d' + p.key} style={{ position: 'absolute', left: vertical ? 0 : at(p.min), top: vertical ? at(p.min) : 0, width: vertical ? tw : 3, height: vertical ? 3 : th }}>
                    <DashLine length={vertical ? tw : th} vertical={vertical} colour={p.colour} opacity={p.passed ? 0.3 : 0.7} />
                  </View>
                ))}
                {segs.map((s, k) => <Segment key={`${s.block.id}:${k}`} s={s} along={along} thick={thick} vertical={vertical} hot={!!hover.id && hover.id === s.block.id} ox={rx + tx} oy={headerH + ry + ty} />)}
                {herRows[i]!.map((h, k) => {
                  const a0 = at(h.a), len = Math.max(1, at(h.b) - a0);
                  const hotHer = tip.kind === 'her' && hover.hour === i && tip.text === herTip(h.cls);
                  return <View key={'her' + k} style={{ position: 'absolute', left: vertical ? tw - herLane : a0, top: vertical ? a0 : th - herLane, width: vertical ? herLane : len, height: vertical ? len : herLane, backgroundColor: h.cls.colour, borderWidth: hotHer ? 1 : 0, borderColor: C.text }} />;
                })}
                {hab.map((h, k) => line(at(h.min), 1, C.red, 1, 'hab' + k))}
                {hot && tip.kind !== 'text' && tip.kind !== 'her' ? line(at(hover.min), 1, C.text, 0.45, 'hair') : null}
                {isNow ? line(at(nowMins - hourStart) - 2, 6, C.playhead, 0.28, 'halo') : null}
                {isNow ? line(at(nowMins - hourStart), 2, C.playhead, 1, 'now') : null}
              </View>
            </View>
          );
        })}
        {/* columns: Qt renders a buffer day each side (slide.x = -bandH, bandH = width) with a
            2px rule centred in each 8px day gap; their edges peek in at x = -1 and width - 1 */}
        {vertical ? [-1, width - 1].map((x) => (
          <View key={'gap' + x} style={{ position: 'absolute', left: x, top: 0, width: 2, height: bodyH - 4, backgroundColor: C.subtext, opacity: 0.6 }} />
        )) : null}
      </View>
      {/* hover popover: same card as the canvas (icon + name + length + meta), or plain text */}
      {tip.kind && (tip.kind !== 'block' || tipLabel) ? <HoverCard tip={tip} lab={tipLabel} width={width} height={height} live={live} /> : null}
      {/* focus: covers the hour bars under the header, same size */}
      {hyperFocus ? (
        <View style={{ position: 'absolute', left: 0, top: headerH, width, height: bodyH }}>
          <FocusView width={width} height={bodyH} workstation={workstation} live={live} />
        </View>
      ) : null}
    </View>
  );
}

function HoverCard({ tip, lab, width, height, live }: { tip: Tip; lab: any; width: number; height: number; live: boolean }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const nowMs = useStore(clock, (s) => (tip.kind === 'block' && lab && lab.startMs != null && live ? s.now.getTime() : 0));
  const accent = tip.kind === 'block' && tip.block ? accentOf(tip.block) : tip.accent;
  const x = Math.max(4, Math.min(width - size.w - 4, tip.x + 14 + size.w <= width - 4 ? tip.x + 14 : tip.x - 14 - size.w));
  const y = Math.max(4, Math.min(height - size.h - 4, tip.y + 14));
  const dur = !lab ? '' : lab.startMs != null && live ? Painter.liveDur(blockClock(lab.clockView, nowMs || Date.now()).spentMs, lab.plannedMin) : lab.dur;
  const anki = tip.kind === 'block' && !!tip.block?.achievements?.anki;
  const running = !!(tip.block && tip.block.started_at != null && tip.block.ended_at == null && !tip.block.escaped);
  const cardW = Math.min(360, Math.max(220, width - 24));
  return (
    <View
      pointerEvents="none"
      onLayout={(r) => { const w = Math.round(r.width), h = Math.round(r.height); if (w !== size.w || h !== size.h) setSize({ w, h }); }}
      style={anki
        ? { position: 'absolute', left: x, top: y, width: cardW, borderRadius: 6, backgroundColor: C.base, borderWidth: 1, borderColor: accent, padding: 10 }
        : { position: 'absolute', left: x, top: y, maxWidth: width - 8, borderRadius: 6, backgroundColor: C.base, borderWidth: 1, borderColor: accent, paddingLeft: 10, paddingRight: 10, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      {anki ? <AnkiBlockHover block={tip.block} isRunning={running} width={cardW - 20} /> : (
        <>
          {tip.kind === 'block' && lab ? <Image src={pixel(lab.icon)} width={24} height={24} /> : null}
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <T color={C.text} family={F.mono} size={12} weight="bold">{tip.kind === 'block' ? (lab ? lab.label : '') : tip.text}</T>
              {tip.kind === 'block' ? <T color={accent} family={F.mono} size={12} weight={900}>{dur}</T> : null}
            </View>
            {tip.kind === 'block' && lab?.meta ? <T color={C.subtext} family={F.mono} size={11}>{lab.meta}</T> : null}
          </View>
        </>
      )}
    </View>
  );
}

// the running block's remaining time stays big and visible: icon, name, MM:SS left,
// flipping to +MM:SS in the bleed colour once over plan.
function RunChip({ lab, running, live }: { lab: any; running: any; live: boolean }) {
  useStore(clock, (s) => (live ? s.now.getTime() : 0));
  const clk = lab.clockView && live ? blockClock(lab.clockView, Date.now()) : null;
  const over = !!clk && clk.overMs > 0;
  const leftSec = clk ? (clk.leftMs - clk.overMs) / 1000 : 0;
  return (
    <View style={{ height: 18, paddingHorizontal: 5, borderRadius: 4, borderWidth: 1, borderColor: over ? C.playhead : accentOf(running), backgroundColor: C.base, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {/* no rounded clip: Qt's clip is the plain rectangle, and Cairo draws text gray inside a rounded one */}
      <Image src={pixel(lab.icon)} width={12} height={12} />
      <T color={C.text} family={F.mono} size={10} weight="bold" lines={1} aa="subpixel">{lab.label}</T>
      <T color={over ? C.playhead : accentOf(running)} family={F.mono} size={11} weight={900} aa="subpixel">
        {clk ? (over ? '+' : '') + Duration.mmss(Math.abs(leftSec) + (over ? 0 : 0.999)) : lab.dur}
      </T>
    </View>
  );
}
