// modules/lock/LockSurface.qml: one per screen inside the session lock (Lock.qml's
// WlSessionLockSurface). Blueprint grid, state bloom and rails, LOCK | ALARM tabs, the
// hero clock, the state chip, the action card (sleep setup, ringing, ritual, wake watch,
// sleep/wake toggle, screen off), the guard puzzle cover and the OPEN escape corner.
// Only the primary (largest) screen is interactive; the others point to it.
import { useEffect, useRef, useState } from 'react';
import { Input, Pressable, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, hexToRgb, withAlpha } from '../theme.ts';
const rgbaOf = (hex: string, a: number) => { const [r, g, b] = hexToRgb(hex); return { r, g, b, a }; };
import { clock } from '../rice/services.ts';
import { act } from '../rice/stores.ts';
import { Alarm, SessionLock, Timeline, lockVersion, onAlarmStateChanged } from '../rice/lock.ts';
import { OAlarm, oalarmVersion } from '../rice/oalarm.ts';
import { AlarmTab } from '../alarm/AlarmTab.tsx';
import { GuardPuzzle } from '../alarm/GuardPuzzle.tsx';
import { GuardStayUp } from '../alarm/AlarmOverlay.tsx';
import { Duration } from '../rice/painter.ts';
const fmtMins = (m: number) => Duration.mins(m);

const MSG_TRIM = Number(process.env.HC_K1 ?? 0);
const CLOCK_TRIM = Number(process.env.HC_K2 ?? -2); // Pango's 96px line box sits 2px lower than Qt's
const pad2 = (n: number) => (n < 10 ? '0' + n : '' + n);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Time.now / Time.gregDate */
const hhmm = (d: Date) => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
const gregDate = (d: Date) => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
function formatRingAt(value: string): string {
  const date = new Date(value);
  if (isNaN(date.getTime())) return '--:--';
  return DAYS[date.getDay()] + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}
const WORDS = ['window', 'morning', 'orbit', 'signal', 'coffee', 'paper', 'garden', 'silver', 'focus', 'bridge', 'lantern', 'quiet', 'thread', 'pencil', 'anchor', 'bright', 'velvet', 'button', 'copper', 'river', 'matrix', 'kernel', 'stable', 'motion'];

/** The blueprint grid: 1px overlay lines every 34px at 0.6 * 0.35 opacity. */
function Grid({ width, height }: { width: number; height: number }) {
  const line = withAlpha(C.overlay, 0.6 * 0.35);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let x = 34; x < width; x += 34) xs.push(x);
  for (let y = 34; y < height; y += 34) ys.push(y);
  // Crossings are drawn twice in one Canvas path stroke only once; keep the vertical ones
  // whole and break the horizontal ones at each crossing, so no pixel is painted twice.
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
      {xs.map((x) => <View key={'x' + x} style={{ position: 'absolute', left: x, top: 0, width: 1, height, backgroundColor: line }} />)}
      {ys.map((y) => (
        <View key={'y' + y} style={{ position: 'absolute', left: 0, top: y, width, height: 1, flexDirection: 'row' }}>
          {[0, ...xs].map((x, i) => {
            const from = i === 0 ? 0 : x + 1;
            const to = i + 1 < xs.length + 1 ? xs[i]! : width;
            return to > from ? <View key={i} style={{ position: 'absolute', left: from, top: 0, width: to - from, height: 1, backgroundColor: line }} /> : null;
          })}
        </View>
      ))}
    </View>
  );
}

function FieldBox({ error, children }: { error: boolean; children: any }) {
  return <View style={{ height: 44, backgroundColor: C.base, borderWidth: 2, borderColor: error ? C.red : C.overlay, padding: 8, justifyContent: 'center' }}>{children}</View>;
}

