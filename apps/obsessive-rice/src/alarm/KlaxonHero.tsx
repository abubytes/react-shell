// modules/alarm/KlaxonHero.qml: the focus alarm as a poster. Red when ringing,
// state word (prayer icon for prayer alarms), Anton countdown, a 10px bar (stripes
// when nap-snoozed), the fact grid (221px cells), the ring-progress bar, three
// actions and the last error. Paddings shrink with the pane (the `compress` rule).
// Actions go through OAlarm, whose non-GET requests are a dry run in tests.
import { useState } from 'react';
import { Image, Pressable, Text, View } from '@react-shell/core';
import { C, F, prayerKeyOf, withAlpha } from '../theme.ts';
import { iconsPath } from '../rice/env.ts';
import { OAlarm, callOAlarm } from '../rice/oalarm.ts';
import { TintIcon } from '../ui/TintIcon.tsx';
import { stripesSvg } from '../ui/svgfx.ts';
import { KlaxonDial } from './KlaxonDial.tsx';

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function factList(a: any, now: Date, napSnoozed: boolean) {
  const B = OAlarm;
  if (!a) return [{ icon: 'kl-clock.svg', k: 'HINT', v: '', rest: 'ARM YOUR FIRST ALARM BELOW, OR PRESS A', warn: false }];
  const out: any[] = [];
  const cls = B.classOf(a);
  out.push({ icon: cls === 'wakeup' ? 'kl-sunrise.svg' : 'kl-note.svg', k: 'CLASS', v: cls.toUpperCase(), rest: '', warn: false });
  out.push({ icon: 'kl-clock.svg', k: 'WHEN', v: '', rest: String(a.raw_when).toUpperCase(), warn: false });
  out.push({ icon: 'kl-clock.svg', k: 'RINGS', v: B.clockOf(a.ring_at), rest: a.kind === 'recurring' ? ' DAILY' : '', warn: false });
  out.push({ icon: 'kl-speaker.svg', k: 'TONE', v: '', rest: a.tone_name ? String(a.tone_name).toUpperCase() + (a.tone_problem ? ': ' + String(a.tone_problem).toUpperCase() + ', DEFAULT PLAYS' : '') : B.isGuarded(a) && B.wakeTone ? 'BIRDSONG' : a.audio === 'insistent' ? 'SAMSUNG' : 'SOFT', warn: !!a.tone_problem });
  if (a.source) out.push({ icon: 'kl-terminal.svg', k: 'SOURCE', v: '', rest: (a.source.id + ':' + a.source.key + ' READ-ONLY').toUpperCase(), warn: false });
  if (a.state === 'ringing') {
    const vol = B.volumePct(a, now.getTime());
    if (vol >= 0) out.push({ icon: 'kl-speaker.svg', k: 'VOLUME', v: vol + '%', rest: ', +10 EVERY 20S' + (a.snooze && a.snooze.count ? ', SNOOZED ' + a.snooze.count + 'X' : ''), warn: false });
  }
  if (a.guard) {
    const g = a.guard;
    const active = B.guardActive(a);
    if (active && a.state === 'snoozed') out.push({ icon: 'kl-shield.svg', k: 'STAY UP', v: B.mmss(new Date(g.stay_up_until).getTime() - now.getTime()), rest: ' LEFT, CHECKS ' + (g.rechecks_done || 0) + '/' + g.rechecks + (g.relapses ? ', RANG AGAIN ' + g.relapses + 'X' : ''), warn: false });
    else out.push({ icon: 'kl-shield.svg', k: 'GUARD', v: 'PUZZLE', rest: ', THEN STAY UP ' + g.stay_up_mins + ' MIN, ' + g.rechecks + ' CHECKS', warn: false });
    const away = B.guardAbsence(a, now);
    if (away.show) out.push({ icon: 'kl-warn.svg', k: 'ABSENT', v: '', rest: away.text, warn: true });
    if (B.speakerWarning) out.push({ icon: 'kl-warn.svg', k: 'SPEAKERS', v: '', rest: B.speakerWarningText, warn: true });
    if (B.guardLocked(a, now)) out.push({ icon: 'kl-warn.svg', k: 'LOCKED', v: '', rest: active ? 'ONLY ITS PUZZLE ENDS IT' : 'RINGS SOON: TOO LATE TO CANCEL', warn: true });
    else if (a.state === 'waiting') out.push({ icon: 'kl-clock.svg', k: 'CANCEL UNTIL', v: B.clockOf(new Date(B.guardLockAtMs(a))), rest: B.guardLockAtMs(a) > new Date(a.created_at).getTime() + B.guardCreateGraceMs ? ', 30 MIN BEFORE IT RINGS' : ', 2 MIN AFTER ARMING', warn: false });
    const mic = B.micMuteInfo();
    if (active && mic.text !== '') out.push({ icon: 'kl-mic-off.svg', k: 'DISCORD', v: '', rest: mic.text.replace(/^DISCORD /, ''), warn: mic.level === 'warn' });
  }
  if (napSnoozed) out.push({ icon: 'kl-zzz.svg', k: 'NAP CHECK', v: (a.snooze.good_naps || 0) + '/3', rest: ' AWAKE, NEXT ' + B.clockOf(a.snooze.next_nap_check), warn: false });
  if (!a.guard && B.firedWakeup(a) && !B.canUserCancel(a)) out.push({ icon: 'kl-warn.svg', k: 'STATUS', v: '', rest: 'FIRED WAKEUP: CANNOT CANCEL - SNOOZE, THEN STAY AWAKE', warn: true });
  for (const w of B.warningsFor(a)) out.push({ icon: 'kl-warn.svg', k: 'WARNING', v: '', rest: String(w).toUpperCase(), warn: true });
  return out;
}

