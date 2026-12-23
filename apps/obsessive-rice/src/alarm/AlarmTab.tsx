// modules/alarm/AlarmTab.qml (limbo tab 06): hero at 52% height, a 2px rule, then
// the alarm list (60%), a 2px rule and the compose form (40%).
import { View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C } from '../theme.ts';
import { clock } from '../rice/services.ts';
import { OAlarm, alarmFile, oalarmVersion } from '../rice/oalarm.ts';
import { KlaxonHero } from './KlaxonHero.tsx';
import { AlarmList } from './AlarmList.tsx';
import { ComposeForm } from './ComposeForm.tsx';

export function useOAlarm() {
  useStore(oalarmVersion, (s) => s.v);
  useStore(alarmFile, (s) => s.data);
  return useStore(clock, (s) => s.now);
}

export function AlarmTab({ width, height }: { width: number; height: number }) {
  const now = useOAlarm();
  const heroH = Math.round(height * 0.52);
  const lowH = Math.max(0, height - heroH - 2);
  const listW = width * 0.6 - 1;
  return (
    <View style={{ width, height }}>
      <KlaxonHero width={width} height={heroH} alarm={OAlarm.focusAlarm} now={now} live />
      <View style={{ height: 2, backgroundColor: C.text }} />
      <View style={{ flexDirection: 'row', height: lowH }}>
        <AlarmList width={listW} height={lowH} now={now} />
        <View style={{ width: 2, backgroundColor: C.text }} />
        <ComposeForm width={width * 0.4 - 1} height={lowH} />
      </View>
    </View>
  );
}
