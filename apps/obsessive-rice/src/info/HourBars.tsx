// HourBars.qml in "hourCols" mode (the InfoBar's default day view): 24 hour columns,
// blocks stacked down each column, pixel icons and rotated labels, waste striped red.
// Hover tooltips, day scrolling (wheel / chips) and the schedule overlay are not ported.
import { memo, useMemo } from 'react';
import { Image, Pressable, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, blockColor, prayerColor, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { stripesSvg, tileSvg } from '../ui/svgfx.ts';
import { iconsPath, shellPath, statePath } from '../rice/env.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { timeline, blockClock } from '../rice/timeline.ts';
import { clock, prayer } from '../rice/services.ts';
import { jsonFile } from '../rice/stores.ts';
import { join } from 'node:path';

export const Painter = loadQmlJs<any>(`${shellPath}/modules/infoBar/timeline/painter.js`);
const Duration = loadQmlJs<any>(`${shellPath}/modules/common/duration.js`);
const scheduleOverlay = jsonFile(join(statePath, 'schedule-overlay.json'), { week: null as any, chip: '' });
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

function Chip({ text, active, allowed = true, onPress }: { text: string; active?: boolean; allowed?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 4, borderWidth: 1, borderColor: active ? C.red : C.overlay, backgroundColor: active ? withAlpha(C.red, 0.22) : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: allowed ? 1 : 0.35 }}
      hoverClassName="bg-[#313244]"
    >
      <T color={C.text} family={F.mono} size={11} weight="bold">{text}</T>
    </Pressable>
  );
}

type Seg = { a: number; b: number; kind: string; colour: string; primary: boolean; label: string; block: any };

const Segment = memo(function Segment({ s, along, thick }: { s: Seg; along: number; thick: number }) {
  const k = s.kind;
  const blk = s.block;
  const isWaste = k === 'waste', isEsc = k === 'esc';
  const live = Painter.isActive(blk);
  const a0 = Math.round((s.a / 60) * along);
  const len = Math.max(1, Math.round((s.b / 60) * along) - a0 - 1);
  const bg = isWaste ? s.colour : isEsc ? withAlpha(C.playhead, 0.24) : k === 'bleed' || k === 'bleedDone' ? C.playhead : s.colour;
  const bgOp = isWaste || isEsc || k === 'run' || k === 'bleed' ? 1 : k === 'remain' ? 0.28 : k === 'plan' ? 0.06 : 0.3;
  const m = Math.min(len - 2, thick - 4);
  const iconSz = !s.primary || isEsc ? 0 : m >= 24 ? 24 : m >= 16 ? 16 : m >= 12 ? 12 : 0;
  const off = iconSz > 0 ? iconSz + 6 : 3;
  const boxLen = len - off - 3;
  const showLabel = s.primary && boxLen >= 24 && thick >= 10;
  const icon = Painter.iconFor(blk);
  const tileUrl = !isWaste && !isEsc && k !== 'remain' && len >= 6 ? tileSvg(tile(icon), thick, len) : null;
  return (
    <View style={{ position: 'absolute', left: 0, top: a0, width: thick, height: len, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: thick, height: len, borderRadius: 2, backgroundColor: bg, opacity: bgOp }} />
      {tileUrl ? <Image src={tileUrl} width={thick} height={len} fit="fill" style={{ position: 'absolute', left: 0, top: 0, opacity: k === 'run' || k === 'bleed' ? 0.26 : k === 'plan' ? 0.12 : 0.16 }} /> : null}
      {isWaste || isEsc ? (
        <Image
          src={stripesSvg(thick, len, isWaste ? (live || blk.ended_at == null ? '#d4102c' : '#b0001e') : withAlpha(C.playhead, 0.68), isWaste ? 14 : 8, isWaste ? 5 : 1, a0)}
          width={thick}
          height={len}
          fit="fill"
          style={{ position: 'absolute', left: 0, top: 0 }}
        />
      ) : null}
      {k === 'plan' ? <View style={{ position: 'absolute', left: 0, top: 0, width: thick, height: len, borderRadius: 2, borderWidth: 1, borderColor: s.colour, opacity: 0.55 }} /> : null}
      {(live && !isWaste && k !== 'remain') || isWaste ? (
        <View style={{ position: 'absolute', left: 0, top: 0, width: thick, height: len, borderRadius: 2, borderWidth: isWaste ? (blk.ended_at == null ? 2 : 1) : 1.5, borderColor: isWaste ? (blk.ended_at == null ? '#ff3b4f' : '#3d0008') : s.colour }} />
      ) : null}
      {iconSz > 0 ? (
        <Image src={pixel(icon)} width={iconSz} height={iconSz} style={{ position: 'absolute', left: (thick - iconSz) / 2, top: 3, opacity: k === 'done' || k === 'bleedDone' ? 0.75 : 1 }} />
      ) : null}
      {showLabel ? (
        <View style={{ position: 'absolute', width: boxLen, height: thick, left: thick / 2 - boxLen / 2, top: off + boxLen / 2 - thick / 2, justifyContent: 'center', transform: { rotateDeg: -90 } }}>
          <T
            color={isWaste ? '#ffd9dd' : isEsc ? C.red : k === 'run' || k === 'bleed' ? C.base : s.colour}
            family={F.mono}
            size={Math.min(11, Math.max(7, thick - 4))}
            weight="bold"
            lines={1}
            style={{ textAlign: 'right', width: boxLen }}
          >
            {s.label}
          </T>
        </View>
      ) : null}
    </View>
  );
});

