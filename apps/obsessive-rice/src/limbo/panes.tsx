// modules/limbo panes for the general tab: HabitsList.qml, the chores compartment
// (LimboDashboard.qml col 2), DietGymPane.qml and AppointmentsCalendar.qml.
// KLAXON band language: 2px text-colour rules between bands, 1px overlay hairlines
// inside them, outlined/square status marks, mono caps with letter spacing.
import { v4sort } from '../rice/v4sort.ts';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, withAlpha } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { TintIcon } from '../ui/TintIcon.tsx';
import { centred, pinned, qtSnap, qtSpan } from '../ui/qtgeom.ts';
import { lifeFile, lifeBusy, refreshLife } from '../info/TaskList.tsx';
import { pendingFile, lifeView, setChoreDone, setHabitDone } from '../rice/life.ts';

export const HAIR = withAlpha(C.overlay, 0.55);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Mono caps label (Text with letterSpacing; strike via Pango markup like font.strikeout). */
export function M({ t, color = C.text, size = F.base, bold, ls = 1, strike, flex, right, lines = 1, dy = 0 }: { t: string; color?: string; size?: number; bold?: boolean; ls?: number; strike?: boolean; flex?: boolean; right?: boolean; lines?: number; dy?: number }) {
  return (
    <Text markup={strike} numberOfLines={lines} style={{ color, fontFamily: F.mono, fontSize: size, fontWeight: bold ? 'bold' : 'normal', letterSpacing: ls, flexGrow: flex ? 1 : 0, flexShrink: flex ? 1 : 0, textAlign: right ? 'right' : 'left', transform: dy ? { translateY: dy } : undefined }}>
      {strike ? `<s>${esc(t)}</s>` : t}
    </Text>
  );
}

/** KIconBtn: tinted SVG (icon-4) in a 20px hit box, hover = overlay fill. */
export function KIconBtn({ icon, tint = C.text, onPress, hidden, dy = 0 }: { icon: string; tint?: string; onPress: () => void; hidden?: boolean; dy?: number }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable disabled={hidden} onPress={onPress} onHoverChange={setHov} style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: hov && !hidden ? C.overlay : 'transparent', opacity: hidden ? 0 : 1 }}>
      {/* dy: Qt's fractional y; the hover box snaps, the ColorOverlay texture samples between rows */}
      <TintIcon src={iconsPath + icon} color={tint} size={12} fy={dy} />
    </Pressable>
  );
}

export const Hair = ({ c = HAIR, h = 1 }: { c?: string; h?: number }) => <View style={{ height: h, backgroundColor: c, alignSelf: 'stretch' }} />;
export const VRule = () => <View style={{ width: 2, alignSelf: 'stretch', backgroundColor: C.text }} />;

function useLife() {
  useStore(lifeFile, (s) => s.data);
  useStore(pendingFile, (s) => s.data.queue);
  const busy = useStore(lifeBusy, (s) => s.busy);
  return { v: lifeView(), busy };
}
const pendingFor = (kind: string, id: string) => (pendingFile.get().data.queue || []).some((e: any) => e && e.kind === kind && e.page_id === id && e.state !== 'failed');

function Empty({ t, center = true, size = F.base, ls = 2 }: { t: string; center?: boolean; size?: number; ls?: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: center ? 0 : 20, right: 0, top: center ? 0 : 8, bottom: center ? 0 : undefined, alignItems: center ? 'center' : 'flex-start', justifyContent: center ? 'center' : 'flex-start', opacity: 0.5 }}>
      <M t={t} color={center ? C.subtext : C.text} size={size} ls={ls} />
    </View>
  );
}

