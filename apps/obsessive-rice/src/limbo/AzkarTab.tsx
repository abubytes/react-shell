// modules/limbo/AzkarTab.qml + QuranWird.qml (tab 05): morning / evening adhkar in
// three right-to-left columns, tap = +1 (hold repeats, right click = -1), capped at
// each target; the body size steps down until all of them fit; the day's Quran wird
// progress on top.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, PRAYER } from '../theme.ts';
import { azkarCatalog, azkarDay, azkarView, azkarBump, quranFile, quranSync, todayKey } from '../rice/azkar.ts';
import { prayer } from '../rice/services.ts';
import { HAIR, M } from './panes.tsx';

const arDigits = (s: string) => String(s).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
const COLS = 3, HEADER_H = 36, START_PX = 20, MIN_PX = 14;

function Wird({ width }: { width: number }) {
  useStore(quranSync, () => 0);
  const v = useStore(quranFile, (s) => s.data.view);
  const has = !!v && v.date === todayKey();
  const reached = has && !!v.reached;
  const accent = reached ? C.green : C.teal;
  const leftColX = width - 72 - 70;
  return (
    <View style={{ width, height: 58 }}>
      <View style={{ position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' }}><M t="WIRD" color={accent} size={10} bold ls={2} /></View>
      {!has ? (
        <View style={{ position: 'absolute', left: 14 + 34 + 16, top: 0, bottom: 0, justifyContent: 'center' }}>
          <M t={v ? `last: p${v.start}–${v.stop} · ${v.done_pages}/${v.total}   ·   set today: quran.py set PAGE` : 'no wird — quran.py set PAGE [--pages N | --juz N]'} color={C.muted} size={F.small} ls={0} />
        </View>
      ) : (
        <>
          <View style={{ position: 'absolute', left: 64, right: width - leftColX + 16, top: 0, bottom: 0 }}>
            <View style={{ position: 'absolute', right: 0, top: 4 }}><Text style={{ color: C.text, fontFamily: F.naskh, fontSize: 16 }}>{`${v.start_surah}  ·  ${v.start}`}</Text></View>
            <View style={{ position: 'absolute', left: 0, top: 4 }}><Text style={{ color: C.text, fontFamily: F.naskh, fontSize: 16 }}>{`${v.stop}  ·  ${v.stop_surah}`}</Text></View>
            <View style={{ position: 'absolute', left: 0, right: 0, top: 8, alignItems: 'center' }}>{v.current ? <M t={'on ' + v.current} color={C.subtext} size={F.small} ls={0} /> : null}</View>
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 12, height: 6, borderRadius: 3, backgroundColor: HAIR, flexDirection: 'row', justifyContent: 'flex-end' }}>
              <View style={{ width: `${Math.max(0, Math.min(1, Number(v.pct) || 0)) * 100}%` as any, height: 6, borderRadius: 3, backgroundColor: accent }} />
            </View>
          </View>
          <View style={{ position: 'absolute', left: leftColX, width: 70, top: 0, bottom: 0, justifyContent: 'center', alignItems: 'flex-end' }}>
            <Text style={{ color: accent, fontFamily: F.display, fontSize: 24 }}>{reached ? 'DONE' : String(v.left)}</Text>
            <M t={reached ? `${v.total} PAGES` : 'PAGES LEFT'} color={C.muted} size={9} ls={1.4} />
          </View>
        </>
      )}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
    </View>
  );
}

