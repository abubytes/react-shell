// modules/infoBar/VoiceInbox.qml
// user intent (QML, 2026-12-10) -> voicemails from agents live in the InfoBar: sender,
// project, time, short title, unread dot; play the long version, read the full text,
// mark done or delete. Zero layout shift: an overlay over the left column, fixed row
// heights, action buttons always laid out (they only brighten on hover), the full text
// opens as its own page. Delete arms on the first click and fires on a second within
// 2.5 s. Every action goes through voicemail.py via act() (a dry run only logs).
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { ListBox } from '../ui/ListBox.tsx';
import { voicemailFile, voiceUi, vmDone, vmOpenReader, vmPlay, vmRemove, vmStop, vmToggle, vmToggleDnd } from '../rice/voicemail.ts';

const ROW = 50, HEAD = 28;

function clock(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '--:--';
  const p = (n: number) => String(n).padStart(2, '0');
  const hm = p(d.getHours()) + ':' + p(d.getMinutes());
  return d.toDateString() === new Date().toDateString() ? hm : p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + hm;
}
const mmss = (secs: number) => { const s = Math.round(secs || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function Btn({ glyph, label = '', tone = C.subtext, enabled = true, lit = false, width, onPress }: {
  glyph: string; label?: string; tone?: string; enabled?: boolean; lit?: boolean; width?: number; onPress: () => void;
}) {
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={() => enabled && onPress()} onHoverChange={setHov}
      style={{ width: width ?? (label ? undefined : 24), paddingHorizontal: label && !width ? 8 : 0, height: 22, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
        backgroundColor: lit ? withAlpha(tone, 0.18) : hov && enabled ? C.overlay : 'transparent' }}>
      <T color={!enabled ? C.overlay : hov || lit ? tone : C.muted} family={F.mono} size={F.small + 1}>{glyph + (label ? ' ' + label : '')}</T>
    </Pressable>
  );
}

function DeleteBtn({ id }: { id: string }) {
  const [armed, setArmed] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return (
    <Btn glyph={'\uf1f8'} tone={C.red} lit={armed} onPress={() => {
      if (armed) { vmRemove(id); setArmed(false); return; }
      setArmed(true);
      if (t.current) clearTimeout(t.current);
      t.current = setTimeout(() => setArmed(false), 2500);
    }} />
  );
}

function Row({ m, width }: { m: any; width: number }) {
  const playing = useStore(voicemailFile, (s) => s.data.playing?.id === m.id && s.data.playing?.kind === 'long');
  const [hov, setHov] = useState(false);
  const ready = m.status !== 'processing';
  return (
    <Pressable onPress={() => vmOpenReader(m.id)} onHoverChange={setHov} style={{ width, height: ROW, backgroundColor: hov ? C.surface : 'transparent', flexDirection: 'row', alignItems: 'center' }}>
      {!m.read ? <View style={{ position: 'absolute', left: 6, top: ROW / 2 - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent }} /> : null}
      <View style={{ flex: 1, marginLeft: 18, marginRight: 6, gap: 3 }}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1, marginRight: 6 }}>
            <T color={m.read ? C.subtext : C.text} family={F.mono} size={F.small} weight={m.read ? 'normal' : 'bold'} lines={1}>{m.from + (m.project ? '  ·  ' + m.project : '')}</T>
          </View>
          <T color={C.muted} family={F.mono} size={F.small}>{clock(m.created_at)}</T>
        </View>
        <T color={m.read ? C.muted : C.subtext} family={F.mono} size={F.base} lines={1}>{m.title}</T>
      </View>
      <View style={{ flexDirection: 'row', marginRight: 6 }}>
        <Btn width={56} glyph={!ready ? '…' : m.has_long ? (playing ? '\uf04d' : '\uf04b') : '\uf071'} label={m.has_long && ready ? mmss(m.long_secs) : ''}
          tone={m.has_long ? C.mauve : C.red} enabled={ready && !!m.has_long} lit={playing} onPress={() => vmPlay(m.id)} />
        <Btn glyph={'\uf036'} tone={C.text} onPress={() => vmOpenReader(m.id)} />
        <Btn glyph={'\uf00c'} tone={C.green} onPress={() => vmDone(m.id)} />
        <DeleteBtn id={m.id} />
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
    </Pressable>
  );
}

