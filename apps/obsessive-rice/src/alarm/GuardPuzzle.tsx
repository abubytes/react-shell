// modules/alarm/GuardPuzzle.qml: the guarded alarm's only way out. Shield state
// word, "RINGING FOR" clock, step boxes, the prompt (Anton numbers, spaced reverse
// characters, or a words passage coloured as it is typed), the answer box with
// RESET/SUBMIT, feedback, the fact grid and the practice buttons.
// Answers go through OAlarm.guardAnswer, a POST that is only logged in a dry run.
import { useEffect, useRef, useState } from 'react';
import { Input, Pressable, Text, View } from '@react-shell/core';
import { C, F, tint, withAlpha } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { OAlarm, callOAlarm, setOAlarm } from '../rice/oalarm.ts';
import { TintIcon } from '../ui/TintIcon.tsx';

const esc = (t: string) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const forgivenWords = (n: number) => (n <= 0 ? 0 : Math.max(1, Math.floor((n * 5) / 40)));
function wordDistance(a: string[], b: string[]) {
  let prev: number[] = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 0; i < a.length; i++) {
    const cur = [i + 1];
    for (let j = 0; j < b.length; j++) cur.push(Math.min(prev[j]! + (a[i] === b[j] ? 0 : 1), prev[j + 1]! + 1, cur[j]! + 1));
    prev = cur;
  }
  return prev[b.length]!;
}
function wordsView(prompt: string, typed: string, ink: string, band: string, soft: string, alert: string, ringing: boolean) {
  const target = prompt.split(' ');
  const got = String(typed || '').replace(/^\s+/, '').split(/\s+/);
  const cur = got.length - 1;
  const dim = tint(band, soft, 1);
  const badBg = ringing ? ink : alert;
  let html = '', errors = 0;
  for (let i = 0; i < target.length; i++) {
    if (i > 0) html += ' ';
    const w = target[i]!;
    const t = i <= cur ? got[i]! : '';
    for (let j = 0; j < w.length; j++) {
      const c = esc(w[j]!);
      if (i > cur || (i === cur && j >= t.length)) html += i === cur && j === t.length ? `<u><span foreground="${ink}">${c}</span></u>` : `<span foreground="${dim}">${c}</span>`;
      else if (j < t.length && t[j]!.toLowerCase() === w[j]) html += `<span foreground="${ink}">${c}</span>`;
      else { errors++; html += `<span background="${badBg}" foreground="${band}">${c}</span>`; }
    }
    if (i <= cur && t.length > w.length) { errors += t.length - w.length; html += `<span background="${badBg}" foreground="${band}">${esc(t.slice(w.length))}</span>`; }
  }
  const words = String(typed || '').trim().toLowerCase().split(/\s+/).filter((w) => w !== '');
  const endsSpace = /\s$/.test(String(typed || ''));
  const finishedN = endsSpace ? words.length : Math.max(0, words.length - 1);
  let wrong = 0;
  for (let i = 0; i < finishedN; i++) if (i >= target.length || words[i] !== target[i]) wrong++;
  const forgiven = forgivenWords(target.length);
  const passes = words.length > 0 && wordDistance(target, words) <= forgiven;
  const lastOk = words.length > 0 && words[words.length - 1] === target[target.length - 1];
  const finished = lastOk || (endsSpace && words.length >= target.length);
  return { html, at: Math.min(Math.max(cur, 0), target.length), total: target.length, errors, wrong, forgiven, passes, done: finished && passes };
}

function Btn({ label, h, bw, ink, band, onPress, live = true, icon, kbd }: { label: string; h: number; bw: number; ink: string; band: string; onPress: () => void; live?: boolean; icon?: string; kbd?: string }) {
  const [hov, setHov] = useState(false);
  const hot = hov && live;
  const fg = hot ? band : ink;
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ height: h, paddingHorizontal: kbd ? 22 : 16, borderWidth: bw, borderColor: ink, backgroundColor: hot ? ink : 'transparent', opacity: live ? 1 : 0.4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      {icon ? <TintIcon src={iconsPath + icon} color={fg} size={16} /> : null}
      <Text style={{ color: fg, fontFamily: F.mono, fontSize: kbd ? 16 : 12, fontWeight: 'bold', letterSpacing: kbd ? 2.2 : 1.6 }}>{label}</Text>
      {kbd ? <View style={{ borderWidth: 1, borderColor: fg, paddingHorizontal: 6, paddingVertical: 2 }}><Text style={{ color: fg, fontFamily: F.mono, fontSize: 10 }}>{kbd}</Text></View> : null}
    </Pressable>
  );
}