function Dhikr({ it, bodyPx, width, have, done, body, note }: { it: any; bodyPx: number; width: number; have: number; done: boolean; body: string; note: string }) {
  const [hov, setHov] = useState(false);
  const target = Math.max(1, Number(it.target || 1));
  const timers = useRef<{ d?: any; r?: any }>({});
  const stop = () => { clearTimeout(timers.current.d); clearInterval(timers.current.r); };
  useEffect(() => stop, []);
  const edge = done ? C.green : hov ? C.text : C.orange;
  return (
    <View
      onHoverChange={(h) => { setHov(h); if (!h) stop(); }}
      onPointerDown={(e) => {
        if (e.button === 2) return void azkarBump(it.id, -1);
        azkarBump(it.id, 1);
        stop();
        timers.current.d = setTimeout(() => { timers.current.r = setInterval(() => azkarBump(it.id, 1), 90); }, 380);
      }}
      onPointerUp={stop}
      style={{ width, minHeight: 40, backgroundColor: hov ? C.overlay : 'transparent', flexDirection: 'row', paddingTop: 5, paddingBottom: 7 }}
    >
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, backgroundColor: edge }} />
      {/* Qt: a 40px Text without wrap simply overflows; here it is laid out unconstrained */}
      <View style={{ width: 40, marginLeft: 8 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 8, top: 6, width: 200 }}>
        <Text numberOfLines={1} style={{ color: done ? C.green : hov ? C.text : C.subtext, fontFamily: F.mono, fontSize: Math.max(10, bodyPx - 3), fontWeight: 'bold' }}>{arDigits(`${have}/${target}`)}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 6, marginRight: 8, gap: 2 }}>
        <Text style={{ color: done ? C.subtext : C.text, fontFamily: F.naskh, fontSize: bodyPx, textAlign: 'right' }}>{body}</Text>
        {note ? <Text style={{ color: C.muted, fontFamily: F.naskh, fontSize: Math.max(10, bodyPx - 3), textAlign: 'right' }}>{note}</Text> : null}
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: HAIR }} />
    </View>
  );
}

export function AzkarTab({ width, height }: { width: number; height: number }) {
  useStore(azkarCatalog, (s) => s.data.items);
  useStore(prayer, (s) => s.prayers);
  useStore(azkarDay(todayKey()), (s) => s.data);
  const v = azkarView();
  const evening = v.period === 'evening';
  const [bodyPx, setBodyPx] = useState(START_PX);
  const [contentH, setContentH] = useState(0);
  const paneH = height - HEADER_H - 2 - 58;
  // fit: restart at 20px whenever size / items / period change, then step down while it overflows
  useEffect(() => setBodyPx(START_PX), [width, height, v.items.length, v.period]);
  useEffect(() => { if (contentH > paneH + 2 && bodyPx > MIN_PX) { const t = setTimeout(() => setBodyPx((b) => b - 1), 40); return () => clearTimeout(t); } }, [contentH, paneH, bodyPx]);
  const per = Math.ceil(v.items.length / COLS);
  const colW = Math.floor(width / COLS);
  const cols = Array.from({ length: COLS }, (_, i) => v.items.slice(i * per, (i + 1) * per));
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <View style={{ height: HEADER_H, justifyContent: 'center' }}>
        <View style={{ position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' }}><M t={evening ? 'POST ASR' : 'PRE ASR'} color={evening ? PRAYER.isha! : PRAYER.asr!} size={10} bold ls={2} /></View>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontFamily: F.naskh, fontSize: 20 }}>{evening ? 'أذكار المساء' : 'أذكار الصباح'}</Text></View>
        <View style={{ position: 'absolute', right: 72, top: 0, bottom: 0, justifyContent: 'center' }}>
          <M t={arDigits(`${v.doneCount} / ${v.items.length}`)} color={v.doneCount === v.items.length && v.items.length > 0 ? C.green : C.subtext} size={F.small} />
        </View>
      </View>
      <View style={{ height: 2, backgroundColor: C.text }} />
      <Wird width={width} />
      <View style={{ height: paneH, overflow: 'hidden' }}>
        {/* layoutDirection: RightToLeft -> first column on the right */}
        <View onLayout={(r) => setContentH(r.height)} style={{ flexDirection: 'row-reverse', alignItems: 'flex-start' }}>
          {cols.map((col, ci) => (
            <View key={ci} style={{ width: colW }}>
              {ci > 0 ? <View style={{ position: 'absolute', left: 0, top: 0, width: 1, height: paneH, backgroundColor: HAIR }} /> : null}
              {col.map((it: any) => {
                const have = v.countOf(it.id);
                return <Dhikr key={it.id} it={it} bodyPx={bodyPx} width={colW} have={have} done={have >= Math.max(1, Number(it.target || 1))} body={v.textOf(it)} note={String(it.note_ar ? it.note_ar : '').replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0610-\u061A\u06DE]/g, '')} />;
              })}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

