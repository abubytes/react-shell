// modules/notiCenter/NotiPanel.qml + NotifCard.qml + GroupHeader.qml + NotiCenter.qml,
// and the bell / inbox rows of WorkstationsStrip.qml.
// user intent (NotiPanel) -> the centre: header, four fixed tabs, history grouped by app
// (chats also by sender), newest on top. Over the InfoBar's left column it closes itself
// 12 s after the pointer leaves, so the timeline is never left covered; on info
// workspace 9009 it fills the screen. Opening it is the read receipt for the badges.
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Surface, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { Hover } from '../ui/HoverPopup.tsx';
import { bodyPango, famOf, IconButton, NotifButton, NotifText, NotifTile } from '../ui/notif.tsx';
import * as N from '../rice/notifications.ts';
import { hypr } from '../rice/hypr.ts';
import { voicemailFile, voiceUi, vmStop, vmToggle } from '../rice/voicemail.ts';

const EMPTY: Record<string, string> = { agents: 'no agent notifications', chat: 'no chat notifications', system: 'no system notifications' };

function TabCell({ id, count, width }: { id: string; count: number; width: number }) {
  const active = useStore(N.notif, (s) => s.activeTab) === id;
  const [hov, setHov] = useState(false);
  return (
    <Pressable onPress={() => N.setTab(id)} onHoverChange={setHov}
      style={{ width, height: S.barHeight - 1, backgroundColor: active ? C.text : hov ? C.surface : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S.padding }}>
      {count > 0 ? <View style={{ position: 'absolute', left: 3, top: 3, width: 5, height: 5, backgroundColor: active ? C.base : C.subtext }} /> : null}
      <T color={active ? C.base : C.subtext} family={F.mono} size={F.small} weight="bold">{id.toUpperCase()}</T>
      <T color={active ? C.base : C.muted} family={F.mono} size={F.small}>{String(count)}</T>
      {id !== 'system' ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
    </Pressable>
  );
}

function GroupHeader({ row, n, newSinceMs, width }: { row: any; n: N.Notif | null; newSinceMs: number; width: number }) {
  const isApp = row.kind === 'app';
  const isNew = row.newestAt > newSinceMs;
  const [hov, setHov] = useState(false);
  const h = isApp ? 34 : 28;
  return (
    <Pressable onPress={() => row.foldable && N.toggleGroup(row)} onHoverChange={setHov}
      style={{ width, height: h, backgroundColor: hov && row.foldable ? C.overlay : isApp ? C.surface : C.base, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: isNew ? C.accent : 'transparent' }} />
      {isApp ? <View style={{ position: 'absolute', left: 12, top: (h - 22) / 2 }}><NotifTile size={22} icon={N.iconOf(n)} name={row.name} /></View> : null}
      <View style={{ marginLeft: isApp ? 42 : 24, maxWidth: Math.max(0, width - (isApp ? 42 : 24) - 150) }}>
        <T color={C.text} family={famOf(row.name)} size={isApp ? F.base : F.large} weight="bold" lines={1}>{row.name}</T>
      </View>
      {row.foldable ? <View style={{ marginLeft: 8 }}><T color={isNew ? C.accent : C.muted} family={F.mono} size={F.base} weight="bold">{String(row.count)}</T></View> : null}
      <View style={{ flex: 1 }} />
      {row.foldable ? <View style={{ marginRight: 10 }}><T color={C.subtext} family={F.mono} size={F.base}>{row.open ? '\uf077' : '\uf078'}</T></View> : null}
      <View style={{ marginRight: 6 }}>
        <NotifButton width={64} height={isApp ? 24 : 22} label="clear" tone={C.subtext} onPress={() => N.dismissIds(row.ids)} />
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
    </Pressable>
  );
}

function NotifCard({ n, depth, newSinceMs, width, onHandled }: { n: N.Notif; depth: number; newSinceMs: number; width: number; onHandled: () => void }) {
  const arrivedMs = useStore(N.notif, (s) => s.arrivalById[n.id] || 0);
  const isNew = arrivedMs > newSinceMs;
  const [hov, setHov] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const clickable = !!N.defaultAction(n);
  const buttons = N.buttonsOf(n);
  const image = N.pictureOf(n);
  const left = depth > 0 ? 24 : 12;
  const inner = width - left - 10;
  const bodyW = inner - (depth > 0 ? 112 : 0);
  // Text.truncated: the body is longer than five wrapped lines (mono cells are 0.6 em).
  const plain = String(n.body || '').replace(/<[^>]*>/g, '');
  const perLine = Math.max(1, Math.floor(bodyW / (F.base * 0.6)));
  const lines = plain.split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / perLine)), 0);
  const truncated = !unfolded && lines > 5;
  return (
    <Pressable onPress={() => { if (clickable) { onHandled(); N.invoke(n, 'default'); } }} onHoverChange={setHov}
      style={{ width, backgroundColor: hov ? C.surface : 'transparent', paddingLeft: left, paddingRight: 10, paddingTop: 8, paddingBottom: 10 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: n.urgency === 2 ? C.red : isNew ? C.accent : 'transparent' }} />
      <View style={{ gap: 3, minHeight: 20 }}>
        <View style={{ height: depth > 0 ? 1 : undefined, minHeight: depth > 0 ? 1 : 20, flexDirection: 'row' }}>
          <View style={{ flex: 1, marginRight: 8 }}>
            {depth > 0 ? null : (
              <T color={C.text} family={famOf(n.summary)} size={F.large} weight="bold" style={{ textAlign: NotifText.isRtl(n.summary) ? 'right' : 'left' }}>{n.summary}</T>
            )}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', height: 24, marginTop: -2, marginBottom: -4, marginRight: -4 }}>
            <View style={{ marginRight: 6 }}><T color={C.muted} family={F.mono} size={F.small}>{NotifText.clock(arrivedMs)}</T></View>
            <IconButton glyph={'\uf00d'} color={C.muted} size={F.base} width={26} height={24} onPress={() => N.dismiss(n)} />
          </View>
        </View>
        {n.body ? (
          <View style={{ width: bodyW }}>
            <Text markup numberOfLines={unfolded ? 400 : 5} style={{ color: C.subtext, fontSize: F.base, fontFamily: famOf(n.body), textAlign: NotifText.isRtl(n.body) ? 'right' : 'left' }}>
              {bodyPango(n.body, C.accent)}
            </Text>
          </View>
        ) : null}
        {truncated || unfolded ? (
          <Pressable onPress={() => setUnfolded(!unfolded)} className="self-start">
            <T color={C.accent} family={F.mono} size={F.base}>{unfolded ? 'less' : 'more'}</T>
          </Pressable>
        ) : null}
        {image ? <Image src={image} width={inner} height={180} fit="contain" /> : null}
        {buttons.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
            {buttons.map((b) => <NotifButton key={b.id} height={24} label={b.text} onPress={() => { onHandled(); N.invoke(n, b.id); }} />)}
          </View>
        ) : null}
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
    </Pressable>
  );
}

