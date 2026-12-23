// modules/limbo/HabitsTab.qml (tab 04): today's FingerBite check-in log in the
// KLAXON poster style: TODAY kicker, HABITS in Anton, rule, per-kind counts, WHEN list.
import { ScrollView, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { fingerToday } from '../rice/fingerbite.ts';
import { M } from './panes.tsx';

const KINDS = [
  { key: 'slip', label: 'SLIPS' }, { key: 'hold', label: 'HELD' }, { key: 'generic', label: 'GENERIC' }, { key: 'back', label: 'BACK' },
  { key: 'nails', label: 'NAILS' }, { key: 'lips', label: 'LIPS' }, { key: 'pluck', label: 'PLUCK' },
];
export function HabitsTab({ width, height }: { width: number; height: number }) {
  const counts = useStore(fingerToday, (s) => s.counts);
  const marks = useStore(fingerToday, (s) => s.marks);
  const titlePx = Math.max(48, Math.min(width * 0.1, 120));
  const inner = width - 40;
  return (
    <View style={{ width, height, paddingLeft: 20, paddingRight: 20, paddingTop: 40 }}>
      <M t="TODAY" color={C.subtext} size={15} bold ls={7.5} />
      <View style={{ height: 18 }} />
      <Text style={{ color: C.text, fontFamily: F.display, fontSize: titlePx, letterSpacing: -titlePx * 0.01, lineHeight: 0.85 }}>HABITS</Text>
      <View style={{ height: 22 }} />
      <View style={{ width: Math.min(460, inner * 0.7), height: 10, backgroundColor: C.subtext }} />
      <View style={{ height: 22 }} />
      <View style={{ flexDirection: 'row', gap: 24 }}>
        {KINDS.map((k) => (
          <View key={k.key} style={{ gap: 4 }}>
            <M t={k.label} color={C.muted} size={10} ls={1.4} />
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 36 }}>{String(counts?.[k.key] ?? 0)}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 28 }} />
      <M t="WHEN" color={C.muted} size={10} ls={1.6} />
      <View style={{ height: 8 }} />
      <ScrollView style={{ flex: 1, minHeight: 80 }}>
        {marks.map((m: any, i: number) => (
          <View key={i} style={{ height: 22, justifyContent: 'center' }}>
            <Text style={{ color: C.red, fontFamily: F.mono, fontSize: 13 }}>{(m.clock || '') + '  ' + (m.label || 'generic')}</Text>
          </View>
        ))}
        {!marks.length ? <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: 13 }}>NO SLIPS LOGGED TODAY</Text> : null}
      </ScrollView>
    </View>
  );
}