// ---- HabitsList.qml --------------------------------------------------------
function HabitRow({ h }: { h: any }) {
  const [hov, setHov] = useState(false);
  const done = !!h.done;
  return (
    <View onHoverChange={setHov} style={{ height: 44, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 14, backgroundColor: hov ? C.surface : 'transparent' }}>
      <View style={{ width: 8, height: 8, backgroundColor: done ? C.green : C.orange }} />
      {pendingFor('habit-done', h.id) ? <View style={{ position: 'absolute', left: 29, top: 13, width: 4, height: 4, backgroundColor: C.subtext, opacity: 0.55 }} /> : null}
      <View style={{ width: 12 }} />
      <M t={String(h.title || 'untitled habit').toUpperCase()} color={done ? C.subtext : C.text} size={12} ls={1.2} strike={done} flex />
      <View style={{ width: 10 }} />
      <M t={done ? 'DONE' : 'TODO'} color={done ? C.green : C.orange} size={10} ls={1.2} />
      <View style={{ width: 10 }} />
      <KIconBtn icon={done ? 'x.svg' : 'checkmark.svg'} tint={done ? C.subtext : C.green} onPress={() => setHabitDone(h.id, !done)} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
    </View>
  );
}
export function HabitsList({ height }: { height: number }) {
  const { v, busy } = useLife();
  const items = v.todayHabits;
  const pending = items.filter((h: any) => !h.done).length;
  return (
    <View style={{ height, backgroundColor: C.base, overflow: 'hidden' }}>
      <View style={{ height: 40, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 14 }}>
        <M t="HABITS" color={C.muted} size={10} bold ls={2} />
        <View style={{ width: 6 }} />
        <M t={`(${pending}/${items.length})`} color={pending > 0 ? C.orange : C.green} size={10} bold ls={2} flex />
        <KIconBtn icon="arrow-clockwise.svg" tint={busy ? C.muted : C.subtext} onPress={() => void refreshLife()} />
      </View>
      <Hair c={C.text} h={2} />
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }}>{items.map((h: any) => <HabitRow key={h.id} h={h} />)}</ScrollView>
        {items.length === 0 && !busy ? <Empty t="NO HABITS TODAY" center={false} size={12} ls={1.2} /> : null}
      </View>
    </View>
  );
}

// ---- chores compartment (LimboDashboard.qml col 2) -------------------------
const durationHint = (c: any) => { const m = Number(c ? c.duration : 0); return Number.isFinite(m) && m > 0 ? Math.round(m) + 'm' : ''; };
// dy: Qt's fractional y of the pane (habits take (h - 1) * 0.5); its texts draw there, its edges snap.
export function ChoresPane({ height, dy = 0 }: { height: number; dy?: number }) {
  const { v, busy } = useLife();
  const chores = v.todayChores;
  const pending = chores.filter((c: any) => !c.done).length;
  return (
    <View style={{ height }}>
      <View style={{ height: 38, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 8 }}>
        <M t="CHORES" color={C.muted} size={F.small} bold ls={2} dy={dy} />
        <View style={{ width: 10 }} />
        <M t={`${pending}/${chores.length}`} color={pending > 0 ? C.orange : C.green} size={F.small} bold flex dy={dy} />
        <KIconBtn icon="kl-repeat.svg" tint={busy ? C.muted : C.subtext} onPress={() => void refreshLife()} dy={dy} />
      </View>
      <Hair />
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }}>
          {chores.map((c: any) => (
            <View key={c.id} style={{ height: 36, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 6 }}>
              <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: c.done ? C.green : C.orange }} />
              <M t={String(c.title || 'untitled chore').toUpperCase()} color={c.done ? C.subtext : C.text} strike={!!c.done} flex dy={dy} />
              <View style={{ width: 10 }} />
              <M t={[c.done ? 'DONE' : 'TODO', durationHint(c)].filter(Boolean).join(' ')} color={c.done ? C.green : C.orange} size={F.small} dy={dy} />
              <View style={{ width: 8 }} />
              {/* user intent -> never gate clicks on Life.busy: optimistic, batched */}
              <KIconBtn icon={c.done ? 'kl-x.svg' : 'kl-check-circle.svg'} tint={c.done ? C.subtext : C.green} onPress={() => setChoreDone(c.id, !c.done)} dy={dy} />
              {pendingFor('chore-done', c.id) ? <View style={{ position: 'absolute', left: 6, top: 5, width: 4, height: 4, backgroundColor: C.subtext, opacity: 0.55 }} /> : null}
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
            </View>
          ))}
        </ScrollView>
        {chores.length === 0 && !busy ? <Empty t="NO CHORES TODAY" /> : null}
      </View>
    </View>
  );
}