export function NotiPanel({ width, height, autoClose }: { width: number; height: number; autoClose: boolean }) {
  const s = useStore(N.notif);
  const silent = useStore(N.notifState, (x) => !!x.data.silent);
  // what was unread when the panel opened keeps its mark while it is open
  const [newSinceMs] = useState(() => N.lastSeenMs());
  useEffect(() => { N.markSeen(); }, []);
  const counts = N.tabCounts(s);
  const tab = s.activeTab;
  const filtered = counts[tab] ?? counts.all ?? 0;
  const rows = N.rowsForTab(tab, s);
  const byId = new Map(N.centreItems(s).map((n) => [n.id, n] as const));
  const headerH = 40, tabsH = S.barHeight;
  // closes a while after the pointer is gone
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!autoClose || hovered) return;
    const id = setTimeout(N.closeCentre, 12_000);
    return () => clearTimeout(id);
  }, [autoClose, hovered]);
  // arrivals go straight into the open list: seen, if their tab is showing
  useEffect(() => {
    if (!autoClose) return;
    const a = N.onNotif('arrived', (n) => { if (N.centreShows(n)) N.markSeen(); });
    const b = N.onNotif('refreshed', (n) => { if (N.centreShows(n)) N.markSeen(); });
    return () => { a(); b(); };
  }, [autoClose]);
  const scrollKey = useRef(0);
  const lastTab = useRef(tab);
  if (lastTab.current !== tab) { lastTab.current = tab; scrollKey.current++; }
  const cellW = width / 4;
  return (
    <View style={{ width, height, backgroundColor: C.base }} onHoverChange={setHovered} onWheel={() => {}}>
      <View style={{ height: headerH, backgroundColor: C.surface, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 6 }}>
        <T color={C.subtext} family={F.mono} size={F.base} weight="bold">NOTIFICATIONS</T>
        <View style={{ marginLeft: 8 }}><T color={C.muted} family={F.mono} size={F.base}>{String(filtered)}</T></View>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <IconButton glyph={silent ? 'dnd: on' : 'dnd: off'} color={silent ? C.yellow : C.muted} width={72} height={28} onPress={N.toggleSilent} />
          <IconButton glyph="clear all" color={C.subtext} width={80} height={28} opacity={filtered > 0 ? 1 : 0.35} onPress={() => filtered > 0 && N.dismissTab(tab)} />
          {autoClose ? <IconButton glyph={'\uf00d'} color={C.text} size={F.large} width={34} height={28} onPress={N.closeCentre} /> : null}
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
      </View>
      <View style={{ height: tabsH, backgroundColor: C.base, flexDirection: 'row' }}>
        {N.tabIds.map((id) => <TabCell key={id} id={id} count={counts[id] || 0} width={cellW} />)}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
      </View>
      <View style={{ height: height - headerH - tabsH }}>
        {filtered === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <T color={C.muted} family={F.mono} size={F.base}>{EMPTY[tab] ?? 'no notifications'}</T>
          </View>
        ) : (
          <ScrollView key={scrollKey.current} style={{ width, height: height - headerH - tabsH }}>
            <View style={{ gap: 1 }}>
              {rows.map((r: any) =>
                r.key.startsWith('n:') ? (
                  byId.get(r.id) ? <NotifCard key={r.key} n={byId.get(r.id)!} depth={r.depth} newSinceMs={newSinceMs} width={width} onHandled={() => autoClose && N.closeCentre()} /> : null
                ) : (
                  <GroupHeader key={r.key} row={r} n={byId.get(r.id) ?? null} newSinceMs={newSinceMs} width={width} />
                ),
              )}
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

/** NotiCenter.qml: the centre as the panel of info workspace 9009. */
export function NotiCenter({ output, width, height }: { output: string; width: number; height: number }) {
  const ws = useStore(hypr, (s) => s.monitors.find((m) => m.name === output)?.activeWorkspace ?? 0);
  if (ws !== 9009) return null;
  return (
    <Surface namespace="quickshell:notiCenter" output={output} layer="top" anchor={['top', 'bottom', 'left', 'right']} exclusiveZone={0} keyboardInteractivity="none">
      <NotiPanel width={width} height={height} autoClose={false} />
    </Surface>
  );
}

// ── WorkstationsStrip.qml: the bell row and the voicemail inbox row ──────────
export function BellRow({ width }: { width: number }) {
  useStore(N.notif, (s) => s.list.length + ':' + Object.keys(s.arrivalById).length);
  const lastSeen = useStore(N.notifState, (s) => s.data.lastSeenAt);
  const silent = useStore(N.notifState, (s) => !!s.data.silent);
  const open = useStore(N.notif, (s) => s.centreOpen);
  void lastSeen;
  const unread = N.unreadCount();
  const hasNew = unread > 0 && !silent;
  const [hov, setHov] = useState(false);
  return (
    <Hover side="leftInScreen" widthHint={230} openMs={200} closeMs={0} disabled={open} popup={() => (
      <T color={C.subtext} family={F.mono} size={F.small}>
        {(silent ? 'do not disturb: no pop-ups' : unread + ' new notifications') + '\nright click: do not disturb ' + (silent ? 'off' : 'on')}
      </T>
    )}>
      <Pressable onPress={N.toggleCentre} onPointerDown={(e) => { if (e.button === 273) N.toggleSilent(); }} onHoverChange={setHov}
        style={{ width, height: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: open ? C.text : hov ? C.overlay : hasNew ? withAlpha(C.accent, 0.2) : 'transparent' }}>
        {hasNew && !open ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, backgroundColor: C.accent }} /> : null}
        <T color={open ? C.base : silent ? C.yellow : hasNew ? C.accent : C.muted} family={F.mono} size={11} weight={hasNew ? 'bold' : 'normal'}>
          {(silent ? '\uf1f6' : '\uf0f3') + (hasNew ? ' ' + (unread > 99 ? '99+' : unread) : '')}
        </T>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
      </Pressable>
    </Hover>
  );
}

export function InboxRow({ width }: { width: number }) {
  const unread = useStore(voicemailFile, (s) => s.data.unread || 0);
  const dnd = useStore(voicemailFile, (s) => !!s.data.dnd);
  const speaking = useStore(voicemailFile, (s) => s.data.playing != null);
  const open = useStore(voiceUi, (s) => s.open);
  const [hov, setHov] = useState(false);
  const hasNew = unread > 0;
  return (
    <Pressable onPress={vmToggle} onPointerDown={(e) => { if (e.button === 273) vmStop(); }} onHoverChange={setHov}
      style={{ width, height: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: open ? C.surface : hov ? C.overlay : 'transparent' }}>
      <T color={speaking ? C.mauve : hasNew ? C.accent : C.muted} family={F.mono} size={11} weight={hasNew ? 'bold' : 'normal'}>
        {(speaking ? '\uf028' : dnd ? String.fromCodePoint(0xf009b) : '\uf0e0') + (hasNew ? ' ' + unread : '')}
      </T>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
    </Pressable>
  );
}