function ActionButton({ label, glyph = '', accent = C.blue, busy = false, selected = false, enabled = true, width, onPress }: {
  label: string; glyph?: string; accent?: string; busy?: boolean; selected?: boolean; enabled?: boolean; width?: number | string; onPress: () => void;
}) {
  const [hov, setHov] = useState(false);
  const hot = hov && enabled;
  const fg = hot ? C.base : enabled ? accent : C.muted;
  const bw = selected ? 3 : 2; // absolute children are placed inside the border; QML anchors to the outer edge
  return (
    <Pressable
      onPress={() => { if (enabled) onPress(); }}
      onHoverChange={setHov}
      style={{ height: 46, width: width as any, flex: width === undefined ? undefined : 0, flexDirection: 'row', alignItems: 'center', backgroundColor: hot ? accent : withAlpha(accent, selected ? 0.3 : enabled ? 0.12 : 0.05), borderWidth: selected ? 3 : 2, borderColor: enabled ? accent : C.overlay }}
    >
      {glyph ? (
        <View style={{ position: 'absolute', left: -bw, top: -bw, bottom: -bw, width: 46, backgroundColor: hot ? 'rgba(0,0,0,0.18)' : withAlpha(accent, 0.16), alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 2, backgroundColor: enabled ? accent : C.overlay, opacity: hot ? 0.5 : 1 }} />
          <Text style={{ color: fg, fontFamily: F.mono, fontSize: 20 }}>{glyph}</Text>
        </View>
      ) : null}
      <Text numberOfLines={1} ellipsize style={{ position: 'absolute', left: (glyph ? 46 + 12 : 0) - bw, right: -bw, textAlign: glyph ? 'left' : 'center', color: fg, fontFamily: F.mono, fontSize: F.base, fontWeight: 'bold', letterSpacing: 2 }}>
        {busy ? '...' : label.toUpperCase()}
      </Text>
    </Pressable>
  );
}

/** 16x16 L-ticks in the card corners (placed from the outer edge; the card's 2px border offsets absolute children). */
function Brackets({ width, height, color }: { width: number; height: number; color: string }) {
  return (
    <>
      {[0, 1, 2, 3].map((i) => {
        const right = i === 1 || i === 2;
        const bottom = i >= 2;
        return (
          <View key={i} pointerEvents="none" style={{ position: 'absolute', left: (right ? width - 16 : 0) - 2, top: (bottom ? height - 16 : 0) - 2, width: 16, height: 16 }}>
            <View style={{ position: 'absolute', left: 0, top: bottom ? 14 : 0, width: 16, height: 2, backgroundColor: color }} />
            <View style={{ position: 'absolute', left: right ? 14 : 0, top: 0, width: 2, height: 16, backgroundColor: color }} />
          </View>
        );
      })}
    </>
  );
}

// Qt's implicitWidth counts the letter spacing after the last glyph too; Pango doesn't.
const T = (size: number, color: string, extra: Record<string, any> = {}) => ({ color, fontFamily: F.mono, fontSize: size, ...(extra.letterSpacing ? { paddingRight: extra.letterSpacing } : {}), ...extra });