export function HourBars({ width, height }: { width: number; height: number }) {
  const tl = useStore(timeline);
  const prayers = useStore(prayer, (p) => p.prayers);
  const sched = useStore(scheduleOverlay, (s) => s.data);
  const headerH = 24, labelH = 14, railH = 12;
  const colW = Math.max(6, (width - 8) / 24);
  const rowH = height - headerH - 4;
  const along = rowH - labelH - railH;
  const thick = Math.max(4, colW - 2);
  const dayMins = Math.floor(tl.nowMins / 1440) * 1440;
  const view = { now: tl.nowMins, nowMs: tl.anchorMs + tl.nowMins * 60000, clock: blockClock, anchorMs: tl.anchorMs };
  const laid = useMemo(() => Painter.layout(tl.timelineBlocks, view), [tl.timelineBlocks, tl.nowMins]);
  const rows = useMemo(() => {
    const out: Seg[][] = Array.from({ length: 24 }, () => []);
    const d0 = dayMins, d1 = d0 + 1440;
    for (const b of laid) {
      if (b.top == null || b.bottom <= d0 || b.top >= d1) continue;
      const colour = colourOf(b);
      const mine: [number, Seg][] = [];
      for (const [s0, s1, kind] of spansOf(b)) {
        const s = Math.max(s0, d0), e = Math.min(s1, d1);
        if (e <= s) continue;
        for (let h = Math.floor((s - d0) / 60); h < 24 && d0 + h * 60 < e; h++) {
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
  }, [laid, dayMins]);
  const marks = (prayers || []).map((p: any) => {
    const m = Painter.parseHHMM(p.time);
    return m == null ? null : { key: p.key, passed: p.is_passed, h: Math.floor(m / 60), min: m % 60, colour: prayerColor(p.key) };
  }).filter(Boolean) as { key: string; passed: boolean; h: number; min: number; colour: string }[];

  const running = (tl.timelineBlocks || []).find((b: any) => Painter.isActive(b) && b.kind !== 'waste' && b.kind !== 'sleep') ?? null;
  const lab = running ? Painter.labelFor(running, Painter.hasRunningBlock(tl.timelineBlocks), view) : null;
  const clk = lab && lab.clockView ? blockClock(lab.clockView, Date.now()) : null;
  const over = !!clk && clk.overMs > 0;
  const leftSec = clk ? (clk.leftMs - clk.overMs) / 1000 : 0;

  return (
    <View style={{ width, height, backgroundColor: C.surface, overflow: 'hidden' }}>
      {/* header */}
      <View style={{ position: 'absolute', left: 6, top: 0, height: headerH, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Chip text="‹" />
        <T color={C.green} family={F.mono} size={11} weight="bold">{Painter.dayLabel({ anchorMs: tl.anchorMs }, dayMins)}</T>
        <Chip text="›" allowed={false} />
        <T color={C.playhead} family={F.mono} size={10} weight="bold">{`NOW ${Painter.fmt(tl.nowMins)}${tl.nowTag ? ' · ' + tl.nowTag : ''}`}</T>
        {running && lab ? (
          <View style={{ marginLeft: 4, height: 18, paddingHorizontal: 6, borderRadius: 4, borderWidth: 1, borderColor: over ? C.playhead : accentOf(running), backgroundColor: C.base, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Image src={pixel(lab.icon)} width={12} height={12} />
            <T color={C.text} family={F.mono} size={10} weight="bold">{lab.label}</T>
            <RunClock lab={lab} accent={accentOf(running)} />
          </View>
        ) : null}
      </View>
      <View style={{ position: 'absolute', right: 6, top: 0, height: headerH, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {sched.week ? <Chip text={sched.chip || '♥'} /> : null}
        <Chip text="◎ focus" />
      </View>
      {/* columns */}
      {rows.map((segs, h) => {
        const hourStart = dayMins + h * 60;
        const isNow = tl.nowMins >= hourStart && tl.nowMins < hourStart + 60;
        const future = hourStart >= tl.nowMins;
        const here = marks.filter((p) => p.h === h);
        return (
          <View key={h} style={{ position: 'absolute', left: 4 + h * colW, top: headerH, width: colW, height: rowH }}>
            <View style={{ position: 'absolute', left: 0, top: 0, width: colW, height: labelH, alignItems: 'center', justifyContent: 'center' }}>
              <T color={isNow ? C.green : C.muted} family={F.mono} size={Math.min(10, Math.max(7, colW / 2.4))} weight={isNow ? 'bold' : 'normal'}>
                {(h < 10 ? '0' : '') + h}
              </T>
            </View>
            {here.map((p) => (
              <Image key={p.key} src={`${iconsPath}prayer/${p.key}.svg`} width={12} height={12} style={{ position: 'absolute', left: (colW - 12) / 2, top: labelH, opacity: p.passed ? 0.5 : 1 }} />
            ))}
            <View style={{ position: 'absolute', left: 1, top: labelH + railH, width: thick, height: along, overflow: 'hidden' }}>
              <View style={{ position: 'absolute', left: 0, top: 0, width: thick, height: along, borderRadius: 2, backgroundColor: C.base, opacity: future ? 0.55 : 1, borderWidth: isNow ? 1 : 0, borderColor: C.green }} />
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ position: 'absolute', left: 0, top: Math.round((along * (i + 1)) / 4), width: thick, height: 1, backgroundColor: C.overlay, opacity: i === 1 ? 0.9 : 0.5 }} />
              ))}
              {here.map((p) => (
                <View key={'d' + p.key} style={{ position: 'absolute', left: 0, top: Math.round((p.min / 60) * along), width: thick, height: 3, backgroundColor: p.colour, opacity: p.passed ? 0.3 : 0.7 }} />
              ))}
              {segs.map((s, i) => (
                <Segment key={`${s.block.id}:${i}`} s={s} along={along} thick={thick} />
              ))}
              {isNow ? (
                <>
                  <View style={{ position: 'absolute', left: 0, top: Math.round(((tl.nowMins - hourStart) / 60) * along) - 2, width: thick, height: 6, backgroundColor: C.playhead, opacity: 0.28 }} />
                  <View style={{ position: 'absolute', left: 0, top: Math.round(((tl.nowMins - hourStart) / 60) * along), width: thick, height: 2, backgroundColor: C.playhead }} />
                </>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function RunClock({ lab, accent }: { lab: any; accent: string }) {
  useStore(clock); // per-second, only this text re-renders
  const clk = lab.clockView ? blockClock(lab.clockView, Date.now()) : null;
  const over = !!clk && clk.overMs > 0;
  const leftSec = clk ? (clk.leftMs - clk.overMs) / 1000 : 0;
  return (
    <T color={over ? C.playhead : accent} family={F.mono} size={11} weight={900}>
      {clk ? (over ? '+' : '') + Duration.mmss(Math.abs(leftSec) + (over ? 0 : 0.999)) : lab.dur}
    </T>
  );
}
export { Duration };
