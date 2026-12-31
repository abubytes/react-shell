// Clock.qml: Arabic-Indic 12h digits that flip (360 ms) when they change, م/ص, Levantine date.
import { useEffect, useRef } from 'react';
import { View } from '@react-shell/core';
import { useAnimatedStyle, useAnimatedValue, withTiming, Easing } from '@react-shell/animation';
import { useStore } from '@react-shell/services';
import { C, F, arabicDigits } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { clock, clockMinute } from '../rice/services.ts';

const LEVANT = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const gregArabic = (d: Date) => `${DAYS[d.getDay()]}، ${arabicDigits(d.getDate())} ${LEVANT[d.getMonth()]} ${arabicDigits(d.getFullYear())}`;

function DigitBox({ digit }: { digit: string }) {
  const prev = useRef(digit);
  const shown = useRef(digit);
  const p = useAnimatedValue(1);
  if (digit !== shown.current) {
    prev.current = shown.current;
    shown.current = digit;
  }
  useEffect(() => {
    if (prev.current === digit) return;
    p.value = 0;
    p.animate(withTiming(1, { duration: 360, easing: Easing.inOut(Easing.cubic) }));
  }, [digit, p]);
  const ghost = useAnimatedStyle(() => ({ opacity: p.value >= 1 ? 0 : 1 - p.value, transform: { translateY: -26 * p.value } }), [p]);
  const curr = useAnimatedStyle(() => ({ transform: { translateY: 26 * (1 - p.value) } }), [p]);
  const txt = { color: C.red, fontSize: F.large, fontFamily: F.mono, fontWeight: 'medium' as const };
  return (
    <View style={{ width: 16, height: 26, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 16, height: 26, alignItems: 'center', justifyContent: 'center' }} animatedStyle={ghost}>
        <T {...{ color: txt.color, size: txt.fontSize, family: txt.fontFamily, weight: txt.fontWeight }} style={{ width: 16, textAlign: 'center' }} qtPos>{prev.current}</T>
      </View>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 16, height: 26, alignItems: 'center', justifyContent: 'center' }} animatedStyle={curr}>
        <T {...{ color: txt.color, size: txt.fontSize, family: txt.fontFamily, weight: txt.fontWeight }} style={{ width: 16, textAlign: 'center' }} qtPos>{digit}</T>
      </View>
    </View>
  );
}

export function TimeClock() {
  const { now } = useStore(clockMinute);
  let h = now.getHours() % 12;
  if (h === 0) h = 12;
  const hh = arabicDigits(String(h).padStart(2, '0'));
  const mm = arabicDigits(String(now.getMinutes()).padStart(2, '0'));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {/* Row { layoutDirection: RightToLeft }: digits first => drawn right, suffix left */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <T color={C.subtext} family={F.arabic} size={F.base} exact qtPos>
          {now.getHours() < 12 ? 'ص' : 'م'}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <DigitBox digit={hh[0]!} />
          <DigitBox digit={hh[1]!} />
          <T color={C.red} family={F.mono} size={F.large} weight="medium" exact qtPos>
            :
          </T>
          <DigitBox digit={mm[0]!} />
          <DigitBox digit={mm[1]!} />
        </View>
      </View>
      <View style={{ width: 18 }} />
      <T color={C.subtext} family={F.arabic} size={F.base + 1} exact>
        {gregArabic(now)}
      </T>
    </View>
  );
}
export { clock };