export function LockSurface({ output, width, height, interactive, infoScreen }: { output: string; width: number; height: number; interactive: boolean; infoScreen: boolean }) {
  useStore(lockVersion, (s) => s.v);
  useStore(oalarmVersion, (s) => s.v);
  const now = useStore(clock, (s) => s.now);
  const [tab, setTab] = useState<'lock' | 'alarm'>('lock');

  const [selectedSleepMode, setSelectedSleepMode] = useState('6h');
  const [exactWakeTime, setExactWakeTime] = useState('');
  const [sleepError, setSleepError] = useState('');
  const [sleepNotice, setSleepNotice] = useState('');
  const [lastScheduledAt, setLastScheduledAt] = useState('');
  const [sleepSubmitting, setSleepSubmitting] = useState(false);
  const [sleepTouched, setSleepTouched] = useState(false);
  const [ritualStage, setRitualStage] = useState('');
  const [ritualPhrase, setRitualPhrase] = useState('');
  const [ritualInput, setRitualInput] = useState('');
  const [ritualError, setRitualError] = useState(false);
  const [mathPrompt, setMathPrompt] = useState('');
  const [mathExpected, setMathExpected] = useState(0);
  const [mathSolved, setMathSolved] = useState(0);
  const [mathAnswer, setMathAnswer] = useState('');
  const [mathError, setMathError] = useState(false);
  const timeoutSubmitting = useRef(false);

  const reason = SessionLock.reason;
  const st = Alarm.alarmState;
  const dayDoneLock = reason === 'day-done' || reason === 'sleep-scheduled';
  const alarmLock = reason === 'alarm';
  const wakeWatchVisible = (dayDoneLock || alarmLock) && st === 'wake_watch';
  const alarmSetVisible = dayDoneLock && !Alarm.unlockBlocked && !wakeWatchVisible && (st === 'scheduled' || st === 'snoozed' || lastScheduledAt !== '');
  const sleepSetupVisible = dayDoneLock && !Alarm.unlockBlocked && !wakeWatchVisible && !alarmSetVisible;
  const sleepPanelVisible = dayDoneLock && !Alarm.unlockBlocked && !wakeWatchVisible;
  const effectiveRingAt = Alarm.ringAt || lastScheduledAt;
  const alarmTimeLabel = effectiveRingAt ? formatRingAt(effectiveRingAt) : '--:--';
  const wakeWatchDeadlineLabel = Alarm.wakeWatch && Alarm.wakeWatch.deadline_at ? formatRingAt(Alarm.wakeWatch.deadline_at) : '--:--';
  const stateLabel = st === 'snoozed' ? 'ALARM SNOOZED'
    : Alarm.unlockBlocked ? 'WAKE VERIFICATION'
    : wakeWatchVisible ? 'WAKE WATCH'
    : alarmSetVisible ? 'ALARM SET'
    : sleepSetupVisible ? 'DAY CLOSED'
    : Timeline.asleep ? 'ASLEEP · ' + fmtMins(Timeline.sleptMins)
    : Timeline.dayOpen ? 'AWAKE'
    : 'LOCKED';
  const stateColor = st === 'snoozed' ? C.yellow
    : Alarm.unlockBlocked ? C.red
    : sleepSetupVisible ? C.orange
    : wakeWatchVisible ? C.green
    : Timeline.asleep ? C.blue
    : Timeline.dayOpen ? C.green
    : C.blue;
  const countdownVisible = effectiveRingAt !== '' && (st === 'scheduled' || st === 'snoozed' || sleepPanelVisible);
  let countdownLabel = '--:--:--';
  if (effectiveRingAt) {
    const t = new Date(effectiveRingAt).getTime();
    if (!isNaN(t)) {
      const r = Math.max(0, Math.floor((t - now.getTime()) / 1000));
      countdownLabel = pad2(Math.floor(r / 3600)) + ':' + pad2(Math.floor((r % 3600) / 60)) + ':' + pad2(r % 60);
    }
  }

  const flash = (set: (v: boolean) => void) => { set(true); setTimeout(() => set(false), 700); };
  const makePhrase = () => { const p: string[] = []; for (let i = 0; i < 9; i++) p.push(WORDS[Math.floor(Math.random() * WORDS.length)]!); setRitualPhrase(p.join(' ')); setRitualInput(''); setRitualError(false); };
  const makeProblem = () => {
    if (Math.random() < 0.45) {
      const opts = [{ percent: 10, unit: 10, min: 3, count: 18 }, { percent: 20, unit: 5, min: 4, count: 22 }, { percent: 25, unit: 4, min: 5, count: 24 }, { percent: 50, unit: 2, min: 8, count: 42 }];
      const o = opts[Math.floor(Math.random() * opts.length)]!;
      const n = o.unit * (o.min + Math.floor(Math.random() * o.count));
      setMathExpected((n * o.percent) / 100);
      setMathPrompt(o.percent + '% of ' + n);
    } else {
      const a = 2 + Math.floor(Math.random() * 8), b = 10 + Math.floor(Math.random() * 40);
      setMathExpected(a * b);
      setMathPrompt(a + ' x ' + b);
    }
    setMathAnswer('');
    setMathError(false);
  };
  const resetRitual = () => { timeoutSubmitting.current = false; setRitualStage(''); setRitualPhrase(''); setRitualInput(''); setRitualError(false); setMathAnswer(''); setMathSolved(0); setMathError(false); };
  const beginTyping = () => { makePhrase(); setRitualStage('typing'); };
  const beginMath = () => { setMathSolved(0); setRitualStage('math'); makeProblem(); };

  // Alarm.onAlarmStateChanged + Component.onCompleted
  useEffect(() => {
    if (Alarm.alarmState === 'ritual') beginTyping();
    return onAlarmStateChanged(() => {
      const s = Alarm.alarmState;
      if (s === 'ritual') setRitualStage((cur) => { if (cur === '') { makePhrase(); return 'typing'; } return cur; });
      if (s === 'ringing' || s === 'snoozed' || !Alarm.unlockBlocked) resetRitual();
      if (s !== 'scheduled' && s !== 'snoozed') setLastScheduledAt('');
    });
  }, []);

  // ritualInactivityTimer: 30 s without input replays the alarm
  const ritualActivity = `${ritualStage}|${ritualInput}|${mathAnswer}|${mathSolved}`;
  useEffect(() => {
    if (!(interactive && st === 'ritual' && ritualStage !== '')) return;
    const t = setTimeout(() => {
      if (timeoutSubmitting.current || Alarm.alarmState !== 'ritual') return;
      timeoutSubmitting.current = true;
      Alarm.timeoutRitual((ok: boolean, p: any) => {
        timeoutSubmitting.current = false;
        if (ok) resetRitual();
        else { setRitualInput(p && p.error ? p.error : ''); flash(setRitualError); }
      });
    }, 30000);
    return () => clearTimeout(t);
  }, [ritualActivity, interactive, st]);

  const submitSleep = (mode: string, time: string) => {
    if (sleepSubmitting) return;
    const m = mode || '6h';
    setSleepTouched(true);
    setSleepSubmitting(true);
    setSleepError('');
    setSleepNotice('setting ' + (m === 'at' ? 'wake at ' + time : m));
    Alarm.sleepChoice(m, time || '', (ok: boolean, p: any) => {
      setSleepSubmitting(false);
      if (ok) {
        setSelectedSleepMode(m);
        if (m !== 'at') setExactWakeTime('');
        const at = p && p.ring_at ? p.ring_at : Alarm.ringAt;
        setLastScheduledAt(at || '');
        setSleepNotice('alarm set for ' + formatRingAt(at || Alarm.ringAt));
        SessionLock.activate('sleep-scheduled');
      } else {
        setSleepNotice('');
        setSleepError(p && p.error ? p.error : Alarm.lastError || 'alarm daemon rejected the alarm');
      }
    });
  };
  // sleepDefaultTimer: 15 s untouched in sleep setup -> 6h
  useEffect(() => {
    if (!(sleepSetupVisible && !sleepTouched && !sleepSubmitting)) return;
    const t = setTimeout(() => submitSleep('6h', ''), 15000);
    return () => clearTimeout(t);
  }, [sleepSetupVisible, sleepTouched, sleepSubmitting]);
  const chooseSleep = (m: string) => { setSelectedSleepMode(m); setExactWakeTime(''); setSleepTouched(true); submitSleep(m, ''); };
  const chooseExactWake = () => {
    const text = exactWakeTime.trim();
    setSleepTouched(true);
    if (!/^\d{1,2}:\d{2}$/.test(text)) { setSleepError('use HH:MM'); return; }
    setSelectedSleepMode('at');
    submitSleep('at', text);
  };
  const verifyPhrase = () => { if (ritualInput.trim().toLowerCase() !== ritualPhrase) { flash(setRitualError); return; } beginMath(); };
  const verifyMath = () => {
    const a = parseInt(mathAnswer.trim(), 10);
    if (isNaN(a) || a !== mathExpected) { flash(setMathError); setMathAnswer(''); return; }
    if (mathSolved + 1 >= 3) {
      setMathSolved(3);
      Alarm.completeRitual((ok: boolean, p: any) => {
        if (ok) { resetRitual(); Timeline.startDay(); SessionLock.forceDeactivate(); }
        else { flash(setMathError); setMathAnswer(p && p.error ? p.error : ''); }
      });
    } else { setMathSolved(mathSolved + 1); makeProblem(); }
  };
  const startRitual = () => Alarm.startRitual((ok: boolean, p: any) => {
    if (ok) { timeoutSubmitting.current = false; beginTyping(); }
    else { setRitualInput(p && p.error ? p.error : ''); flash(setRitualError); }
  });
  const screenOff = () => act('screen off', ['bash', '-c', 'sleep 1 && hyprctl dispatch \'hl.dsp.dpms({ action = "off" })\'']);

  const message = st === 'snoozed' ? (interactive ? 'Wake up now or wait for the alarm to ring again.' : 'Alarm is snoozed on the main screen.')
    : Alarm.unlockBlocked ? (interactive ? 'Complete the wake ritual before unlocking.' : 'Use the main screen to complete wake verification.')
    : wakeWatchVisible ? (interactive ? 'Use the computer until the wake check completes.' : 'Wake activity is being checked on the main screen.')
    : sleepSetupVisible ? (interactive ? 'Choose a wake alarm. No input defaults to 6 hours.' : 'Use the main screen to choose the wake alarm.')
    : sleepPanelVisible ? 'Wake at ' + alarmTimeLabel
    : st === 'scheduled' || st === 'snoozed' ? 'Wake at ' + alarmTimeLabel
    : 'Open anyway below, or close the day.';

  const panelW = Math.min(width - 48, 560);
  const inner = panelW - 36;
  const snooze = Alarm.snooze || {};
  const guardOnThisScreen = !infoScreen;
  const guardCover = !!OAlarm.guardTakeover && guardOnThisScreen;
  const [cardH, setCardH] = useState(0);

  const card = (
    <View style={{ width: panelW, minHeight: 260, backgroundColor: C.surface, borderWidth: 2, borderColor: st === 'snoozed' ? C.yellow : Alarm.unlockBlocked ? C.red : C.border }} onLayout={(r) => { if (Math.abs(r.height - cardH) > 0.5) setCardH(r.height); }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 16, gap: 14 }}>
        {interactive && sleepPanelVisible ? (
          <View style={{ gap: 14 }}>
            {alarmSetVisible || sleepNotice !== '' ? (
              <View style={{ height: 52, borderRadius: 5, backgroundColor: withAlpha(C.green, 0.1), borderWidth: 1, borderColor: C.green, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                <Text style={T(F.small, C.green, { fontWeight: 'bold' })}>{sleepSubmitting ? sleepNotice : 'alarm set'}</Text>
                <Text style={T(F.title, C.text, { fontWeight: 'bold' })}>{alarmSetVisible ? alarmTimeLabel : selectedSleepMode === 'at' ? 'wake at ' + exactWakeTime : selectedSleepMode || '6h'}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {([['6h', C.green], ['7h', C.blue], ['8h', C.mauve]] as const).map(([m, a]) => (
                <ActionButton key={m} width={(inner - 20) / 3} label={m} accent={a} busy={sleepSubmitting && selectedSleepMode === m} selected={selectedSleepMode === m && alarmSetVisible} onPress={() => chooseSleep(m)} />
              ))}
            </View>
            <Text style={T(F.small, C.subtext, { fontWeight: 'bold' })}>Wake at</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: inner - 130 }}>
                <FieldBox error={sleepError !== ''}>
                  <Input autoFocus={sleepSetupVisible && tab === 'lock'} value={exactWakeTime} onChangeText={(t) => { setExactWakeTime(t); setSleepTouched(true); setSleepError(''); }} onSubmit={chooseExactWake} style={T(F.large, C.text) as any} />
                </FieldBox>
              </View>
              <ActionButton width={120} label="set" accent={C.orange} busy={sleepSubmitting && selectedSleepMode === 'at'} selected={selectedSleepMode === 'at' && alarmSetVisible} onPress={chooseExactWake} />
            </View>
            {sleepError !== '' || sleepNotice !== '' ? <Text style={T(F.small, sleepError !== '' ? C.red : C.green)}>{sleepError !== '' ? sleepError : sleepNotice}</Text> : null}
          </View>
        ) : null}

        {interactive && st === 'ringing' ? (
          <View style={{ gap: 14 }}>
            <Text style={T(F.title, C.red, { fontWeight: 'bold' })}>Alarm ringing</Text>
            <Text style={T(F.base, C.subtext)}>{'Snoozes used: ' + (snooze.count || 0) + ' / ' + (snooze.limit || 6)}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <ActionButton width={(inner - 10) / 2} enabled={!!Alarm.canSnooze} label={Alarm.canSnooze ? 'snooze 15m' : 'no snoozes'} accent={C.yellow} onPress={() => Alarm.snoozeAlarm((ok: boolean, p: any) => { if (!ok) { setRitualInput(p && p.error ? p.error : ''); flash(setRitualError); } })} />
              <ActionButton width={(inner - 10) / 2} label="wake up" accent={C.red} onPress={startRitual} />
            </View>
          </View>
        ) : null}

        {interactive && st === 'snoozed' ? (
          <View style={{ gap: 14 }}>
            <Text style={T(F.title, C.yellow, { fontWeight: 'bold' })}>Alarm snoozed</Text>
            <Text style={T(F.base, C.subtext)}>{'Rings again at ' + alarmTimeLabel + '. Snoozes used: ' + (snooze.count || 0) + ' / ' + (snooze.limit || 6)}</Text>
            <ActionButton label="wake up" accent={C.red} onPress={startRitual} />
          </View>
        ) : null}

        {interactive && st === 'ritual' && ritualStage === 'typing' ? (
          <View style={{ gap: 14 }}>
            <Text style={T(F.small, C.subtext, { fontWeight: 'bold' })}>Type this exactly</Text>
            <View style={{ borderRadius: 5, backgroundColor: C.base, borderWidth: 1, borderColor: C.overlay, paddingHorizontal: 12, paddingVertical: 11 }}>
              <Text style={T(F.large, C.text)}>{ritualPhrase}</Text>
            </View>
            <FieldBox error={ritualError}>
              <Input autoFocus value={ritualInput} onChangeText={setRitualInput} onSubmit={verifyPhrase} style={T(F.large, C.text) as any} />
            </FieldBox>
            <ActionButton label="continue" accent={C.red} onPress={verifyPhrase} />
          </View>
        ) : null}

        {interactive && st === 'ritual' && ritualStage === 'math' ? (
          <View style={{ gap: 14 }}>
            <Text style={T(F.small, C.subtext, { fontWeight: 'bold' })}>{'Solve 3 quick problems: ' + mathSolved + ' / 3'}</Text>
            <Text style={T(32, C.text, { fontWeight: 'bold', textAlign: 'center' })}>{mathPrompt}</Text>
            <FieldBox error={mathError}>
              <Input key={mathPrompt} autoFocus value={mathAnswer} onChangeText={setMathAnswer} onSubmit={verifyMath} style={T(F.large, C.text) as any} />
            </FieldBox>
            <ActionButton label={mathSolved >= 2 ? 'turn alarm off' : 'next'} accent={C.red} onPress={verifyMath} />
          </View>
        ) : null}

        {interactive && wakeWatchVisible ? (
          <View style={{ gap: 10 }}>
            <Text style={T(F.title, C.green, { fontWeight: 'bold' })}>Wake check running</Text>
            <Text style={T(F.base, C.subtext)}>{'Keep using the computer until ' + wakeWatchDeadlineLabel + '. If input stops, the alarm rings again.'}</Text>
          </View>
        ) : null}

        {interactive ? (
          <View style={{ gap: 8 }}>
            <ActionButton
              glyph={Timeline.asleep ? '\uf185' : '\uf186'}
              label={Timeline.asleep ? 'wake up · slept ' + fmtMins(Timeline.sleptMins) : 'sleep'}
              accent={Timeline.asleep ? C.green : C.blue}
              onPress={() => { if (Timeline.asleep) { Timeline.wake(); SessionLock.forceDeactivate(); } else Timeline.sleep(); }}
            />
          </View>
        ) : null}

        {interactive && !Alarm.unlockBlocked ? <ActionButton glyph={'\uf011'} label="screen off" accent={C.subtext} onPress={screenOff} /> : null}

        {!interactive ? (
          <View style={{ gap: 8 }}>
            <Text numberOfLines={1} ellipsize style={T(F.small, C.muted, { textAlign: 'center' })}>{output || 'secondary screen'}</Text>
            <Text style={T(F.base, C.subtext, { textAlign: 'center' })}>controls are on the main screen</Text>
          </View>
        ) : null}
      </View>
      <Brackets width={panelW} height={cardH || 260} color={stateColor} />
    </View>
  );

  return (
    <View style={{ width, height, backgroundColor: C.base }}>
      <Grid width={width} height={height} />
      {/* state bloom, top right */}
      <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, width: 520, height: 520, borderRadius: 260, backgroundGradient: { angleDeg: 180, stops: [{ offset: 0, color: rgbaOf(stateColor, 0.1) }, { offset: 1, color: { r: 0, g: 0, b: 0, a: 0 } }] } } as any} />
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 4, backgroundColor: stateColor }} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: stateColor, opacity: 0.4 }} />

      {tab === 'lock' ? (
        <View style={{ position: 'absolute', left: 0, top: 0, width, height, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: panelW, gap: 18, alignItems: 'center' }}>
            <Text style={T(96, C.text, { fontWeight: 'bold', letterSpacing: 4, marginTop: CLOCK_TRIM })}>{hhmm(now)}</Text>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <Text style={T(F.base, C.subtext, { letterSpacing: 2 })}>{gregDate(now).toUpperCase()}</Text>
              <View style={{ paddingHorizontal: 9, paddingVertical: 4, backgroundColor: withAlpha(stateColor, 0.14), borderWidth: 2, borderColor: stateColor }}>
                <Text style={T(F.small, stateColor, { fontWeight: 'bold', letterSpacing: 2 })}>{stateLabel}</Text>
              </View>
            </View>
            <Text style={T(F.base, C.subtext, { width: panelW, textAlign: 'center', marginBottom: MSG_TRIM })}>{message}</Text>
            {countdownVisible ? <Text style={T(40, st === 'snoozed' ? C.yellow : C.text, { fontWeight: 'bold', width: panelW, textAlign: 'center' })}>{countdownLabel}</Text> : null}
            {card}
          </View>
        </View>
      ) : (
        <View style={{ position: 'absolute', left: 20, right: 20, top: 16 + 2 + 2, bottom: 64 }}>
          <View style={{ height: 12 + 0 }} />
        </View>
      )}

      {/* LOCK | ALARM tabs */}
      <View style={{ position: 'absolute', left: 20, top: 16, borderWidth: 2, borderColor: C.overlay, padding: 0, flexDirection: 'row', zIndex: 10 }}>
        {(['lock', 'alarm'] as const).map((t, i) => <TabSeg key={t} label={t} active={tab === t} first={i === 0} onPress={() => setTab(t)} />)}
      </View>

      {tab === 'alarm' ? <AlarmTabBox width={width} height={height} /> : null}

      {guardCover ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 64, backgroundColor: C.base, zIndex: 20 }}>
          <GuardPuzzle width={width} height={height - 68} alarm={OAlarm.guardAlarm} now={now} active />
        </View>
      ) : null}
      {OAlarm.guardTakeover && !guardOnThisScreen ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 4, backgroundColor: C.red, paddingHorizontal: 20, paddingVertical: 12, zIndex: 20 }}>
          <Text style={T(12, C.base, { fontWeight: 'bold', letterSpacing: 1.6 })}>GUARDED ALARM: ANSWER ITS PUZZLE ON THE OTHER SCREEN</Text>
        </View>
      ) : null}
      {OAlarm.stayUpAlarm && !OAlarm.guardTakeover && guardOnThisScreen ? (
        <View style={{ position: 'absolute', left: 24, bottom: 24, zIndex: 20 }}>
          <GuardStayUp alarm={OAlarm.stayUpAlarm} now={now} />
        </View>
      ) : null}

      <OpenCorner />
    </View>
  );
}

