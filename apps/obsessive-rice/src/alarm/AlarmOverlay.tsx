// modules/alarm/AlarmOverlay.qml + KlaxonTakeover.qml + StickyAlarm.qml + GuardStayUp.qml.
// Per screen except the info strip: a full-screen overlay while an alarm rings,
// a guard takes over or the manager is open (oalarm toggle); otherwise a centred
// sticky card for a sticky alarm, and a bottom-right STAY UP chip during stay-up.
// Every action goes through OAlarm (non-GET requests are dry-run in tests).
import { useState } from 'react';
import { Pressable, Surface, Text, View } from '@react-shell/core';
import { C, F } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { OAlarm, callOAlarm, setOAlarm } from '../rice/oalarm.ts';
import { TintIcon } from '../ui/TintIcon.tsx';
import { useOAlarm } from './AlarmTab.tsx';
import { KlaxonHero, heroGeometry, type HeroMeasure } from './KlaxonHero.tsx';
import { AlarmList } from './AlarmList.tsx';
import { ComposeForm } from './ComposeForm.tsx';
import { GuardPuzzle } from './GuardPuzzle.tsx';

function Kbd({ keys, action, dimmed }: { keys: string; action: string; dimmed?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', opacity: dimmed ? 0.35 : 1 }}>
      {keys.split(' ').map((k) => (
        <View key={k} style={{ borderWidth: 1, borderColor: C.muted, paddingHorizontal: 7, paddingVertical: 2 }}>
          <Text style={{ color: C.text, fontFamily: F.mono, fontSize: 10 }}>{k}</Text>
        </View>
      ))}
      <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>{action}</Text>
    </View>
  );
}
const Rule = () => <View style={{ height: 2, backgroundColor: C.text }} />;

function moveSelection(delta: number) {
  const items = OAlarm.sortedAlarms || [];
  if (!items.length) return;
  let i = 0;
  for (let k = 0; k < items.length; ++k) if (items[k].id === OAlarm.selectedId) { i = k; break; }
  i = Math.max(0, Math.min(items.length - 1, i + delta));
  setOAlarm('selectedId', items[i].id);
}

function KlaxonTakeover({ width, height, now, shown }: { width: number; height: number; now: Date; shown: boolean }) {
  const B = OAlarm;
  const guardMode = !!B.guardTakeover;
  const ringingLock = !!B.anyRinging || guardMode;
  const m = /:(\d+)\/?$/.exec(B.apiBase || '');
  const port = m ? ':' + m[1] : '';
  const [meas, setMeas] = useState<HeroMeasure | null>(null);
  const heroH = Math.max(0, Math.min(heroGeometry(width, B.focusAlarm, now, true, meas).natural, height - 58 - 40 - 2 * 3 - 140));
  const lowH = Math.max(0, height - 58 - heroH - 2 * 3 - 40);
  return (
    <View style={{ width, height }}>
      <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, flex: 1 }}>
          <Text style={{ color: C.text, fontFamily: F.display, fontSize: 22, letterSpacing: 0.4 }}>OBSESSIVE-ALARM</Text>
          <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.4, marginBottom: 5 }}>KLAXON</Text>
        </View>
        <View style={{ width: 8, height: 8, backgroundColor: B.daemonReachable ? C.green : C.red }} />
        <View style={{ width: 8 }} />
        <Text style={{ color: B.daemonReachable ? C.green : C.red, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.4 }}>{B.daemonReachable ? 'DAEMON ' + port + ' · LIVE' : 'DAEMON UNREACHABLE'}</Text>
      </View>
      <Rule />
      {guardMode ? (
        <GuardPuzzle width={width} height={height - 58 - 40 - 4} alarm={B.guardAlarm} now={now} active={shown} />
      ) : (
        <>
          <KlaxonHero width={width} height={heroH} alarm={B.focusAlarm} now={now} live={shown} takeover onMeasure={setMeas} />
          <Rule />
          <View style={{ flexDirection: 'row', height: lowH }}>
            <AlarmList width={width * 0.6 - 1} height={lowH} now={now} />
            <View style={{ width: 2, backgroundColor: C.text }} />
            <ComposeForm width={width * 0.4 - 1} height={lowH} />
          </View>
        </>
      )}
      <Rule />
      <View style={{ height: 40, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 }}>
        {guardMode ? (
          <View style={{ flexDirection: 'row', gap: 18, alignItems: 'center', flex: 1 }}>
            <Kbd keys="enter" action="SUBMIT ANSWER" />
            <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>{B.isPractice(B.guardAlarm) ? 'PRACTICE · NOTHING IS LOCKED · END PRACTICE LEAVES IT' : 'NO SNOOZE · NO DISMISS · THE PUZZLE IS THE ONLY WAY OUT'}</Text>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 18, alignItems: 'center', flex: 1 }}>
            <Kbd keys="s" action="SNOOZE" />
            <Kbd keys="x" action="CANCEL" />
            <Kbd keys="j k" action="VISIT" />
            <Kbd keys="a" action="COMPOSE" />
            <Kbd keys="esc" action="CLOSE" dimmed={ringingLock} />
          </View>
        )}
        <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>KLAXON · OALARM</Text>
      </View>
    </View>
  );
}

