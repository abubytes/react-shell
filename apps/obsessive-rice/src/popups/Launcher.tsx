// Launcher.qml + services/AppList.qml: 520x420 card centred over a full-screen
// click-to-close layer, search field, 36px rows (22px icon, name, generic/comment).
// user intent (AppList) -> most-used apps on top, also inside search matches.
// Strategy: same ranking (count, then lastUsed, then name) read from
// state/launcher-usage.json; the port does not write it (read-only test), and a
// launch goes through act() so a dry run only logs it.
// Toggle: `scripts/ipc.ts launcher toggle` (IpcHandler target launcher), or SIGUSR1.
import { useEffect, useMemo, useState } from 'react';
import { Image, Input, Pressable, Surface, View } from '@react-shell/core';
import { createStore, useApps, useStore, type AppEntry } from '@react-shell/services';
import { qtIconPath } from '../rice/icons.ts';
import { join } from 'node:path';
import { C, F } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { statePath } from '../rice/env.ts';
import { act, jsonFile } from '../rice/stores.ts';
import { ipcHandler } from '../rice/ipc.ts';

const usageFile = jsonFile(join(statePath, 'launcher-usage.json'), { usage: {} as Record<string, { count?: number; lastUsed?: number }> });
export const launcherOpen = createStore({ open: process.env.RICE_PORT_LAUNCHER_OPEN === '1' });
process.on('SIGUSR1', () => launcherOpen.set({ open: !launcherOpen.get().open }));
const close = () => launcherOpen.set({ open: false });
ipcHandler('launcher', {
  open: () => launcherOpen.set({ open: true }),
  close,
  toggle: () => launcherOpen.set({ open: !launcherOpen.get().open }),
});

const ROW = 36;
const VISIBLE = 10;

function Row({ app, current, onHover, onPress }: { app: AppEntry; current: boolean; onHover: () => void; onPress: () => void }) {
  const src = qtIconPath(app.icon ?? '', 22);
  const sub = app.genericName || app.comment;
  return (
    <Pressable onHoverIn={onHover} onPress={onPress} style={{ height: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 10, backgroundColor: current ? C.overlay : 'transparent' }}>
      {src ? <Image src={src} width={22} height={22} fit="contain" /> : null}
      <View style={{ flex: 1 }}>
        <T color={C.text} family={F.sans} size={F.base} lines={1}>{app.name}</T>
        {sub ? <T color={C.muted} family={F.sans} size={F.small} lines={1}>{sub}</T> : null}
      </View>
    </Pressable>
  );
}

function Card() {
  const { apps } = useApps();
  const usage = useStore(usageFile, (s) => s.data.usage ?? {});
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(0);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const idOf = (a: AppEntry) => a.id.replace(/\.desktop$/, '');
    const cnt = (a: AppEntry) => usage[idOf(a)]?.count ?? 0;
    const last = (a: AppEntry) => usage[idOf(a)]?.lastUsed ?? 0;
    return apps
      .filter((a) => !needle || a.name.toLowerCase().includes(needle) || a.genericName.toLowerCase().includes(needle) || a.comment.toLowerCase().includes(needle))
      .slice()
      .sort((a, b) => cnt(b) - cnt(a) || last(b) - last(a) || a.name.localeCompare(b.name));
  }, [apps, usage, q]);
  useEffect(() => setCur(0), [q]);
  const launch = (a: AppEntry | undefined) => {
    if (!a) return;
    close();
    act(`launch ${a.id}`, ['gtk-launch', a.id]);
  };
  const first = Math.max(0, Math.min(cur - VISIBLE + 1, list.length - VISIBLE));
  const top = Math.min(first, cur);
  return (
    // anchors.margins 12 from the card's outer edge (the 1px border is inside it)
    <View style={{ width: 520, height: 420, backgroundColor: C.base, borderWidth: 1, borderColor: C.border, padding: 11, gap: 8 }}>
      <Input
        value={q}
        onChangeText={setQ}
        autoFocus
        placeholder="search apps…"
        onSubmit={() => launch(list[cur])}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
          else if (e.key === 'ArrowDown') setCur((c) => Math.min(list.length - 1, c + 1));
          else if (e.key === 'ArrowUp') setCur((c) => Math.max(0, c - 1));
        }}
        style={{ height: 28, paddingHorizontal: 9, backgroundColor: C.surface, borderWidth: 1, borderColor: C.accent, color: C.text, fontFamily: F.sans, fontSize: F.large }}
      />
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {list.slice(top, top + VISIBLE).map((a, i) => (
          <Row key={a.id} app={a} current={top + i === cur} onHover={() => setCur(top + i)} onPress={() => launch(a)} />
        ))}
      </View>
    </View>
  );
}

export function Launcher({ output }: { output?: string }) {
  const open = useStore(launcherOpen, (s) => s.open);
  if (!open) return null;
  return (
    <Surface namespace="launcher" output={output} layer="overlay" anchor={["top", "bottom", "left", "right"]} exclusiveZone={0} keyboardInteractivity="exclusive" onPressOutside={close}>
      <Pressable onPress={close} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Pressable onPress={() => {}}>
          <Card />
        </Pressable>
      </Pressable>
    </Surface>
  );
}