function KAction({ icon, label, active, danger, ringing, height, onPress }: { icon: string; label: string; active: boolean; danger?: boolean; ringing: boolean; height: number; onPress: () => void }) {
  const [hov, setHov] = useState(false);
  const ink2 = ringing ? C.base : C.text;
  const bg2 = ringing ? C.red : C.base;
  const hovered = hov && active;
  const hoverFill = danger && !ringing ? C.red : ink2;
  const hoverInk = danger && !ringing ? C.base : bg2;
  const big = height >= 96;
  const tint = hovered ? hoverInk : ink2;
  return (
    <Pressable disabled={!active} onPress={onPress} onHoverChange={setHov} style={{ flex: 1, height, borderWidth: 3, borderColor: hovered && danger && !ringing ? C.red : ink2, backgroundColor: hovered ? hoverFill : 'transparent', opacity: active ? 1 : 0.3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      <TintIcon src={iconsPath + icon} color={tint} size={big ? 30 : 20} />
      <Text style={{ color: tint, fontFamily: F.mono, fontSize: big ? 22 : 16, fontWeight: 'bold', letterSpacing: 1.7 }}>{label}</Text>
    </Pressable>
  );
}

/** The hero's geometry; `natural` is the QML implicitHeight (fixedContent + naturalChrome). */
/** Real heights of the hero's text parts, from layout: stateword, countdown, the fact grid. */
export type HeroMeasure = { sw: number; cd: number; facts: number };
/** Qt's Text implicitHeight for one line at lineHeight 0.85 (ProportionalHeight), from the natural
 * one: 0.85 of it plus the whole pixels of the rest (measured on Qt 6 for Anton 56..150 px). */
export const qtProportional85 = (natural: number) => natural * 0.85 + Math.floor(natural * 0.15 + 1e-9);
export function heroGeometry(width: number, alarm: any, now: Date, takeover: boolean, meas?: HeroMeasure | null) {
  const napSnoozed = !!OAlarm.napSnoozed(alarm);
  const showDial = width >= 920;
  const actionHeight = takeover ? 112 : 64;
  const dialWidth = width > 1250 ? 420 : 340;
  const statewordPx = Math.round(Math.max(12, Math.min(width * 0.015, 17)));
  const countdownPx = Math.round(Math.max(56, Math.min(width * 0.11, 150)));
  const facts = factList(alarm, now, napSnoozed);
  const colW = width - 20 - (showDial ? dialWidth + 20 + 36 : 20);
  const factW = Math.min(980, colW);
  const cols = Math.max(1, Math.min(facts.length, Math.floor((factW + 1) / 221)));
  const cellW = (factW - 2 - (cols - 1)) / cols;
  // fixedContent: measured parts of the QML column; the grid's height is estimated per row
  const rows: any[][] = [];
  for (let i = 0; i < facts.length; i += cols) rows.push(facts.slice(i, i + cols));
  const factH = rows.reduce((s, r) => s + Math.max(...r.map((f) => 24 + 13 + 6 + 17 * Math.max(1, Math.ceil(((f.v + f.rest).length * 8.6) / Math.max(40, cellW - 28))))), 0) + rows.length - 1 + 2;
  // fixedContent as the QML: statewordTxt + countdownTxt implicitHeight + staterule 10 + factWrap + slot 26 + actions + err 32
  const fixed = meas
    ? meas.sw + qtProportional85(meas.cd) + 10 + meas.facts + 26 + actionHeight + 32
    : statewordPx * 1.32 + countdownPx * 1.4 + 10 + factH + 26 + actionHeight + 32;
  const naturalChrome = 40 + 32 + 18 + 28 + 28 + 28, minChrome = 14 + 12 + 8 + 10 + 10 + 10;
  return { showDial, actionHeight, dialWidth, statewordPx, countdownPx, facts, colW, factW, cols, cellW, rows, fixed, naturalChrome, minChrome, natural: fixed + naturalChrome + (meas ? 0 : 18 /* text-height estimate, calibrated on the QML takeover */) };
}
export function KlaxonHero({ width, height, alarm, now, live, takeover = false, onMeasure }: { width: number; height: number; alarm: any; now: Date; live: boolean; takeover?: boolean; onMeasure?: (m: HeroMeasure) => void }) {
  const [meas, setMeas] = useState<HeroMeasure>({ sw: -1, cd: -1, facts: -1 });
  const measured = meas.sw >= 0 && meas.cd >= 0 && meas.facts >= 0 ? meas : null;
  const put = (k: keyof HeroMeasure) => (r: { height: number }) => {
    setMeas((m) => {
      if (m[k] === r.height) return m;
      const next = { ...m, [k]: r.height };
      if (onMeasure && next.sw >= 0 && next.cd >= 0 && next.facts >= 0) onMeasure(next);
      return next;
    });
  };
  const B = OAlarm;
  const ringing = !!alarm && alarm.state === 'ringing';
  const napSnoozed = !!B.napSnoozed(alarm);
  const stc = !alarm ? C.muted : alarm.state === 'ringing' ? C.red : alarm.state === 'snoozed' ? C.subtext : alarm.state === 'dismissed' ? C.muted : C.text;
  const ink = ringing ? C.base : stc;
  const gapLine = ringing ? C.base : C.overlay;
  const keyColor = ringing ? withAlpha(C.base, 0.6) : C.muted;
  const valColor = ringing ? C.base : C.subtext;
  const valBold = ringing ? C.base : C.text;
  const warnColor = ringing ? C.base : C.red;
  const { showDial, actionHeight, dialWidth, statewordPx, countdownPx, colW, factW, cols, cellW, rows, fixed, naturalChrome, minChrome } = heroGeometry(width, alarm, now, takeover, measured);
  const compress = Math.max(0, Math.min(1, (height - fixed - minChrome) / (naturalChrome - minChrome)));
  const padTop = 14 + compress * 26, padBottom = 12 + compress * 20;
  const gap1 = 8 + compress * 10, gap2 = 10 + compress * 18, gap3 = gap2, gap5 = gap2;
  const pkey = alarm && B.isPrayer(alarm) ? prayerKeyOf(alarm.source && alarm.source.key ? alarm.source.key : alarm.label) : '';
  const lbl = alarm && alarm.label ? String(alarm.label).trim() : '';
  const word = String(B.stateWord(alarm)).toUpperCase();
  const barW = Math.min(460, width * 0.7);
  const prog = B.ringProgress(alarm, now);
  const naps = alarm && alarm.snooze ? alarm.snooze.good_naps || 0 : 0;
  return (
    <View style={{ width, height, backgroundColor: ringing ? C.red : C.base, overflow: 'hidden' }}>
      {showDial ? (
        <View style={{ position: 'absolute', right: 20, top: padTop }}>
          <KlaxonDial width={dialWidth} height={Math.max(0, height - padTop - padBottom)} ringing={ringing} live={live} />
        </View>
      ) : null}
      <View style={{ position: 'absolute', left: 20, top: padTop, width: colW }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {pkey ? (
            <View style={{ width: statewordPx * 2, alignItems: 'flex-start' }}>
              <View style={{ width: statewordPx * 1.6, height: statewordPx * 1.6, borderRadius: statewordPx * 0.8, backgroundColor: ringing ? C.base : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Image src={`${iconsPath}prayer/${pkey}.svg`} width={Math.round(statewordPx * 1.6 * (ringing ? 0.72 : 1))} height={Math.round(statewordPx * 1.6 * (ringing ? 0.72 : 1))} />
              </View>
            </View>
          ) : null}
          <Text onLayout={put('sw')} numberOfLines={1} style={{ flex: 1, color: ink, fontFamily: F.mono, fontSize: statewordPx, fontWeight: 'bold', letterSpacing: statewordPx * 0.5 }}>{lbl ? word + '  ·  ' + lbl.toUpperCase() : word}</Text>
        </View>
        <View style={{ height: gap1 }} />
        <View style={{ height: meas.cd >= 0 ? qtProportional85(meas.cd) : undefined }}>
          {/* the box is the natural line; the column advances by Qt's 0.85 line height */}
          <Text onLayout={put('cd')} style={{ color: ink, fontFamily: F.display, fontSize: countdownPx, letterSpacing: -countdownPx * 0.01, lineHeight: 0.85 }}>{String(B.countdownText(alarm, now))}</Text>
        </View>
        <View style={{ height: gap2 }} />
        <View style={{ width: barW, height: 10, backgroundColor: napSnoozed ? 'transparent' : ink, overflow: 'hidden' }}>
          {napSnoozed ? <Image src={stripesSvg(barW, 10, stc, 22, 10 / Math.SQRT2, 0, false)} width={barW} height={10} /> : null}
        </View>
        <View style={{ height: gap3 }} />
        <View onLayout={put('facts')} style={{ width: factW, backgroundColor: gapLine, padding: 1, gap: 1 }}>
          {rows.map((r, ri) => (
            <View key={ri} style={{ flexDirection: 'row', gap: 1, alignItems: 'flex-start' }}>
              {r.map((f, i) => (
                <View key={i} style={{ width: cellW, backgroundColor: ringing ? C.red : C.base, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12, gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
                    <TintIcon src={iconsPath + f.icon} color={keyColor} size={13} />
                    <Text style={{ color: keyColor, fontFamily: F.mono, fontSize: 10, letterSpacing: 1.6 }}>{f.k}</Text>
                  </View>
                  <Text markup style={{ color: f.warn ? warnColor : valColor, fontFamily: F.mono, fontSize: 13, letterSpacing: 0.8, fontWeight: f.warn && ringing ? 'bold' : 'normal' }}>
                    {(f.v ? `<b><span foreground="${valBold}">${esc(f.v)}</span></b>` : '') + esc(f.rest)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
        <View style={{ height: 26, justifyContent: 'flex-end' }}>
          {prog >= 0 ? (
            <View style={{ width: barW, height: 10, backgroundColor: ringing ? withAlpha(C.base, 0.35) : C.surface }}>
              <View style={{ width: barW * Math.max(0, prog), height: 10, backgroundColor: ringing ? C.base : C.text }} />
            </View>
          ) : napSnoozed ? (
            <View style={{ width: barW, height: 10, overflow: 'hidden' }}>
              <Image src={stripesSvg(Math.max(1, barW * Math.min(1, naps / 3)), 10, C.subtext, 16, 8 / Math.SQRT2, 0, false)} width={Math.max(1, barW * Math.min(1, naps / 3))} height={10} />
            </View>
          ) : null}
        </View>
        <View style={{ height: gap5 }} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <KAction icon="kl-snooze.svg" label="SNOOZE" ringing={ringing} height={actionHeight} active={!!B.canSnooze(alarm)} onPress={() => callOAlarm('snooze', alarm.id)} />
          <KAction icon="kl-x.svg" label={ringing ? 'DISMISS' : 'CANCEL'} danger ringing={ringing} height={actionHeight} active={!!B.canDismiss(alarm, now)} onPress={() => callOAlarm('dismiss', alarm.id)} />
          <KAction icon="kl-trash.svg" label="DELETE" danger ringing={ringing} height={actionHeight} active={!!B.canDelete(alarm, now)} onPress={() => callOAlarm('remove', alarm.id)} />
        </View>
        <View style={{ height: 32, paddingTop: 14 }}>
          <Text numberOfLines={1} style={{ color: warnColor, fontFamily: F.mono, fontSize: 11, letterSpacing: 0.9, fontWeight: ringing ? 'bold' : 'normal', opacity: B.lastError ? 1 : 0 }}>{String(B.lastError || '').toUpperCase()}</Text>
        </View>
      </View>
    </View>
  );
}
