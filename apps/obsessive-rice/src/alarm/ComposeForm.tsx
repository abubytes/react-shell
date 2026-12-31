// modules/alarm/ComposeForm.qml: NEW ALARM. WHEN / LABEL inputs, ONCE-DAILY,
// WAKEUP-REMINDER, guard, mic, stay-up minutes, sticky card and tone pickers in a
// 3-column grid (2 under 600px), the result line, ARM, the practice link and the
// global mic setting. ARM calls OAlarm.create, whose POST is a dry run in tests.
import { useEffect, useState } from 'react';
import { Input, Pressable, ScrollView, Text, View } from '@react-shell/core';
import { C, F } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { OAlarm, callOAlarm } from '../rice/oalarm.ts';
import { TintIcon } from '../ui/TintIcon.tsx';

const mono = (size: number, color: string, extra: any = {}) => ({ color, fontFamily: F.mono, fontSize: size, ...extra });

function KInput({ value, onChange, placeholder, dimmed, onSubmit, digits }: { value: string; onChange: (s: string) => void; placeholder: string; dimmed?: boolean; onSubmit: () => void; digits?: boolean }) {
  return (
    <View style={{ height: 42, borderWidth: 2, borderColor: C.border, opacity: dimmed ? 0.3 : 1, justifyContent: 'center' }}>
      {value === '' ? <View pointerEvents="none" style={{ position: 'absolute', left: 10 /* 12 from the outer edge, inside the 2px border */ }}><Text style={mono(12, C.muted, { letterSpacing: 1 })}>{placeholder}</Text></View> : null}
      {dimmed ? null : (
        <Input
          value={value}
          onChangeText={(t) => onChange(digits ? t.replace(/\D/g, '').slice(0, 3) : t.toUpperCase())}
          onSubmit={onSubmit}
          caretColor={C.red} caretWidth={2} // cursorDelegate: Rectangle { width: 2; color: red }
          style={{ height: 38, paddingHorizontal: 10, backgroundColor: 'transparent', color: C.text, fontFamily: F.mono, fontSize: 12, letterSpacing: 1 }}
        />
      )}
    </View>
  );
}

// QML item opacity multiplies down to every item (no layer): `op` goes on each painted piece
function Half({ label, on, op, onPress }: { label: string; on: boolean; op: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      {on ? <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: C.text, opacity: op }} /> : null}
      <Text style={mono(11, on ? C.base : C.muted, { fontWeight: on ? 'bold' : 'normal', letterSpacing: 1.1, opacity: op })}>{label}</Text>
    </Pressable>
  );
}
function KToggle({ left, right, leftOn, dimmed, onChosen }: { left: string; right: string; leftOn: boolean; dimmed?: boolean; onChosen: (left: boolean) => void }) {
  const op = dimmed ? 0.3 : 1;
  // KToggle.qml: a 2px border under a Row at margins 2 (the border does not inset it)
  return (
    <View pointerEvents={dimmed ? 'none' : 'auto'} style={{ height: 40 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: C.border, opacity: op }} />
      <View style={{ position: 'absolute', left: 2, top: 2, right: 2, bottom: 2, flexDirection: 'row' }}>
        <Half label={left} on={leftOn} op={op} onPress={() => onChosen(true)} />
        <Half label={right} on={!leftOn} op={op} onPress={() => onChosen(false)} />
      </View>
    </View>
  );
}
function Arrow({ t, onPress }: { t: string; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ width: 34, height: 36, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={mono(18, hov ? C.text : C.muted)}>{t}</Text>
    </Pressable>
  );
}
function KPicker({ value, dimmed, onStep }: { value: string; dimmed?: boolean; onStep: (by: number) => void }) {
  return (
    <View pointerEvents={dimmed ? 'none' : 'auto'} style={{ height: 40, borderWidth: 2, borderColor: C.border, flexDirection: 'row', alignItems: 'center', opacity: dimmed ? 0.3 : 1 }}>
      <Arrow t={'\u2039'} onPress={() => onStep(-1)} />
      <Pressable onPress={() => onStep(1)} style={{ flex: 1, alignItems: 'center' }}>
        <Text numberOfLines={1} style={mono(11, C.text, { fontWeight: 'bold', letterSpacing: 1.1 })}>{value}</Text>
      </Pressable>
      <Arrow t={'\u203a'} onPress={() => onStep(1)} />
    </View>
  );
}
function Field({ label, width, children }: { label: string; width?: number; children: any }) {
  return (
    <View style={{ width, gap: 5 }}>
      <Text style={mono(10, C.muted, { letterSpacing: 1.6 })}>{label}</Text>
      {children}
    </View>
  );
}