function Reader({ m, width, height }: { m: any; width: number; height: number }) {
  const playing = useStore(voicemailFile, (s) => s.data.playing?.id === m.id && s.data.playing?.kind === 'long');
  const [headH, setHeadH] = useState(0);
  return (
    <View style={{ width, height }}>
      <View onLayout={(r) => setHeadH(Math.round(r.height))} style={{ margin: 10, gap: 4 }}>
        <T color={C.subtext} family={F.mono} size={F.small} lines={1}>{m.from + (m.project ? '  ·  ' + m.project : '') + '  ·  ' + clock(m.created_at) + (m.host ? '  ·  ' + m.host : '')}</T>
        <T color={C.text} family={F.mono} size={F.large} weight="bold" lines={3}>{m.title}</T>
        <View style={{ flexDirection: 'row', gap: 2 }}>
          <Btn enabled={!!m.has_long && m.status !== 'processing'} glyph={playing ? '\uf04d' : '\uf04b'}
            label={m.has_long ? mmss(m.long_secs) : m.status === 'processing' ? 'making audio' : 'no audio'} tone={C.mauve} lit={playing} onPress={() => vmPlay(m.id)} />
          <Btn glyph={'\uf00c'} label="done" tone={C.green} onPress={() => vmDone(m.id)} />
          <DeleteBtn id={m.id} />
        </View>
        {m.error ? <T color={C.red} family={F.mono} size={F.small}>{m.error}</T> : null}
      </View>
      <View style={{ height: 1, marginTop: -2, backgroundColor: C.overlay }} />
      <ScrollView style={{ width: width - 20, marginLeft: 10, marginTop: 8, height: Math.max(0, height - headH - 28) }}>
        <Text style={{ color: C.text, fontFamily: F.mono, fontSize: F.base, paddingBottom: 12 }}>{m.body || '(audio only — no text)'}</Text>
      </ScrollView>
    </View>
  );
}

export function VoiceInbox({ width, height }: { width: number; height: number }) {
  const d = useStore(voicemailFile, (s) => s.data);
  const readerId = useStore(voiceUi, (s) => s.readerId);
  const items: any[] = d.items || [];
  const reader = items.find((m) => m.id === readerId) ?? null;
  return (
    <View style={{ width, height, backgroundColor: C.base }} onWheel={() => {}}>
      <View style={{ height: HEAD, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 8 }}>
          {reader ? <Btn glyph={'\uf053'} tone={C.text} onPress={() => voiceUi.set({ ...voiceUi.get(), readerId: '' })} /> : null}
          <Text style={{ color: C.subtext, fontFamily: F.mono, fontSize: F.small, fontWeight: 'bold', letterSpacing: 1 }}>VOICEMAIL</Text>
          <T color={d.unread > 0 ? C.accent : C.muted} family={F.mono} size={F.small}>{d.unread > 0 ? d.unread + ' new' : items.length + ' kept'}</T>
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', gap: 2, marginRight: 6 }}>
          {d.playing ? <Btn glyph={'\uf04d'} label="stop" tone={C.mauve} lit onPress={vmStop} /> : null}
          <Btn glyph={d.dnd ? String.fromCodePoint(0xf009b) : String.fromCodePoint(0xf009a)} label={d.dnd ? 'dnd on' : 'dnd'} tone={C.orange} lit={!!d.dnd} onPress={vmToggleDnd} />
          <Btn glyph={'\uf00d'} tone={C.text} onPress={vmToggle} />
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
      </View>
      {reader ? (
        <Reader m={reader} width={width} height={height - HEAD} />
      ) : items.length === 0 ? (
        <View style={{ height: height - HEAD, alignItems: 'center', justifyContent: 'center' }}>
          <T color={C.muted} family={F.mono} size={F.small}>no voicemails</T>
        </View>
      ) : (
        <ListBox width={width} height={height - HEAD} heights={items.map(() => ROW)} render={(i) => <Row key={items[i].id} m={items[i]} width={width} />} />
      )}
    </View>
  );
}
