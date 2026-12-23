// modules/clipboard/Clipboard.qml + services/Cliphist.qml: 560x460 card with a
// filter field and the cliphist history (image entries get a decoded thumbnail),
// over a click-to-close layer. enter copies, del removes, esc closes.
// `cliphist list` and `decode` only read; copy and delete go through act(), so a
// dry run only logs them. Toggle: IpcHandler target "clipboard".
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { useEffect, useMemo, useState } from 'react';
import { Image, Input, Pressable, ScrollView, Surface, Text, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { act, runCmd } from '../rice/stores.ts';
import { ipcHandler } from '../rice/ipc.ts';

const clip = createStore({ open: false, entries: [] as string[], rev: 0 });
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
async function refresh() {
  try {
    const out = await runCmd(['cliphist', 'list']);
    clip.set({ ...clip.get(), entries: out.split('\n').filter((l) => l !== '').slice(0, 200) });
  } catch { clip.set({ ...clip.get(), entries: [] }); }
}
const show = () => { void refresh(); clip.set({ ...clip.get(), open: true }); };
const hide = () => clip.set({ ...clip.get(), open: false });
ipcHandler('clipboard', { toggle: () => (clip.get().open ? hide() : show()), open: show, close: hide });

const previewOf = (e: string) => { const tab = e.indexOf('\t'); return tab >= 0 ? e.substring(tab + 1) : e; };
const idOf = (e: string) => (/^\s*(\d+)\s/.exec(e) || [])[1] || '';
const extOf = (e: string) => { const m = /\[\[\s*binary data[^\]]*\b(png|jpe?g|gif|webp|bmp)\b/i.exec(e); return m ? m[1]!.toLowerCase().replace('jpeg', 'jpg') : ''; };
const imageDir = join(tmpdir(), 'rs-clip-images');
const imageCache = new Map<string, string>();
function imageFor(e: string): string {
  const id = idOf(e), ext = extOf(e);
  if (!id || !ext) return '';
  let p = imageCache.get(id);
  if (p) return p;
  p = join(imageDir, `${id}.${ext}`);
  if (!existsSync(p)) {
    mkdirSync(imageDir, { recursive: true });
    spawnSync('bash', ['-c', `printf %s ${shq(e)} | cliphist decode > ${shq(p)}`]);
  }
  imageCache.set(id, p);
  return p;
}
function pick(e: string | undefined) {
  if (!e) return;
  act('clipboard copy', ['bash', '-c', `printf %s ${shq(e)} | cliphist decode | wl-copy`]);
  hide();
}
function remove(e: string | undefined) {
  if (!e) return;
  act('clipboard delete', ['bash', '-c', `printf %s ${shq(e)} | cliphist delete`]);
  setTimeout(() => void refresh(), 300);
}

function Card() {
  const entries = useStore(clip, (s) => s.entries);
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(0);
  const list = useMemo(() => { const n = q.trim().toLowerCase(); return n ? entries.filter((e) => e.toLowerCase().includes(n)) : entries; }, [entries, q]);
  useEffect(() => setCur(0), [q]);
  return (
    <View style={{ width: 560, height: 460, backgroundColor: C.base, borderWidth: 1, borderColor: C.border, padding: 12, gap: 8 }}>
      <Input
        value={q}
        onChangeText={setQ}
        autoFocus
        placeholder="filter clipboard…"
        onSubmit={() => pick(list[cur])}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide();
          else if (e.key === 'ArrowDown') setCur((c) => Math.min(list.length - 1, c + 1));
          else if (e.key === 'ArrowUp') setCur((c) => Math.max(0, c - 1));
          else if (e.key === 'Delete') remove(list[cur]);
        }}
        style={{ height: 24, paddingHorizontal: 6, backgroundColor: C.surface, borderWidth: 1, borderColor: C.accent, color: C.text, fontFamily: F.mono, fontSize: F.base }}
      />
      <ScrollView style={{ flex: 1 }}>
        {list.map((e, i) => {
          const img = extOf(e) ? imageFor(e) : '';
          return (
            <Pressable key={idOf(e) || i} onHoverIn={() => setCur(i)} onPress={() => pick(e)} style={{ height: img ? 44 : 28, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, backgroundColor: i === cur ? C.overlay : 'transparent' }}>
              {img ? <Image src={img} width={36} height={36} fit="contain" /> : null}
              <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontFamily: F.mono, fontSize: F.small }}>{previewOf(e)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {/* The QML footer ("enter: copy   del: remove   esc: close") sits below a list that
          already fills the card, so it is never on screen; it is left out here too. */}
    </View>
  );
}

export function Clipboard() {
  const open = useStore(clip, (s) => s.open);
  if (!open) return null;
  return (
    <Surface namespace="clipboard" layer="overlay" anchor={['top', 'bottom', 'left', 'right']} exclusiveZone={0} keyboardInteractivity="exclusive" onPressOutside={hide}>
      <Pressable onPress={hide} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Pressable onPress={() => {}}>
          <Card />
        </Pressable>
      </Pressable>
    </Surface>
  );
}
