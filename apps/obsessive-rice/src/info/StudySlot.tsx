// infoBar/StudyAnkiPanel.qml + AnkiDeckRow.qml (the day's decks) and BlockAnkiPanel.qml +
// BlockTargetRow.qml (the running study block's own target). user intent -> the studying
// workstation owns this slot: a block with its own target shows that, else the day's
// requirements; no daily target and no block plan -> the slot is not reserved at all.
import { useState } from 'react';
import { Pressable, ScrollView, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { timeline } from '../rice/timeline.ts';
import { ankiBusy, ankiFile, ankiRefresh, ankiRefresher, ankiView, blockPlan, fmtReps } from '../rice/anki.ts';

export function useStudySlot(studying: boolean) {
  useStore(ankiRefresher, () => 0);
  useStore(ankiFile, (s) => s.data);
  useStore(ankiBusy, (s) => s.busy);
  useStore(timeline, (s) => s.active);
  const a = ankiView();
  const bp = blockPlan();
  return studying && (bp.hasActivePlan || !a.noTargets);
}

function Cell({ value, mark, tint, live }: { value: number; mark: string; tint: string; live: boolean }) {
  return (
    <View style={{ width: 48, alignSelf: 'stretch', backgroundColor: live ? withAlpha(tint, 0.35) : C.overlay, alignItems: 'center', justifyContent: 'center' }}>
      <T color={live ? C.text : C.subtext} family={F.mono} size={value >= 1000 ? F.small : F.base} weight="bold">{`${value}${mark}`}</T>
    </View>
  );
}

function AnkiDeckRow({ d, targetDate, connected }: { d: any; targetDate: string; connected: boolean }) {
  const errorText = d.error || '';
  const complete = !!d.progress?.complete;
  const over = Number(d.progress?.new_over_target ?? 0);
  const totalNew = Number(d.counts?.new ?? 0);
  const dateText = targetDate ? '  target ' + targetDate : '';
  const hint = errorText ? errorText : complete ? `${totalNew} new cards  done${dateText}` : over > 0 ? `${totalNew} new cards  +${over} over target${dateText}` : `${totalNew} new cards  target met${dateText}`;
  const live = connected && !errorText;
  return (
    <View style={{ height: F.base * 2 + 10, flexDirection: 'row' }}>
      <View style={{ flex: 1 }}>
        <T color={errorText ? C.red : C.text} family={F.mono} size={F.base} lines={1}>{d.name || ''}</T>
        <T color={errorText ? C.red : complete ? C.green : C.subtext} family={F.mono} size={F.small} lines={1}>{hint}</T>
      </View>
      <Cell value={over} mark="n" tint={C.blue} live={live} />
      <Cell value={Number(d.counts?.learning ?? 0)} mark="l" tint={C.orange} live={live} />
      <Cell value={Number(d.counts?.review_due ?? 0)} mark="r" tint={C.green} live={live} />
    </View>
  );
}

function StudyAnkiPanel({ width }: { width: number }) {
  const a = ankiView();
  const [hov, setHov] = useState(false);
  const H = S.quickShareHeight;
  const listH = H - 4 - (F.small + 4) - 2 - 16 - 2 - 4;
  return (
    <View style={{ width, height: H, overflow: 'hidden', paddingHorizontal: 4, paddingTop: 4, gap: 2 }}>
      <T color={C.subtext} family={F.mono} size={F.small} weight="bold">STUDY DECKS</T>
      <View style={{ height: 16, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ flex: 1, marginRight: 2 }}><T color={a.hasErrors ? C.red : C.subtext} family={F.mono} size={F.small} lines={1}>{a.statusText}</T></View>
        <Pressable onPress={() => void ankiRefresh()} onHoverChange={setHov} style={{ width: S.icon + S.padding, height: S.icon + S.padding, alignItems: 'center', justifyContent: 'center', backgroundColor: hov ? C.overlay : 'transparent' }}>
          <T color={a.busy ? C.muted : C.subtext} family={F.mono} size={F.small}>R</T>
        </Pressable>
      </View>
      <View style={{ height: H - F.small - 26 }}>
        {a.connected && a.decks.length > 0 ? (
          <ScrollView style={{ flex: 1 }}>
            {a.decks.map((d: any, i: number) => <AnkiDeckRow key={i} d={d} targetDate={a.source.goal_date || ''} connected={a.connected} />)}
          </ScrollView>
        ) : null}
        {a.decks.length === 0 && !a.busy ? <T color={a.hasErrors ? C.red : C.subtext} family={F.mono} size={F.base} lines={1}>{a.statusText}</T> : null}
      </View>
    </View>
  );
}

function BlockTargetRow({ r, width }: { r: any; width: number }) {
  const cellW = 40;
  const cells = [{ v: Number(r.newOver || 0), mark: 'n', tint: C.blue }, { v: Number(r.learnLeft || 0), mark: 'l', tint: C.orange }, { v: Number(r.revLeft || 0), mark: 'r', tint: C.green }];
  return (
    <View style={{ width, height: F.base + 12, flexDirection: 'row', gap: 4 }}>
      <View style={{ width: width - 3 * (cellW + 4), justifyContent: 'center' }}><T color={r.met ? C.green : C.text} family={F.mono} size={F.small} lines={1}>{r.name || ''}</T></View>
      {cells.map((c) => (
        <View key={c.mark} style={{ width: cellW, borderRadius: 3, backgroundColor: withAlpha(c.tint, c.v > 0 ? 0.35 : 0.1), alignItems: 'center', justifyContent: 'center' }}>
          <T color={c.v > 0 ? C.text : C.muted} family={F.mono} size={F.small} weight="bold">{`${c.v}${c.mark}`}</T>
        </View>
      ))}
    </View>
  );
}

function BlockAnkiPanel({ width }: { width: number }) {
  const { planBlock, planIsLive, plan } = blockPlan();
  return (
    <View style={{ width, height: S.quickShareHeight, overflow: 'hidden', paddingHorizontal: 4, paddingTop: 4, gap: 2 }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <T color={C.subtext} family={F.mono} size={F.small} weight="bold">BLOCK TARGET</T>
        <View style={{ width: width - 8 - 90 }}>
          <T color={planIsLive ? C.green : C.subtext} family={F.mono} size={F.small} lines={1}>{planBlock ? (planBlock.label || planBlock.id || '') + (planIsLive ? '  · live' : '  · last') : ''}</T>
        </View>
      </View>
      {plan && plan.kind === 'reps' ? <T color={plan.met ? C.green : C.text} family={F.mono} size={F.base}>{fmtReps(plan)}</T> : null}
      {plan && plan.kind === 'decks' ? plan.decks.map((r: any, i: number) => <BlockTargetRow key={i} r={r} width={width - 8} />) : null}
      {plan === null ? <T color={C.subtext} family={F.mono} size={F.small}>no block target</T> : null}
    </View>
  );
}

export function StudySlot({ width }: { width: number }) {
  const a = ankiView();
  const bp = blockPlan();
  if (bp.hasActivePlan) return <BlockAnkiPanel width={width} />;
  if (!a.noTargets) return <StudyAnkiPanel width={width} />;
  return <View style={{ width, height: S.quickShareHeight }} />;
}