export function GuardPuzzle({ width, height, alarm, now, active }: { width: number; height: number; alarm: any; now: Date; active: boolean }) {
  const B = OAlarm;
  const ch = B.guardChallenge(alarm);
  const practice = !!B.isPractice(alarm);
  const ringing = !!alarm && alarm.state === 'ringing';
  const recheck = !!ch && ch.purpose === 'recheck';
  const reverseTask = !!ch && ch.kind === 'reverse';
  const wordsTask = !!ch && ch.kind === 'words';
  const [text, setTextState] = useState<string>(B.guardDraft || '');
  const accepted = useRef(text);
  const setText = (t: string) => { accepted.current = t; setTextState(t); if (B.guardDraft !== t) setOAlarm('guardDraft', t); };
  const chKey = ch ? ch.id + '/' + ch.step : '';
  useEffect(() => { setText(''); }, [chKey]);
  const nowMs = now.getTime();
  const lockLeftMs = Math.max(0, B.guardLockedUntilMs(alarm) - nowMs);
  const locked = lockLeftMs > 0;
  const quietLeftMs = B.guardQuietLeftMs(alarm, now);
  const duckFloor = B.guardDuckFloorPct(alarm);
  const deadlineLeftMs = ch && ch.deadline ? Math.max(0, new Date(ch.deadline).getTime() - nowMs) : -1;
  const promptText = !ch ? '' : reverseTask ? String(ch.prompt).replace(/^[^:]*:\s*/, '') : String(ch.prompt);
  const at = alarm ? new Date(alarm.ring_at).getTime() : 0;
  const bout = B.lastRingStartedAt ? new Date(B.lastRingStartedAt).getTime() : 0;
  const ringStartMs = bout > at ? bout : at;
  const fb = B.guardFeedback || { kind: '', text: '' };
  const inputHint = B.guardInputHint(ch, B.guardDraft);
  const mic = B.micMuteInfo();
  const ink = ringing ? C.base : C.text;
  const band = ringing ? C.red : C.base;
  const soft = ringing ? withAlpha(C.base, 0.62) : C.muted;
  const gapLine = ringing ? C.base : C.overlay;
  const alert = ringing ? C.base : C.red;
  const statewordPx = Math.round(Math.max(12, Math.min(width * 0.015, 17)));
  const promptPx = Math.round(Math.max(34, Math.min(width * 0.085, height * 0.17, 130)));
  const clockPx = Math.round(Math.max(30, Math.min(width * 0.05, height * 0.1, 84)));
  const colW = Math.min(width - 40, 1180);
  const roomy = height >= 620;
  const wv = wordsTask ? wordsView(String(ch.prompt), text, ink, band, soft, alert, ringing) : null;

  const submit = () => { if (locked || !ch) return; callOAlarm('guardAnswer', alarm, text, { id: ch.id, step: ch.step }); };
  const enter = () => {
    if (wordsTask && wv && !wv.passes) {
      setOAlarm('guardFeedback', { kind: 'invalid', text: wv.wrong > wv.forgiven ? wv.wrong + ' WRONG WORDS, ' + wv.forgiven + ' FORGIVEN  ·  CTRL+W DROPS A WORD, ESC CLEARS' : 'NOT FINISHED: KEEP TYPING (' + wv.forgiven + ' WRONG WORDS ARE FORGIVEN)' });
      return;
    }
    submit();
  };
  const clearRun = () => { setText(''); setOAlarm('guardFeedback', { kind: 'correct', text: 'CLEARED. START AGAIN FROM THE FIRST WORD' }); };
  const dropWord = () => { const t = text.replace(/\s+$/, ''); const cut = t.lastIndexOf(' '); setText(cut < 0 ? '' : t.slice(0, cut + 1)); };
  const onEdit = (t: string) => {
    if (locked) return;
    if (!wordsTask) t = t.slice(0, 64);
    if (wordsTask && t.length - accepted.current.length > 3) { setText(accepted.current); setOAlarm('guardFeedback', { kind: 'invalid', text: 'PASTE IS OFF: TYPE THE WORDS' }); return; }
    setText(t);
    callOAlarm('clearGuardFeedback');
    callOAlarm('guardTyping', alarm);
    if (wordsTask && wordsView(String(ch.prompt), t, ink, band, soft, alert, ringing).done) callOAlarm('guardAnswer', alarm, t, { id: ch.id, step: ch.step });
  };

  const facts: any[] = [];
  if (alarm && alarm.guard) {
    const g = alarm.guard;
    if (ringing && practice) {
      facts.push({ icon: 'kl-speaker.svg', k: 'TONE', v: B.wakeTone ? 'BIRDSONG, ONCE, QUIET' : 'ONE SOFT PING' }, { icon: 'kl-warn.svg', k: 'WRONG ANSWERS', v: String(g.strikes || 0), num: true }, { icon: 'kl-sunrise.svg', k: 'AFTER THIS', v: 'DONE, NO STAY-UP' });
    } else {
      if (ringing) {
        facts.push({ icon: 'kl-speaker.svg', k: 'TONE', v: quietLeftMs > 0 ? 'TURNED DOWN TO ' + duckFloor + '% WHILE YOU TYPE' : 'FULL UNTIL YOU TYPE' });
        facts.push({ icon: 'kl-warn.svg', k: 'WRONG ANSWERS', v: String(g.strikes || 0), num: true });
        if (g.relapses) facts.push({ icon: 'kl-bell-ring.svg', k: 'MISSED STAY-UP', v: 'RANG AGAIN ' + g.relapses + 'X', warn: true });
        facts.push({ icon: 'kl-sunrise.svg', k: 'AFTER THIS', v: 'STAY UP ' + g.stay_up_mins + ' MIN, ' + g.rechecks + ' CHECKS' });
      } else {
        facts.push({ icon: 'kl-clock.svg', k: 'STAY-UP LEFT', v: B.mmss(new Date(g.stay_up_until).getTime() - nowMs), num: true });
        facts.push({ icon: 'kl-check-circle.svg', k: 'CHECKS PASSED', v: (g.rechecks_done || 0) + '/' + g.rechecks, num: true });
        facts.push({ icon: 'kl-bell-ring.svg', k: 'IF MISSED', v: 'RINGS AGAIN, FULL PUZZLE', warn: true });
      }
      if (mic.text !== '') facts.push({ icon: 'kl-mic-off.svg', k: 'DISCORD', v: mic.text.replace(/^DISCORD /, ''), warn: mic.level === 'warn' });
    }
  }
  const cols = Math.max(1, Math.min(facts.length, Math.floor((colW + 1) / 221)));
  const cellW = (colW - 2 - (cols - 1)) / cols;
  const rows: any[][] = [];
  for (let i = 0; i < facts.length; i += cols) rows.push(facts.slice(i, i + cols));

  const lbl = alarm && alarm.label ? String(alarm.label).trim() : '';
  const word = practice ? 'PRACTICE PUZZLE' : recheck ? 'STAY-UP CHECK' : 'GUARDED ALARM';
  const sub = practice
    ? wordsTask ? 'A TEST RUN: NOTHING IS MUTED OR LOCKED. TYPE ALL ' + wv!.total + ' WORDS, OR END IT' : 'A TEST RUN: NOTHING IS MUTED OR LOCKED. SOLVE ALL ' + (ch ? ch.steps : 3) + ' TASKS, OR END IT'
    : recheck ? 'STILL UP? TYPE IT BEFORE THE CLOCK RUNS OUT OR IT RINGS AGAIN'
    : wordsTask ? 'IT RINGS UNTIL ALL ' + wv!.total + ' WORDS ARE TYPED RIGHT. THERE IS NO SNOOZE'
    : 'IT RINGS UNTIL ALL ' + (ch ? ch.steps : 3) + ' TASKS ARE RIGHT. THERE IS NO SNOOZE';
  const stepLine = !ch ? '' : wordsTask ? 'TYPE THE WORDS  ·  ' + wv!.at + ' / ' + wv!.total + '  ·  ' + wv!.wrong + ' WRONG OF ' + wv!.forgiven + ' FORGIVEN' : 'TASK ' + ch.step + ' OF ' + ch.steps + (reverseTask ? '  ·  TYPE THESE CHARACTERS BACKWARDS' : '  ·  WORK IT OUT, TYPE THE NUMBER');
  const placeholder = locked ? 'LOCKED  ' + B.mmss(lockLeftMs)
    : wordsTask ? (text === '' ? 'START TYPING  ·  ESC CLEARS  ·  CTRL+W DROPS A WORD' : wv!.at + ' / ' + wv!.total + ' WORDS' + (wv!.wrong > wv!.forgiven ? '  ·  TOO MANY WRONG: CTRL+W / ESC' : wv!.wrong > 0 ? '  ·  ' + wv!.wrong + '/' + wv!.forgiven + ' FORGIVEN, KEEP GOING' : ''))
    : reverseTask ? 'LAST CHARACTER FIRST' : 'YOUR ANSWER';
  const fbText = inputHint !== '' && !locked ? inputHint
    : locked ? (fb.kind === 'wrong' || fb.kind === 'locked' ? fb.text : 'WRONG ANSWER, NEW TASKS') + '  ·  ANSWERS LOCKED ' + B.mmss(lockLeftMs)
    : B.guardBusy ? 'CHECKING' : fb.kind === 'locked' ? '' : fb.text;
  const fbGood = fb.kind === 'correct' && !locked && inputHint === '';
  const wordsPx = Math.round(Math.max(20, Math.min(width * 0.024, height * 0.05, 40)));
  const inputW = Math.min(colW, 760);
  return (
    <View style={{ width, height, backgroundColor: band, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: 20, top: roomy ? 40 : 16, width: width - 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 8, paddingRight: 20 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <TintIcon src={iconsPath + 'kl-shield.svg'} color={ink} size={statewordPx + 4} />
              <Text numberOfLines={1} style={{ color: ink, fontFamily: F.mono, fontSize: statewordPx, fontWeight: 'bold', letterSpacing: statewordPx * 0.5 }}>{lbl ? word + '  ·  ' + lbl.toUpperCase() : word}</Text>
            </View>
            <Text numberOfLines={1} style={{ color: soft, fontFamily: F.mono, fontSize: 11, letterSpacing: 1.4 }}>{sub}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text style={{ color: soft, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.6 }}>{recheck ? 'ANSWER WITHIN' : 'RINGING FOR'}</Text>
            <Text style={{ color: recheck && deadlineLeftMs < 30000 ? alert : ink, fontFamily: F.display, fontSize: clockPx, lineHeight: 0.9 }}>{recheck ? B.mmss(deadlineLeftMs) : B.mmss(Math.max(0, nowMs - ringStartMs))}</Text>
          </View>
        </View>
        <View style={{ height: roomy ? 28 : 12 }} />
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {Array.from({ length: ch ? ch.steps : 0 }, (_, i) => (
              <View key={i} style={{ width: 14, height: 14, borderWidth: 2, borderColor: ink, backgroundColor: i < ch.step - 1 ? ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {i === ch.step - 1 ? <View style={{ width: 6, height: 6, backgroundColor: ink }} /> : null}
              </View>
            ))}
          </View>
          <Text style={{ color: ink, fontFamily: F.mono, fontSize: 12, fontWeight: 'bold', letterSpacing: 1.7 }}>{stepLine}</Text>
        </View>
        <View style={{ height: roomy ? 14 : 8 }} />
        {wordsTask ? (
          <Text markup style={{ width: colW, color: ink, fontFamily: F.mono, fontWeight: 'bold', fontSize: wordsPx, lineHeight: 1.35 }}>{wv!.html}</Text>
        ) : (
          <Text numberOfLines={2} style={{ width: colW, color: ink, fontFamily: reverseTask ? F.mono : F.display, fontWeight: reverseTask ? 'bold' : 'normal', fontSize: reverseTask ? Math.round(promptPx * 0.8) : promptPx, letterSpacing: reverseTask ? promptPx * 0.22 : promptPx * 0.02, lineHeight: reverseTask ? 1.0 : 0.95 }}>{promptText}</Text>
        )}
        <View style={{ height: roomy ? 22 : 10 }} />
        <View style={{ width: inputW, flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1, height: 64, borderWidth: 3, borderColor: ink, opacity: locked ? 0.55 : 1, justifyContent: 'center' }}>
            {text === '' || (wordsTask && !locked) ? (
              <View pointerEvents="none" style={{ position: 'absolute', left: 28 }}>
                <Text style={{ color: locked ? ink : soft, fontFamily: F.mono, fontSize: locked ? 22 : 14, fontWeight: locked ? 'bold' : 'normal', letterSpacing: 1.6 }}>{placeholder}</Text>
              </View>
            ) : null}
            {active && ch ? (
              <Input
                value={wordsTask ? text : text.toUpperCase()}
                onChangeText={(t) => onEdit(wordsTask ? t : t.toLowerCase())}
                onSubmit={enter}
                autoFocus
                // cursorDelegate: Rectangle { width: 3; color: ringing ? base : red; visible: !locked && !wordsTask }
                caretWidth={3} caretColor={locked || wordsTask ? 'transparent' : ringing ? C.base : C.red}
                onKeyDown={(e: any) => {
                  const k = String(e.key || '');
                  if (k === 'Escape' || (e.ctrlKey && k.toLowerCase() === 'u')) clearRun();
                  else if ((e.ctrlKey && k.toLowerCase() === 'w') || ((e.ctrlKey || e.altKey) && k === 'Backspace')) dropWord();
                  else if (practice && e.ctrlKey && k.toLowerCase() === 'r') callOAlarm('restartPractice', alarm);
                }}
                style={{ height: 58, paddingHorizontal: 16, backgroundColor: 'transparent', color: wordsTask ? withAlpha(ink, 0) : ink, fontFamily: F.mono, fontSize: 28, fontWeight: 'bold' }}
              />
            ) : null}
          </View>
          <Btn label="RESET  esc" h={64} bw={2} ink={ink} band={band} onPress={clearRun} />
          <Btn label="SUBMIT" kbd="enter" h={64} bw={3} ink={ink} band={band} live={!locked && !B.guardBusy} onPress={enter} />
        </View>
        <View style={{ height: 34, paddingTop: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', opacity: fbText ? 1 : 0 }}>
            <TintIcon src={iconsPath + (fb.kind === 'correct' ? 'kl-check-circle.svg' : 'kl-warn.svg')} color={fb.kind === 'correct' ? ink : alert} size={14} />
            <Text style={{ color: fbGood ? ink : alert, fontFamily: F.mono, fontSize: 12, fontWeight: 'bold', letterSpacing: 1.3 }}>{String(fbText || '')}</Text>
          </View>
        </View>
        <View style={{ height: roomy ? 12 : 2 }} />
        {facts.length ? (
          <View style={{ width: colW, backgroundColor: gapLine, padding: 1, gap: 1 }}>
            {rows.map((r, ri) => (
              <View key={ri} style={{ flexDirection: 'row', gap: 1, alignItems: 'flex-start' }}>
                {r.map((f, i) => (
                  <View key={i} style={{ width: cellW, backgroundColor: band, paddingHorizontal: 14, paddingVertical: 12, gap: 6 }}>
                    <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
                      <TintIcon src={iconsPath + f.icon} color={soft} size={13} />
                      <Text style={{ color: soft, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.6 }}>{f.k}</Text>
                    </View>
                    <Text numberOfLines={1} style={{ color: f.warn ? alert : ink, fontFamily: F.mono, fontSize: 13, letterSpacing: 0.8, fontWeight: f.warn || f.num ? 'bold' : 'normal' }}>{f.v}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ height: roomy ? 22 : 10 }} />
        {practice ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Btn label="NEW WORDS  ctrl+r" h={48} bw={2} ink={ink} band={band} onPress={() => callOAlarm('restartPractice', alarm)} />
            <Btn label="END PRACTICE" icon="kl-x.svg" h={48} bw={2} ink={ink} band={band} onPress={() => callOAlarm('dismiss', alarm.id)} />
          </View>
        ) : null}
        {ringing && !practice ? (
          <Text style={{ width: colW, color: soft, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>{'TYPING TURNS THE RING DOWN TO ' + duckFloor + '% AT ONCE. STOP FOR ' + B.guardDuckIdleS + 'S AND IT IS BACK TO FULL; AFTER THAT TYPING TAKES IT TO 30%'}</Text>
        ) : null}
      </View>
    </View>
  );
}