// ---- DietGymPane.qml -------------------------------------------------------
const fmtProtein = (n: number) => (!Number.isFinite(n) || n === 0 ? '0P' : Math.abs(n - Math.round(n)) < 0.05 ? Math.round(n) + 'P' : n.toFixed(1) + 'P');
function mealMeta(m: any) {
  const bits: string[] = [];
  const kcal = Number(m && m.calories), pro = Number(m && m.protein);
  if (Number.isFinite(kcal) && kcal !== 0) bits.push(String(Math.round(kcal)));
  if (Number.isFinite(pro) && pro !== 0) bits.push(fmtProtein(pro));
  return bits.join('  ');
}
function Head({ label, mid, midColor = C.text, count, countColor, busy, midRight }: { label: string; mid: string; midColor?: string; count?: string; countColor?: string; busy: boolean; midRight?: boolean }) {
  return (
    <View style={{ height: 38, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 8 }}>
      <M t={label} color={C.muted} size={F.small} bold ls={2} />
      <View style={{ width: 10 }} />
      <M t={mid} color={midColor} size={F.small} bold={midRight} flex right={midRight} />
      {count ? <><View style={{ width: 10 }} /><M t={count} color={countColor} size={F.small} bold /></> : null}
      <View style={{ width: 8 }} />
      <KIconBtn icon="arrow-clockwise.svg" tint={busy ? C.muted : C.subtext} onPress={() => void refreshLife()} />
    </View>
  );
}
export function DietGymPane({ height }: { height: number }) {
  const { v, busy } = useLife();
  const meals: any[] = v.meals, exercises: any[] = v.exercises, gym: any[] = v.gymSessions;
  let kcal = 0, protein = 0;
  for (const m of meals) { const c = Number(m && m.calories); if (Number.isFinite(c)) kcal += c; const p = Number(m && m.protein); if (Number.isFinite(p)) protein += p; }
  const exDone = exercises.filter((e) => e && e.done).length;
  const gymLabel = gym.length ? String(gym[0].workout || gym[0].title || '').toUpperCase() : '';
  const dietH = Math.floor((height - 1) * 0.5);
  return (
    <View style={{ height }}>
      <View style={{ height: dietH }}>
        <Head label="DIET" mid={meals.length ? `${Math.round(kcal)}  ${fmtProtein(protein)}` : ''} busy={busy} midRight />
        <Hair />
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }}>
            {meals.map((m, i) => (
              <View key={m.id ?? i} style={{ height: 36, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
                <View style={{ width: 58 }}><M t={String(m.meal_type || '').toUpperCase()} color={C.muted} size={F.small} /></View>
                <View style={{ width: 8 }} />
                <M t={String(m.title || 'untitled').toUpperCase()} flex />
                <View style={{ width: 10 }} />
                <M t={mealMeta(m)} color={C.subtext} size={F.small} />
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
              </View>
            ))}
          </ScrollView>
          {meals.length === 0 && !busy ? <Empty t="NO MEALS TODAY" /> : null}
        </View>
      </View>
      <Hair />
      <View style={{ flex: 1 }}>
        <Head label="GYM" mid={gymLabel} busy={busy} count={exercises.length ? `${exDone}/${exercises.length}` : undefined} countColor={exDone === exercises.length ? C.green : C.orange} />
        <Hair />
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }}>
            {exercises.map((e, i) => (
              <View key={e.id ?? i} style={{ height: 36, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
                <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: e.done ? C.green : C.orange }} />
                <M t={String(e.name || 'untitled').toUpperCase()} color={e.done ? C.subtext : C.text} strike={!!e.done} flex />
                <View style={{ width: 10 }} />
                <M t={String(e.line || '').toUpperCase()} color={C.subtext} size={F.small} />
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
              </View>
            ))}
          </ScrollView>
          {exercises.length === 0 && !busy ? <Empty t="NO GYM TODAY" /> : null}
        </View>
      </View>
    </View>
  );
}