function StickyAction({ icon, label, danger, onPress }: { icon: string; label: string; danger?: boolean; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  const fill = danger ? C.red : C.text;
  const ink = hov ? C.base : C.text;
  return (
    <Pressable onPress={onPress} onHoverChange={setHov} style={{ flex: 1, height: 52, borderWidth: 2, borderColor: hov ? fill : C.text, backgroundColor: hov ? fill : 'transparent', flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' }}>
      <TintIcon src={iconsPath + icon} color={ink} size={18} />
      <Text style={{ color: ink, fontFamily: F.mono, fontSize: 14, fontWeight: 'bold', letterSpacing: 1.7 }}>{label}</Text>
    </Pressable>
  );
}
function StickyAlarm({ alarm, now }: { alarm: any; now: Date }) {
  const B = OAlarm;
  const label = String(alarm.label || '').trim();
  const title = label !== '' ? label : String(alarm.raw_when);
  const arabic = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(title);
  const waiting = Math.max(0, (B.stickyRinging || []).length - 1);
  const note = B.lastError ? String(B.lastError).toUpperCase() : alarm.tone_problem ? 'TONE "' + alarm.tone_name + '" NOT PLAYED: ' + String(alarm.tone_problem).toUpperCase() + '  ·  DEFAULT TONE INSTEAD' : '';
  return (
    <View style={{ width: 480, backgroundColor: C.base, borderWidth: 2, borderColor: C.red, padding: 20, gap: 16 }}>
      <View style={{ height: 18, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <TintIcon src={iconsPath + 'kl-bell-ring.svg'} color={C.red} size={16} />
        <Text style={{ flex: 1, color: C.subtext, fontFamily: F.mono, fontSize: 12, fontWeight: 'bold', letterSpacing: 1.4 }}>{B.clockOf(alarm.ring_at) + (waiting > 0 ? '  ·  ' + waiting + ' MORE WAITING' : '')}</Text>
        <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 12 }}>{B.mmss(Math.max(0, now.getTime() - new Date(alarm.ringing_since || alarm.ring_at).getTime()))}</Text>
      </View>
      <Text numberOfLines={5} style={{ color: C.text, fontFamily: arabic ? F.arabic : F.mono, fontSize: arabic ? 24 : 21, fontWeight: 'bold' }}>{title}</Text>
      {note ? <Text style={{ color: C.red, fontFamily: F.mono, fontSize: 11, letterSpacing: 0.9 }}>{note}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <StickyAction icon="kl-snooze.svg" label={'SNOOZE ' + B.nextSnoozeMin(alarm) + 'M'} onPress={() => callOAlarm('snooze', alarm.id)} />
        <StickyAction icon="kl-x.svg" label="DISMISS" danger onPress={() => callOAlarm('dismiss', alarm.id)} />
      </View>
    </View>
  );
}

export function GuardStayUp({ alarm, now }: { alarm: any; now: Date }) {
  const B = OAlarm;
  const [hov, setHov] = useState(false);
  const g = alarm.guard || null;
  const mic = B.micMuteInfo();
  const leftMs = g && g.stay_up_until ? new Date(g.stay_up_until).getTime() - now.getTime() : 0;
  const absence = B.guardAbsence(alarm, now);
  const micro = (t: string, color: string = C.muted, bold = false) => <Text style={{ color, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.4, fontWeight: bold ? 'bold' : 'normal' }}>{t}</Text>;
  return (
    <Pressable onPress={() => setOAlarm('managerOpen', true)} onHoverChange={setHov} style={{ height: 34, paddingHorizontal: 12, borderWidth: 2, borderColor: absence.show ? C.red : C.text, backgroundColor: hov ? C.surface : C.base, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
      <TintIcon src={iconsPath + 'kl-shield.svg'} color={C.text} size={14} />
      {micro('STAY UP', C.text, true)}
      <Text style={{ color: C.text, fontFamily: F.mono, fontSize: 13, fontWeight: 'bold' }}>{B.mmss(leftMs)}</Text>
      {micro('CHECKS ' + (g ? (g.rechecks_done || 0) + '/' + g.rechecks : ''))}
      {absence.show ? micro(absence.text, C.red, !!absence.urgent) : null}
      {mic.text !== '' ? <TintIcon src={iconsPath + 'kl-mic-off.svg'} color={mic.level === 'warn' ? C.red : C.muted} size={13} /> : null}
      {mic.text !== '' ? micro(mic.text.replace(/^DISCORD /, ''), mic.level === 'warn' ? C.red : C.muted) : null}
    </Pressable>
  );
}

/** One per non-info screen (shell.qml's alarmComponent). */
export function AlarmOverlay({ output, width, height }: { output: string; width: number; height: number }) {
  const now = useOAlarm();
  const B = OAlarm;
  const shown = !!(B.anyRinging || B.managerOpen || B.guardTakeover);
  const ringingLock = !!(B.anyRinging || B.guardTakeover);
  const [box, setBox] = useState({ w: width, h: height });
  if (shown) {
    return (
      <Surface
        output={output}
        namespace="oalarm"
        layer="overlay"
        anchor={{ top: true, bottom: true, left: true, right: true }}
        exclusiveZone={0}
        keyboardInteractivity={ringingLock ? 'exclusive' : 'on_demand'}
        onKeyDown={(e: any) => {
          if (B.guardTakeover) return;
          const k = String(e.key || '').toLowerCase();
          if (k === 'j') moveSelection(1);
          else if (k === 'k') moveSelection(-1);
          else if (k === 't') callOAlarm('startPractice');
          else if (k === 's') { if (B.focusAlarm && B.canSnooze(B.focusAlarm)) callOAlarm('snooze', B.focusAlarm.id); }
          else if (k === 'x') { if (B.focusAlarm && B.canDismiss(B.focusAlarm)) callOAlarm('dismiss', B.focusAlarm.id); }
          else if (k === 'escape') { if (!ringingLock) setOAlarm('managerOpen', false); }
        }}
      >
        <View style={{ flex: 1, backgroundColor: C.base }} onLayout={(r) => { if (Math.abs(r.width - box.w) > 0.5 || Math.abs(r.height - box.h) > 0.5) setBox({ w: r.width, h: r.height }); }}>
          <KlaxonTakeover width={box.w} height={box.h} now={now} shown={shown} />
        </View>
      </Surface>
    );
  }
  return (
    <>
      {B.stickyAlarm ? (
        <Surface output={output} namespace="oalarm-sticky" layer="overlay" anchor={{}} exclusiveZone={-1} keyboardInteractivity="none">
          <StickyAlarm alarm={B.stickyAlarm} now={now} />
        </Surface>
      ) : null}
      {B.stayUpAlarm ? (
        <Surface output={output} namespace="oalarm-stayup" layer="top" anchor={{ bottom: true, right: true }} margin={{ bottom: 12, right: 12 }} exclusiveZone={-1} keyboardInteractivity="none">
          <GuardStayUp alarm={B.stayUpAlarm} now={now} />
        </Surface>
      ) : null}
    </>
  );
}