export function ComposeForm({ width, height }: { width: number; height: number }) {
  const B = OAlarm;
  const [daily, setDaily] = useState(false);
  const [wakeup, setWakeup] = useState(true);
  const [guard, setGuard] = useState(false);
  const [sticky, setSticky] = useState(false);
  const [tone, setTone] = useState('');
  const [keepMic, setKeepMic] = useState(false);
  const [when, setWhen] = useState('');
  const [label, setLabel] = useState('');
  const [stayUp, setStayUp] = useState('');
  const guardOn = guard && wakeup;
  const canSticky = !guardOn && B.hasCapability('display_sticky');
  const canTone = !guardOn && B.hasCapability('custom_tone');
  const stickyOn = sticky && canSticky;
  const toneChoices = [''].concat(B.tones || []);
  useEffect(() => { callOAlarm('refreshStateIfStale'); }, []);
  useEffect(() => { if (B.hasCapability('custom_tone')) callOAlarm('refreshTones'); }, [B.stateSeen]);
  useEffect(() => { if (guardOn) callOAlarm('refreshStateIfStale'); }, [guardOn]);
  const arm = () => {
    const w = when.trim();
    if (!w) return;
    let guardOpts: any = null;
    if (guardOn) {
      const mins = parseInt(stayUp.trim(), 10);
      guardOpts = isNaN(mins) || mins < 1 ? {} : { stay_up_mins: mins };
      if (keepMic) guardOpts.keep_mic = true;
    }
    callOAlarm('create', w, label.trim(), daily ? 'recurring' : 'once', wakeup ? 'insistent' : 'polite', wakeup && !stickyOn ? 'nap' : 'none', guardOpts, (ok: boolean) => { if (ok) setWhen(''); }, { display: stickyOn ? 'sticky' : '', tone: canTone ? tone : '' });
  };
  const r = B.createResult || { kind: '', text: '', warnings: [] };
  let resultLine = '';
  if (r.kind === 'fault') resultLine = r.text;
  else if (guardOn && B.daemonTooOld) resultLine = B.tooOldText + ': A GUARDED ALARM CANNOT BE SET';
  else if (r.kind === 'ok') resultLine = [r.text].concat((r.warnings || []).map((w: any) => String(w).toUpperCase())).filter((s: string) => s !== '').join('  ·  ');
  else if (guardOn && B.speakerWarning) resultLine = B.speakerWarningText;
  const resultBad = r.kind === 'fault' || (guardOn && (B.daemonTooOld || B.speakerWarning)) || (r.kind === 'ok' && (r.warnings || []).length > 0);
  const inner = width - 40;
  const cols = inner >= 600 ? 3 : 2;
  const cellW = (inner - 12 * (cols - 1)) / cols;
  const [armHov, setArmHov] = useState(false);
  const [prHov, setPrHov] = useState(false);
  const fields = [
    <Field key="when" label="WHEN" width={cellW}><KInput value={when} onChange={setWhen} placeholder="5H / 6AM" onSubmit={arm} /></Field>,
    <Field key="label" label="LABEL" width={cellW}><KInput value={label} onChange={setLabel} placeholder="OPTIONAL" onSubmit={arm} /></Field>,
    <Field key="rep" label="REPEAT" width={cellW}><KToggle left="ONCE" right="DAILY" leftOn={!daily} onChosen={(l) => setDaily(!l)} /></Field>,
    <Field key="cls" label="CLASS" width={cellW}><KToggle left="WAKEUP" right="REMINDER" leftOn={wakeup} onChosen={setWakeup} /></Field>,
    <Field key="g" label="GUARD · PUZZLE + STAY UP" width={cellW}><KToggle left="OFF" right="GUARDED" leftOn={!guardOn} dimmed={!wakeup} onChosen={(l) => setGuard(!l)} /></Field>,
    <Field key="mic" label="DISCORD MIC · THIS ALARM" width={cellW}><KToggle left="MUTE" right="KEEP ON" leftOn={!keepMic} dimmed={!guardOn} onChosen={(l) => setKeepMic(!l)} /></Field>,
    <Field key="su" label="STAY UP · MINUTES" width={cellW}><KInput value={stayUp} onChange={setStayUp} placeholder="30" dimmed={!guardOn} digits onSubmit={arm} /></Field>,
    <Field key="show" label="SHOW AS" width={cellW}><KToggle left="FULL SCREEN" right="STICKY CARD" leftOn={!stickyOn} dimmed={!canSticky} onChosen={(l) => setSticky(!l)} /></Field>,
    <Field key="tone" label="TONE" width={cellW}><KPicker value={canTone && tone !== '' ? tone.toUpperCase() : 'DEFAULT'} dimmed={!canTone} onStep={(by) => { const n = toneChoices.length; setTone(toneChoices[(Math.max(0, toneChoices.indexOf(tone)) + by + n) % n]!); }} /></Field>,
  ];
  return (
    <ScrollView style={{ width, height }}>
      <View style={{ paddingLeft: 20, paddingRight: 20, paddingTop: 24, paddingBottom: 24 }}>
        <Text style={mono(10, C.muted, { fontWeight: 'bold', letterSpacing: 2 })}>NEW ALARM</Text>
        <View style={{ height: 14 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 12 } as any}>{fields}</View>
        <View style={{ height: resultLine ? 10 : 16 }} />
        {resultLine ? <Text style={mono(11, resultBad ? C.red : C.text, { fontWeight: 'bold', letterSpacing: 1.3, paddingBottom: 10 })}>{resultLine}</Text> : null}
        <Pressable onPress={arm} onHoverChange={setArmHov} style={{ height: 44, borderWidth: 2, borderColor: armHov ? C.red : C.text, backgroundColor: armHov ? C.red : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <TintIcon src={iconsPath + 'kl-bell.svg'} color={armHov ? C.base : C.text} size={15} />
          <Text style={mono(13, armHov ? C.base : C.text, { fontWeight: 'bold', letterSpacing: 3.3 })}>ARM</Text>
        </Pressable>
        <View style={{ height: 10 }} />
        <Pressable onPress={() => callOAlarm('startPractice')} onHoverChange={setPrHov} style={{ alignSelf: 'center' }}>
          <Text style={mono(10, prHov ? C.red : C.muted, { fontWeight: 'bold', letterSpacing: 1.6 })}>TRY THE GUARD PUZZLE NOW  ·  PRACTICE, NOTHING LOCKED</Text>
        </Pressable>
        {B.micMuteSwitchable ? (
          <View style={{ paddingTop: 14 }}>
            <Field label="SETTING · DISCORD MIC WHILE A GUARD SOUNDS">
              <KToggle left="MUTE" right="NEVER MUTE" leftOn={!!B.micMuteOn} onChosen={(l) => callOAlarm('setMicMute', l)} />
            </Field>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
