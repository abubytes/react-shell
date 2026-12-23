// infoBar/AnkiBlockHover.qml: Anki progress for a block on hover; frozen for completed
// blocks, live for the running one. user intent -> only decks whose counts moved.
import { View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { ankiFile, ankiView } from '../rice/anki.ts';

const differ = (a: any, b: any) => (!a && !b ? false : !a || !b ? true : Number(a.new || 0) !== Number(b.new || 0) || Number(a.learning || 0) !== Number(b.learning || 0) || Number(a.review_due || 0) !== Number(b.review_due || 0));
const fmt = (c: any) => (!c ? '—' : `${Number(c.new || 0)}n ${Number(c.learning || 0)}l ${Number(c.review_due || 0)}r`);

export function AnkiBlockHover({ block, isRunning, width }: { block: any; isRunning: boolean; width: number }) {
  useStore(ankiFile, (s) => s.data);
  const A = ankiView();
  const anki = block?.achievements?.anki || null;
  const all: any[] = anki && Array.isArray(anki.decks) ? anki.decks : [];
  const current = (d: any) => {
    if (!d) return null;
    if (!isRunning || d.end) return d.end || null;
    const m = A.decks.find((x) => x && x.name === d.name);
    return m ? { new: m.new_remaining ?? m.new ?? 0, learning: m.learning_remaining ?? m.learning ?? 0, review_due: m.review_due_remaining ?? m.review_due ?? 0 } : null;
  };
  const decks = all.filter((d) => d && (d.error || differ(d.start || null, current(d))));
  const noTargets = anki ? all.length === 0 : true;
  const startedConnected = anki ? anki.connected_at_start === true : false;
  const rebaselined = (() => {
    if (!anki) return false;
    const a = Date.parse(anki.started_at || block?.started_at || ''), b = Date.parse(anki.start_captured_at || '');
    return !isNaN(a) && !isNaN(b) && startedConnected && b - a > 60_000;
  })();
  const connectedNow = isRunning ? A.connected : startedConnected;
  const status = noTargets ? 'no targets' : rebaselined ? 'rebaselined' : connectedNow ? 'connected' : 'offline';
  const sc = status === 'connected' ? C.green : status === 'rebaselined' ? C.yellow : C.subtext;
  const startReps = Number(anki?.summary_start?.today_reps || 0);
  const reps = !anki ? 0 : Math.max(0, (isRunning ? Number(A.summary.today_reps || 0) : Number(anki?.summary_end?.today_reps || 0)) - startReps);
  return (
    <View style={{ width, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}><T color={C.text} family={F.mono} size={F.base} weight="bold" lines={1}>{block?.label || 'block'}</T></View>
        <View style={{ height: F.small + 6, paddingHorizontal: 6, borderRadius: 3, backgroundColor: withAlpha(sc, 0.18), justifyContent: 'center' }}>
          <T color={sc} family={F.mono} size={F.small}>{status}</T>
        </View>
      </View>
      <View style={{ width, height: 1, backgroundColor: C.overlay }} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ width: 96, alignItems: 'flex-end' }}><T color={C.subtext} family={F.mono} size={F.small}>cards done</T></View>
        <T color={C.text} family={F.mono} size={F.small} weight="bold">{String(reps)}</T>
      </View>
      {decks.map((d, i) => (
        <View key={i} style={{ gap: 1 }}>
          <T color={d.error ? C.red : C.text} family={F.mono} size={F.small} lines={1}>{d.name || ''}</T>
          {d.error ? <T color={C.red} family={F.mono} size={F.small} lines={1}>{d.error}</T> : <T color={C.subtext} family={F.mono} size={F.small} lines={1}>{fmt(d.start) + '  ->  ' + fmt(current(d))}</T>}
        </View>
      ))}
      {noTargets ? <T color={C.subtext} family={F.mono} size={F.small}>no decks targeted for this block</T> : null}
    </View>
  );
}