// ---- AppointmentsCalendar.qml ----------------------------------------------
const pad2 = (n: number) => (n < 10 ? '0' : '') + n;
const keyFor = (y: number, m0: number, d: number) => `${y}-${pad2(m0 + 1)}-${pad2(d)}`;
const startOf = (e: any) => String(e && e.date ? e.date : '').split('/')[0]!.split('T')[0]!;
const dateOf = (k: string) => new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dddMMMd = (k: string) => { const d = dateOf(k); return `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}`; };

function NavBtn({ glyph, onPress }: { glyph: string; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ width: 22, height: 22, borderWidth: 2, borderColor: hov ? C.text : C.border, backgroundColor: hov ? C.text : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: hov ? C.base : C.subtext, fontFamily: F.mono, fontSize: 12, fontWeight: 'bold' }}>{glyph}</Text>
    </Pressable>
  );
}
// Qt Grid cell at fractional x (cells are (gridW - 8) / 7 wide). Its unrounded rectangles (radius 0,
// no antialiasing) cover the pixels whose centres fall inside: [ceil(x - 0.5), ceil(x + w - 0.5)).

// Qt Row of Texts, each gridW / 7 wide and centred: the label sits at its fractional cell centre.
function WeekdayLabel({ d, i, w }: { d: string; i: number; w: number }) {
  const W = Math.round(w), x = centred(i * w + w / 2, W);
  return (
    <View style={{ position: 'absolute', left: x.at, top: 0, width: W, alignItems: 'center', transform: x.shift ? { translateX: x.shift } : undefined }}>
      <M t={d} color={C.muted} size={10} />
    </View>
  );
}
function DayCell({ c, x, y, w, h, onPress }: { c: any; x: number; y: number; w: number; h: number; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  if (!c.inMonth) return null;
  const [L, R] = qtSpan(x, w);
  const bg = c.isSelected ? C.text : hov ? withAlpha(C.overlay, 0.5) : C.base;
  const fg = c.isSelected ? C.base : c.isToday ? C.green : c.isPast ? C.muted : C.text;
  const tx = pinned(x + 5 - L);
  const n = Math.min(c.count || 0, 3);
  const dotsX = x + w - 4 - (n * 4 + (n - 1) * 2);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ position: 'absolute', left: L, top: y, width: R - L, height: h, backgroundColor: bg, borderWidth: c.isToday ? 1 : 0, borderColor: c.isSelected ? C.base : C.green }}>
      <View style={{ position: 'absolute', left: tx.at, top: 3, transform: tx.shift ? { translateX: tx.shift } : undefined }}>
        <Text style={{ color: fg, fontFamily: F.mono, fontSize: 10, fontWeight: c.isToday || c.isSelected ? 'bold' : 'normal' }}>{String(c.day)}</Text>
      </View>
      {Array.from({ length: n }, (_, i) => <View key={i} style={{ position: 'absolute', left: qtSnap(dotsX + i * 6) - L, top: h - 8, width: 4, height: 4, backgroundColor: c.isSelected ? C.base : c.isPast ? C.muted : C.blue }} />)}
    </Pressable>
  );
}
export function AppointmentsCalendar({ width, height, nowMs }: { width: number; height: number; nowMs: number }) {
  const { v } = useLife();
  const events: any[] = v.events;
  const now = new Date(nowMs);
  const todayKey = keyFor(now.getFullYear(), now.getMonth(), now.getDate());
  const [view, setView] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [sel, setSel] = useState('');
  const cellH = Math.max(24, Math.min(34, Math.floor((width - 40 - 2 - 6) / 7)));
  const gridW = width - 40;
  const cellW = (gridW - 2 - 6) / 7;
  const daysUntil = (k: string) => Math.round((Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) - Date.UTC(+todayKey.slice(0, 4), +todayKey.slice(5, 7) - 1, +todayKey.slice(8, 10))) / 86400000);
  const countdown = (k: string) => { const d = daysUntil(k); return d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : d > 0 ? `in ${d}d` : `${Math.abs(d)}d ago`; };
  const byDay: Record<string, any[]> = {};
  for (const e of events) { const k = startOf(e); if (k) (byDay[k] ||= []).push(e); }
  const lead = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const daysIn = new Date(view.y, view.m + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - lead + 1;
    if (day < 1 || day > daysIn) return { inMonth: false };
    const key = keyFor(view.y, view.m, day);
    return { inMonth: true, day, key, count: (byDay[key] || []).length, isToday: key === todayKey, isPast: key < todayKey, isSelected: key === sel };
  });
  const rows = v4sort(events
    .map((e) => ({ key: startOf(e), title: e.title || 'untitled' }))
    .filter((r) => r.key && (sel ? r.key === sel : r.key >= todayKey)),
    (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const shift = (d: number) => { let m = view.m + d, y = view.y; while (m < 0) { m += 12; y--; } while (m > 11) { m -= 12; y++; } setView({ y, m }); };
  const monthBandH = 14 + 24 + 8 + 14 + 8 + (6 * cellH + 2) + 14;
  return (
    <View style={{ width, height, backgroundColor: C.base, overflow: 'hidden' }}>
      <View style={{ height: monthBandH, paddingHorizontal: 20, paddingTop: 14, gap: 8 }}>
        <View style={{ height: 24, flexDirection: 'row', alignItems: 'center' }}>
          <M t={`${MONTH[view.m]} ${view.y}`.toUpperCase()} color={C.muted} size={10} bold ls={2} flex />
          <View style={{ width: 10 }} />
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <NavBtn glyph="‹" onPress={() => shift(-1)} />
            <NavBtn glyph="•" onPress={() => { setView({ y: now.getFullYear(), m: now.getMonth() }); setSel(''); }} />
            <NavBtn glyph="›" onPress={() => shift(1)} />
          </View>
        </View>
        <View style={{ height: 14, flexDirection: 'row' }}>
          {['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map((d, i) => (
            <WeekdayLabel key={d} d={d} i={i} w={gridW / 7} />
          ))}
        </View>
        <View style={{ width: gridW, height: 6 * cellH + 2, backgroundColor: C.overlay }}>
          {cells.map((c: any, i) => <DayCell key={i} c={c} x={1 + (i % 7) * (cellW + 1)} y={1 + Math.floor(i / 7) * (cellH + 1)} w={cellW} h={cellH} onPress={() => setSel(sel === c.key ? '' : c.key)} />)}
        </View>
      </View>
      <Hair c={C.text} h={2} />
      <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 10 }}>
        <View style={{ height: 30, flexDirection: 'row', alignItems: 'center' }}>
          <M t={sel ? dddMMMd(sel).toUpperCase() : 'UPCOMING'} color={C.muted} size={10} bold ls={2} flex />
          <KIconBtn icon="x.svg" tint={C.subtext} hidden={!sel} onPress={() => setSel('')} />
        </View>
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }}>
            {rows.map((r, i) => {
              const showDate = i === 0 || rows[i - 1]!.key !== r.key;
              const isToday = r.key === todayKey, du = daysUntil(r.key);
              return (
                <View key={i} style={{ paddingTop: 6, paddingBottom: 6, gap: 2 }}>
                  {showDate ? (
                    <View style={{ height: 14, flexDirection: 'row', alignItems: 'center' }}>
                      <M t={dddMMMd(r.key).toUpperCase()} color={isToday ? C.green : C.subtext} size={10} ls={1.2} bold={isToday} flex />
                      <View style={{ width: 8 }} />
                      <M t={countdown(r.key).toUpperCase()} color={isToday ? C.green : du <= 2 ? C.orange : C.subtext} size={10} ls={1.2} />
                    </View>
                  ) : null}
                  <View style={{ height: 16, flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ width: 3, height: 12, backgroundColor: isToday ? C.green : C.blue }} />
                    <View style={{ width: 8 }} />
                    <M t={String(r.title).toUpperCase()} size={12} ls={1.2} flex />
                  </View>
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
                </View>
              );
            })}
          </ScrollView>
          {rows.length === 0 ? <Empty t={sel ? 'NOTHING ON THIS DAY' : 'NO UPCOMING APPOINTMENTS'} center={false} size={12} ls={1.2} /> : null}
        </View>
      </View>
    </View>
  );
}
