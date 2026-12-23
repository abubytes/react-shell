// modules/limbo/WeekView.qml (tab 03): a week of ActivityWatch activity as day
// columns, hour gutter, icon-tiled segments with AFK gaps, legend and per-day totals,
// FIT / 2.5x zoom, hover tip with label, duration and clock range.
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, withAlpha } from '../theme.ts';
import { weekActivity, type WeekDay } from '../rice/weekActivity.ts';
import { iconTileSquare } from '../ui/svgfx.ts';
import { OutlineText } from '../info/FocusView.tsx';
import { M } from './panes.tsx';

const gutterW = 40;
const pad = (n: number) => (n < 10 ? '0' : '') + n;
const hms = (s: number) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm'; };
const clock = (sod: number) => pad(Math.floor(sod / 3600)) + ':' + pad(Math.floor((sod % 3600) / 60));
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function WeekView({ width, height }: { width: number; height: number }) {
  const week = useStore(weekActivity, (s) => s.week);
  const keys = useStore(weekActivity, (s) => s.keys);
  const loading = useStore(weekActivity, (s) => s.loading);
  const lastError = useStore(weekActivity, (s) => s.lastError);
  const [zoomed, setZoomed] = useState(false);
  const [zoomHov, setZoomHov] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [laneTop, setLaneTop] = useState(0);
  let lo = 24 * 3600, hi = 0;
  for (const day of week) { const mid = Date.parse(day.date + 'T00:00:00'); for (const b of day.blocks) { lo = Math.min(lo, (b.s - mid) / 1000); hi = Math.max(hi, (b.e - mid) / 1000); } }
  if (hi <= lo) { lo = 8 * 3600; hi = 24 * 3600; }
  const h0 = Math.floor(lo / 3600), h1 = Math.ceil(hi / 3600), hours = h1 - h0;
  const laneH = Math.max(1, height - laneTop);
  const hourPx = zoomed ? 90 : hours > 0 ? laneH / hours : 60;
  const contentH = hours * hourPx, rangeS = hours * 3600;
  const columnW = week.length ? (width - gutterW) / week.length : 0;
  const yOf = (sod: number) => ((sod - h0 * 3600) / rangeS) * contentH;
  const colorOf = (k: string) => keys[k]?.color || C.muted;
  const iconOf = (k: string) => keys[k]?.icon || '';
  const labelOf = (k: string) => keys[k]?.label || k;
  const present = [...new Set(week.flatMap((d) => d.blocks.map((b) => b.key)))];
  const stats = (day: WeekDay) => {
    const tot: Record<string, number> = {}; let active = 0;
    for (const b of day.blocks) { const d = (b.e - b.s) / 1000; tot[b.key] = (tot[b.key] || 0) + d; active += d; }
    const top = Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return { active, top: top.map((t) => labelOf(t[0]) + ' ' + hms(t[1])).join('  ·  ') || '—' };
  };
  const segments = (day: WeekDay) => {
    const startSod = h0 * 3600, endSod = h1 * 3600, m = Date.parse(day.date + 'T00:00:00');
    const acts = day.blocks.map((b) => ({ key: b.key, s: (b.s - m) / 1000, e: (b.e - m) / 1000 })).sort((a, b) => a.s - b.s);
    const list: { key: string; s: number; e: number }[] = []; let cur = startSod;
    for (const a of acts) {
      const as = Math.max(a.s, startSod), ae = Math.min(a.e, endSod);
      if (ae <= as) continue;
      if (as > cur + 30) list.push({ key: '__afk', s: cur, e: as });
      list.push({ key: a.key, s: as, e: ae }); cur = Math.max(cur, ae);
    }
    if (cur < endSod - 30) list.push({ key: '__afk', s: cur, e: endSod });
    return list;
  };
  const lanes = (
    <View style={{ flexDirection: 'row', height: contentH }}>
      <View style={{ width: gutterW, height: contentH }}>
        {Array.from({ length: hours + 1 }, (_, i) => (
          <View key={i} style={{ position: 'absolute', top: yOf((h0 + i) * 3600), left: 0, width: gutterW, height: 1, backgroundColor: C.surface }}>
            {i < hours ? <View style={{ position: 'absolute', left: 5, top: 2 }}><Text style={{ color: C.muted, fontFamily: F.mono, fontSize: F.small }}>{pad(h0 + i)}</Text></View> : null}
          </View>
        ))}
      </View>
      {week.map((day) => (
        <View key={day.date} style={{ width: columnW, height: contentH, overflow: 'hidden' }}>
          {Array.from({ length: hours + 1 }, (_, i) => <View key={i} style={{ position: 'absolute', top: yOf((h0 + i) * 3600), left: 0, right: 0, height: 1, backgroundColor: C.base }} />)}
          {segments(day).map((sg, i) => {
            const afk = sg.key === '__afk', dur = sg.e - sg.s;
            const url = afk ? '' : iconOf(sg.key);
            const h = Math.max(2, (dur / rangeS) * contentH - 1), w = columnW - 1;
            const side = Math.round(w + h * 1.6);
            const fill = url ? iconTileSquare(url, side) : null;
            return (
              <View
                key={i}
                onPointerMove={(e) => setTip({ x: e.x, y: e.y, text: ((afk ? 'afk' : labelOf(sg.key)) + '  ' + hms(dur) + '  ·  ' + clock(sg.s) + '–' + clock(sg.e)).toUpperCase() })}
                onHoverChange={(hv) => { if (!hv) setTip(null); }}
                style={{ position: 'absolute', left: 0, top: yOf(sg.s), width: w, height: h, overflow: 'hidden', backgroundColor: afk ? C.base : fill ? 'transparent' : colorOf(sg.key), borderWidth: afk ? 1 : 0, borderColor: withAlpha(C.overlay, 0.4) }}
              >
                {fill ? <View pointerEvents="none" style={{ position: 'absolute', left: (w - side) / 2, top: (h - side) / 2, width: side, height: side, transform: { rotateDeg: 45 } }}><Image src={fill} width={side} height={side} /></View> : null}
                {h >= 15 ? <View style={{ position: 'absolute', left: 6, right: 4, top: 3 }}><OutlineText color={afk ? C.overlay : C.text} outline={withAlpha(C.base, 0.75)} size={F.small} weight={afk ? 'normal' : 'bold'} lines={1} ls={0.8}>{afk ? 'AFK' : labelOf(sg.key).toUpperCase()}</OutlineText></View> : null}
                {!afk && h >= 34 ? <View style={{ position: 'absolute', left: 6, right: 4, top: 19 }}><OutlineText color={withAlpha(C.text, 0.87)} outline={withAlpha(C.base, 0.55)} size={F.small} lines={1} ls={0.8}>{hms(dur)}</OutlineText></View> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
  return (
    <View style={{ width, height }} onPointerMove={(e) => { if (tip) setTip({ ...tip, x: e.x, y: e.y }); }}>
      <View style={{ gap: 6, flex: 1 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <Pressable onPress={() => setZoomed(!zoomed)} onHoverChange={setZoomHov} style={{ paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: C.border, backgroundColor: zoomHov ? C.overlay : 'transparent' }}>
            <M t={'ZOOM ' + (zoomed ? '2.5×' : 'FIT')} size={F.small} ls={1.4} />
          </Pressable>
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 12, overflow: 'hidden' }}>
            {present.map((k) => (
              <View key={k} style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
                {iconOf(k) ? <Image src={iconOf(k)} width={13} height={13} /> : <View style={{ width: 9, height: 9, backgroundColor: colorOf(k) }} />}
                <M t={labelOf(k).toUpperCase()} color={C.subtext} size={F.small} ls={1.2} />
              </View>
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: gutterW }} />
          {week.map((day) => {
            const st = stats(day);
            return (
              <View key={day.date} style={{ width: columnW, gap: 2 }}>
                <Text markup numberOfLines={1} style={{ color: C.text, fontFamily: F.mono, fontSize: F.small, letterSpacing: 2 }}>{`<b>${DOW[new Date(day.date + 'T00:00:00').getDay()]}</b>  <span foreground="${C.muted}">${day.date.slice(5)}</span>`}</Text>
                <M t={(hms(st.active) + ' active').toUpperCase()} color={C.subtext} size={F.small} ls={1.4} />
                <M t={st.top.toUpperCase()} color={C.muted} size={F.small} ls={0.8} />
              </View>
            );
          })}
        </View>
        <View style={{ height: 2, backgroundColor: C.text }} />
        <View style={{ flex: 1, overflow: 'hidden' }} onLayout={(r) => { if (Math.abs(r.y - laneTop) > 0.5) setLaneTop(r.y); }}>
          {zoomed ? <ScrollView style={{ flex: 1 }}>{lanes}</ScrollView> : lanes}
        </View>
      </View>
      {tip ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(2, Math.min(width - 300, tip.x + 12)), top: Math.max(2, Math.min(height - 30, tip.y + 12)), backgroundColor: C.base, borderWidth: 1, borderColor: C.text, paddingHorizontal: 10, paddingVertical: 5 }}>
          <M t={tip.text} size={F.small} ls={1.2} />
        </View>
      ) : null}
      {week.length === 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <M t={(loading ? 'loading week…' : lastError || 'no activity').toUpperCase()} color={C.subtext} ls={2} />
        </View>
      ) : null}
    </View>
  );
}
