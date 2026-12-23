// modules/alarm/AlarmList.qml: ALARMS (n), then "alarms" and "prayers" groups with
// collapsible headers (klaxon-groups.json), one row per alarm: state or prayer icon,
// Anton time, label, countdown, then the tag row. The focus alarm row is inverted.
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from '@react-shell/core';
import { C, F, prayerKeyOf, withAlpha } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { OAlarm, callOAlarm, setOAlarm } from '../rice/oalarm.ts';
import { TintIcon } from '../ui/TintIcon.tsx';

const stateKlIcon = (a: any) => (!a ? 'kl-bell.svg' : a.state === 'ringing' ? 'kl-bell-ring.svg' : a.state === 'snoozed' ? 'kl-snooze.svg' : a.state === 'dismissed' ? 'kl-check-circle.svg' : 'kl-bell.svg');

function GroupHeader({ name, count, open, onToggle }: { name: string; count: number; open: boolean; onToggle: () => void }) {
  const [hov, setHov] = useState(false);
  const ink = hov ? C.text : C.muted;
  return (
    <Pressable onPress={onToggle} onHoverChange={setHov} style={{ height: 34, paddingLeft: 20, paddingRight: 20, paddingTop: 16 }}>
      <View style={{ height: 10, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 8, height: 8, backgroundColor: open ? ink : 'transparent', borderWidth: 2, borderColor: ink }} />
        <View style={{ width: 10 }} />
        <Text style={{ color: ink, fontFamily: F.mono, fontSize: 10, fontWeight: 'bold', letterSpacing: 2 }}>{name.toUpperCase()}</Text>
        <View style={{ width: 6 }} />
        <Text style={{ color: C.text, fontFamily: F.mono, fontSize: 10, fontWeight: 'bold', letterSpacing: 2 }}>{'(' + count + ')'}</Text>
        <View style={{ width: 10 }} />
        <View style={{ flex: 1, height: 1, backgroundColor: C.overlay }} />
      </View>
    </Pressable>
  );
}

function Tag({ icon, text, tint }: { icon: string; text: string; tint: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
      <TintIcon src={iconsPath + icon} color={tint} size={12} />
      <Text style={{ color: tint, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>{text}</Text>
    </View>
  );
}

function AlarmRow({ a, now }: { a: any; now: Date }) {
  const B = OAlarm;
  const [hov, setHov] = useState(false);
  const sel = !!B.focusAlarm && a.id === B.focusAlarm.id;
  const stateColor = a.state === 'ringing' ? C.red : a.state === 'snoozed' ? C.subtext : a.state === 'dismissed' ? C.muted : C.text;
  const ink = sel ? C.base : C.text;
  const soft = C.muted;
  const pkey = B.isPrayer(a) ? prayerKeyOf(a.source && a.source.key ? a.source.key : a.label) : '';
  const showPrayer = pkey !== '' && a.state !== 'ringing';
  const warns: string[] = B.warningsFor(a);
  return (
    <Pressable onPress={() => setOAlarm('selectedId', a.id)} onHoverChange={setHov} style={{ backgroundColor: sel ? C.text : hov ? C.surface : 'transparent', paddingLeft: 20, paddingRight: 20, paddingTop: 14, paddingBottom: 14, gap: 4 }}>
      <View style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 34 }}>
          {showPrayer ? <Image src={`${iconsPath}prayer/${pkey}.svg`} width={22} height={22} style={{ marginLeft: -1, opacity: a.state === 'dismissed' ? 0.45 : 1 }} /> : <TintIcon src={iconsPath + stateKlIcon(a)} color={sel ? C.base : stateColor} size={19} />}
        </View>
        <Text style={{ color: ink, fontFamily: F.display, fontSize: 24, letterSpacing: 0.7 }}>{String(B.clockOf(a.ring_at))}</Text>
        <View style={{ width: 10 }} />
        <Text numberOfLines={1} style={{ flex: 1, color: ink, fontFamily: F.mono, fontSize: 12, letterSpacing: 1.2 }}>{String(a.label || a.raw_when).toUpperCase()}</Text>
        <View style={{ width: 10 }} />
        <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 12 }}>{String(B.rowCountdownText(a, now))}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 16, overflow: 'hidden' }}>
        <Text style={{ color: soft, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.2 }}>{(B.classOf(a) + ' · ' + B.stateWord(a)).toUpperCase()}</Text>
        {B.isGuarded(a) ? <Tag icon="kl-shield.svg" text={!a.guard ? '' : B.guardActive(a) && a.state === 'snoozed' ? 'GUARD ' + (a.guard.rechecks_done || 0) + '/' + a.guard.rechecks : B.guardLocked(a, now) ? 'GUARD · LOCKED' : 'GUARD'} tint={!sel && a.state === 'waiting' && B.guardLocked(a, now) ? C.red : soft} /> : null}
        {B.isSticky(a) ? <Tag icon="kl-note.svg" text="STICKY" tint={soft} /> : null}
        {a.tone_name ? <Tag icon={a.tone_problem ? 'kl-warn.svg' : 'kl-speaker.svg'} text={String(a.tone_name).toUpperCase()} tint={!sel && a.tone_problem ? C.red : soft} /> : null}
        {a.kind === 'recurring' ? <Tag icon="kl-repeat.svg" text="DAILY" tint={soft} /> : null}
        {a.source ? <Tag icon="kl-terminal.svg" text={(a.source.id + ':' + a.source.key).toUpperCase()} tint={soft} /> : null}
        {B.napSnoozed(a) ? <Tag icon="kl-zzz.svg" text={'NAP ' + (a.snooze ? a.snooze.good_naps : 0) + '/3'} tint={soft} /> : null}
        {warns.length ? <Tag icon="kl-warn.svg" text={warns.join('; ').toUpperCase()} tint={sel ? soft : C.orange} /> : null}
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: withAlpha(C.overlay, 0.55) }} />
    </Pressable>
  );
}

export function AlarmList({ width, height, now }: { width: number; height: number; now: Date }) {
  const B = OAlarm;
  const list: any[] = B.sortedAlarms || [];
  const regs = list.filter((a) => !B.isPrayer(a));
  const prayers = list.filter((a) => B.isPrayer(a));
  const group = (name: string, items: any[], collapsed: boolean) =>
    items.length ? [<GroupHeader key={'h' + name} name={name} count={items.length} open={!collapsed} onToggle={() => callOAlarm('toggleGroup', name)} />, ...(collapsed ? [] : items.map((a) => <AlarmRow key={a.id} a={a} now={now} />))] : [];
  return (
    <View style={{ width, height }}>
      <View style={{ height: 40, flexDirection: 'row', paddingLeft: 20, paddingTop: 16, gap: 6 }}>
        <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 10, fontWeight: 'bold', letterSpacing: 2 }}>ALARMS</Text>
        <Text style={{ color: C.text, fontFamily: F.mono, fontSize: 10, fontWeight: 'bold', letterSpacing: 2 }}>{list.length ? '(' + list.length + ')' : ''}</Text>
      </View>
      <ScrollView style={{ height: height - 40 }}>
        {group('alarms', regs, !!B.groupAlarmsCollapsed)}
        {group('prayers', prayers, !!B.groupPrayersCollapsed)}
      </ScrollView>
      {!list.length ? <Text style={{ position: 'absolute', left: 20, top: 48, opacity: 0.5, color: C.text, fontFamily: F.mono, fontSize: 12, letterSpacing: 1.2 }}>NOTHING ARMED</Text> : null}
    </View>
  );
}
