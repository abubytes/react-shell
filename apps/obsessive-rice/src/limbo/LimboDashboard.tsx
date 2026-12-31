// modules/limbo/LimboDashboard.qml: the full-screen limbo deck on the working screens.
// user intent -> limbo/rainbow lockout covers working screens, never the InfoBar
// monitor; enforced coverage is policy (timeline-fallback = laptop only, rainbow =
// laptop+main); peeks follow the two screen arrows. Strategy here: one Surface per
// laptop/main output, mounted only while it covers that output (the QML keep-warm
// trick exists for Qt's remap cost; a react-shell surface maps in one frame).
import { useRef, useState } from 'react';
import { Pressable, Surface, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, withAlpha } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { TintIcon } from '../ui/TintIcon.tsx';
import { timeline } from '../rice/timeline.ts';
import { limboPeek, limboScreensFile, pauseFile, limboState, setLockout, peekCoversRole, toggleScreenRole, focusModeFile, toggleFocusMode, limboKeys } from '../rice/limbo.ts';
import { ankiFile, isAnkiBlock } from '../rice/anki.ts';
import { fingerToday } from '../rice/fingerbite.ts';
import { HourBars } from '../info/HourBars.tsx';
import { WeekView } from './WeekView.tsx';
import { HandTab } from './HandTab.tsx';
import { HabitsTab } from './HabitsTab.tsx';
import { AzkarTab } from './AzkarTab.tsx';
import { AlarmTab } from '../alarm/AlarmTab.tsx';
import { HabitsList, ChoresPane, DietGymPane, AppointmentsCalendar, M, Hair, VRule, HAIR } from './panes.tsx';

const TABS = [
  // user intent -> the card table sits right after the day view.
  { tab: 'general', num: '01' },
  { tab: 'hand', num: '02' },
  { tab: 'week', num: '03' },
  { tab: 'habits', num: '04' },
  { tab: 'azkar', num: '05' },
  { tab: 'alarm', num: '06' },
];

function Seg({ label, active, activeColor, width, onPress, display }: { label: string; active: boolean; activeColor: string; width: number; onPress: () => void; display?: boolean }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ width, height: 26, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={display
        ? { color: active ? activeColor : hov ? C.text : C.muted, fontFamily: F.display, fontSize: 16, letterSpacing: 0.4 }
        : { color: active ? activeColor : hov ? C.text : C.muted, fontFamily: F.mono, fontSize: F.large, fontWeight: active ? 'bold' : 'normal' }}>{label}</Text>
    </Pressable>
  );
}

/** Tabs + screen arrows in col 4's top-right corner (no full-width header). */
function Chrome({ tab, setTab }: { tab: string; setTab: (t: string) => void }) {
  useStore(limboScreensFile, (s) => s.data.screens);
  // Qt: a 6 * 28 tab strip, a 1px rule, two 26px screen buttons; each item i > 0 draws its
  // 1px separator INSIDE its own width (text centred over all 28 / 26), and the chrome's
  // left border overlays the first tab.
  const sep = <View style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 26, backgroundColor: C.overlay }} />;
  const segs = TABS.map((t, i) => (
    <View key={t.tab} style={{ width: 28, height: 26 }}>
      {i > 0 ? sep : null}
      <Seg label={t.num} display active={tab === t.tab} activeColor={C.red} width={28} onPress={() => setTab(t.tab)} />
    </View>
  ));
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, height: 26, flexDirection: 'row', backgroundColor: C.base }}>
      {sep}
      {segs}
      <View style={{ width: 1, height: 26, backgroundColor: C.overlay }} />
      <Seg label="←" active={peekCoversRole('laptop')} activeColor={C.text} width={26} onPress={() => toggleScreenRole('laptop')} />
      <View style={{ width: 26, height: 26 }}>
        {sep}
        <Seg label="→" active={peekCoversRole('main')} activeColor={C.text} width={26} onPress={() => toggleScreenRole('main')} />
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
    </View>
  );
}

function Toggle({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
      <M t={label} color={C.muted} size={F.small} bold ls={2} flex />
      <View style={{ width: 28, height: 16, borderRadius: 8, backgroundColor: on ? C.red : C.overlay }}>
        <View style={{ position: 'absolute', top: 2, left: on ? 14 : 2, width: 12, height: 12, borderRadius: 6, backgroundColor: C.text }} />
      </View>
    </Pressable>
  );
}