function AlarmTabBox({ width, height }: { width: number; height: number }) {
  // anchored below the tab bar (top 16 + its height + 12), 20 from the sides, 64 from the bottom
  const top = 16 + 4 + 35 + 12;
  return (
    <View style={{ position: 'absolute', left: 20, top, width: width - 40, height: height - top - 64 }}>
      <AlarmTab width={width - 40} height={height - top - 64} />
    </View>
  );
}

function TabSeg({ label, active, first, onPress }: { label: string; active: boolean; first: boolean; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ margin: 0, paddingHorizontal: 20, paddingVertical: 10, backgroundColor: active ? C.text : hov ? C.surface : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {first ? null : <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} />}
      <Text style={T(11, active ? C.base : C.subtext, { letterSpacing: 1.1, fontWeight: active ? 'bold' : 'normal' })}>{label.toUpperCase()}</Text>
    </Pressable>
  );
}

function OpenCorner() {
  const [hov, setHov] = useState(false);
  const fg = hov ? C.base : C.blue;
  return (
    <Pressable
      onPress={() => SessionLock.forceDeactivate()}
      onHoverChange={setHov}
      style={{ position: 'absolute', right: 24, bottom: 24, height: 32, paddingHorizontal: 12, borderWidth: 2, borderColor: C.blue, backgroundColor: hov ? C.blue : 'transparent', flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', zIndex: 30 }}
    >
      <Text style={T(F.large, fg)}>{'\uf09c'}</Text>
      <Text style={T(F.small, fg, { fontWeight: 'bold', letterSpacing: 2 })}>OPEN</Text>
    </Pressable>
  );
}