const fmtCounts = (c: any) => (c ? `${Number(c.new || 0)}n ${Number(c.learning || 0)}l ${Number(c.review_due || 0)}r` : '—');
function StatCell({ icon, k, v, width }: { icon: string; k: string; v: string; width: number }) {
  return (
    <View style={{ width, backgroundColor: C.base, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
        <TintIcon src={iconsPath + icon} color={C.muted} size={13} />
        <M t={k} color={C.muted} size={10} ls={1.6} />
      </View>
      <Text style={{ color: C.text, fontFamily: F.display, fontSize: 30, letterSpacing: 0.6 }}>{v}</Text>
    </View>
  );
}
/** user intent -> reflect the just-completed Anki block's flat numbers, no celebration copy. */
function AnkiBand({ width }: { width: number }) {
  const blocks = useStore(timeline, (s) => s.blocks);
  const todayReps = useStore(ankiFile, (s) => Number((s.data.summary || {}).today_reps || 0));
  const ended = blocks.filter((b: any) => !b.escaped && b.ended_at != null && isAnkiBlock(b) && b.achievements && b.achievements.anki);
  if (!ended.length) return null;
  ended.sort((a: any, b: any) => Number(b.ended_at) - Number(a.ended_at));
  const blk = ended[0], a = blk.achievements.anki;
  // user intent -> only decks that moved during the block
  const decks = (Array.isArray(a.decks) ? a.decks : []).filter((d: any) => {
    if (!d) return false;
    if (d.error) return true;
    const s = d.start || null, e = d.end || null;
    if (!s && !e) return false;
    return !s || !e || ['new', 'learning', 'review_due'].some((k) => Number(s[k] || 0) !== Number(e[k] || 0));
  });
  const reps = Math.max(0, Number((a.summary_end || {}).today_reps || 0) - Number((a.summary_start || {}).today_reps || 0));
  const inner = width - 20;
  const cellW = (inner - 4) / 3;
  return (
    <>
      <View style={{ paddingHorizontal: 10, paddingTop: 10, paddingBottom: 18, gap: 10 }}>
        <View style={{ height: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <M t="LAST BLOCK" color={C.muted} size={F.small} bold ls={2} />
          <M t={String(blk.label || '').toUpperCase()} size={F.small} flex />
        </View>
        <View style={{ width: inner, backgroundColor: HAIR, padding: 1, flexDirection: 'row', gap: 1 }}>
          <StatCell width={cellW} icon="kl-check-circle.svg" k="CARDS THIS BLOCK" v={String(reps)} />
          <StatCell width={cellW} icon="kl-clock.svg" k="CARDS TODAY" v={String(todayReps)} />
          <StatCell width={cellW} icon="kl-note.svg" k="DECKS MOVED" v={String(decks.length)} />
        </View>
        <View>
          {decks.map((d: any, i: number) => (
            <View key={i} style={{ paddingVertical: 8 }}>
              <View style={{ height: 14, flexDirection: 'row', alignItems: 'center' }}>
                <M t={String(d.name || '').toUpperCase()} color={d.error ? C.red : C.text} flex />
                {!d.error ? <><View style={{ width: 10 }} /><M t={`${fmtCounts(d.start)}  ->  ${fmtCounts(d.end)}`.toUpperCase()} color={C.subtext} size={F.small} ls={1.2} /></> : null}
              </View>
              {d.error ? <M t={String(d.error)} color={C.red} size={F.small} /> : null}
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
            </View>
          ))}
          {decks.length === 0 ? <M t="NO DECKS RECORDED" color={C.subtext} size={F.small} ls={1.6} /> : null}
        </View>
      </View>
      <Hair c={C.text} h={2} />
    </>
  );
}

function General({ width, height }: { width: number; height: number }) {
  const focusOn = useStore(focusModeFile, (s) => !!s.data.active);
  const lockout = useStore(timeline, (s) => s.lockout);
  const nowMs = useStore(timeline, (s) => Math.floor(s.nowMs / 60000) * 60000);
  const marks = useStore(fingerToday, (s) => s.marks);
  const col1 = Math.round(width * 0.3);
  const right = width - col1 - 2;
  const col2 = Math.round((right - 4) * 0.38);
  const col3 = Math.round((right - 4) * 0.4);
  const col4 = right - col2 - col3 - 4;
  // Qt draws an edge at y.5 on row y (GPU pixel centres); Yoga would round it to y+1
  const habitsH = Math.ceil((height - 1) * 0.5 - 0.5);
  return (
    <View style={{ width, height, flexDirection: 'row', overflow: 'hidden' }}>
      <View style={{ width: col1, height }}>
        {/* user intent -> limbo's timeline is ONLY hour rows for the last 3 days, habit ticks only here */}
        <HourBars width={col1} height={height} vertical={false} days={3} showHabitMarks habitEvents={marks} />
      </View>
      <VRule />
      <View style={{ width: col2, height }}>
        <HabitsList height={habitsH} />
        <Hair />
        <ChoresPane height={height - habitsH - 1} dy={(height - 1) * 0.5 - habitsH} />
      </View>
      <VRule />
      <View style={{ width: col3, height }}>
        {/* As in the QML: DietGym takes height-33, so the LOCKOUT row sits below the screen edge */}
        <DietGymPane height={height - 33} />
        <Hair />
        {/* user intent -> focus mode is a minor laptop DPMS switch at the foot of col 3 */}
        <Toggle label="FOCUS" on={focusOn} onPress={toggleFocusMode} />
        <Hair />
        {/* user intent -> the waste lockout toggle left the InfoBar and lives here */}
        <Toggle label="LOCKOUT" on={lockout} onPress={() => setLockout(!lockout)} />
      </View>
      <VRule />
      <View style={{ width: col4, height, paddingTop: 26 }}>
        <AnkiBand width={col4} />
        <CalendarFill width={col4} nowMs={nowMs} />
      </View>
    </View>
  );
}
function CalendarFill({ width, nowMs }: { width: number; nowMs: number }) {
  const [h, setH] = useState(0);
  return (
    <View style={{ flex: 1 }} onLayout={(r) => setH(r.height)}>
      {h > 0 ? <AppointmentsCalendar width={width} height={h} nowMs={nowMs} /> : null}
    </View>
  );
}

function Placeholder({ tab }: { tab: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <M t={`${tab.toUpperCase()} TAB`} color={C.muted} ls={2} />
    </View>
  );
}

export function LimboDashboard({ output, role, width, height }: { output: string; role: 'laptop' | 'main'; width: number; height: number }) {
  useStore(timeline, (s) => `${s.loaded}|${s.asleep}|${!!s.active}|${s.lockout}|${s.active?.policy?.mode ?? ''}`);
  useStore(limboPeek, (s) => `${s.manual}|${s.hold}`);
  useStore(limboScreensFile, (s) => s.data.screens);
  useStore(pauseFile, (s) => s.data);
  const [tab, setTabState] = useState('general');
  // the surface is pushed aside by the top bar's zone: lay out in what it really got
  const [box, setBox] = useState({ w: width, h: height });
  const acc = useRef({ v: 0, t: 0 }).current;
  const st = limboState();
  const peek = st.manual || st.hold;
  const fallback = st.wasteLocked; // timeline-fallback pin: laptop only
  const enforcedHere = st.enforced && (fallback ? role === 'laptop' : true);
  const shown = enforcedHere || (peek && peekCoversRole(role));
  if (!shown) return null;
  // user intent -> a single covered screen fully hides its work; the 96% veil is for both at once
  const other = role === 'laptop' ? (st.enforced && !fallback) || (peek && peekCoversRole('main')) : st.enforced || (peek && peekCoversRole('laptop'));
  const cycle = (dir: number) => {
    const i = Math.max(0, TABS.findIndex((t) => t.tab === tab));
    setTabState(TABS[(i + dir + TABS.length) % TABS.length]!.tab);
  };
  return (
    <Surface
      namespace="limbo-dashboard"
      output={output}
      layer="top"
      anchor={['top', 'bottom', 'left', 'right']}
      exclusiveZone={0}
      keyboardInteractivity="on_demand"
      onKeyDown={(e) => { if (e.key === 'Control') limboKeys.ctrl = true; }}
      onKeyUp={(e) => { if (e.key === 'Control') limboKeys.ctrl = false; }}
    >
      <View
        onLayout={(r) => { if (r.width !== box.w || r.height !== box.h) setBox({ w: r.width, h: r.height }); }}
        style={{ flex: 1, backgroundColor: other ? withAlpha(C.base, 0.96) : C.base }}
        onWheel={(e) => {
          if (!limboKeys.ctrl) return;
          // one tab per wheel notch (NotchCounter), down = next
          const now = Date.now();
          if (now - acc.t > 400) acc.v = 0;
          acc.t = now;
          acc.v += e.deltaY;
          const n = Math.trunc(acc.v / 15);
          if (n) { acc.v -= n * 15; cycle(n > 0 ? 1 : -1); }
        }}
      >
        {tab === 'general' ? <General width={box.w} height={box.h} />
          : tab === 'hand' ? <HandTab width={box.w} height={box.h} />
          : tab === 'week' ? <WeekView width={box.w} height={box.h} />
          : tab === 'habits' ? <HabitsTab width={box.w} height={box.h} />
          : tab === 'azkar' ? <AzkarTab width={box.w} height={box.h} />
          : tab === 'alarm' ? <AlarmTab width={box.w} height={box.h} />
          : <Placeholder tab={tab} />}
        <Chrome tab={tab} setTab={setTabState} />
      </View>
    </Surface>
  );
}
