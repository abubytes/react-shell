// modules/keyboard/KeyboardPanel.qml + KeyboardBoard.qml + services/Keyboard.qml (prefs and
// pressed keys): the info strip's keyboard legend while that screen is on workspace 9006.
// user intent -> a legend, not a layout switcher: the G815 is ANSI, so draw its 15-unit
// letter cluster with the active layout's glyphs (keymaps.js runs as-is) and keep the US
// legend in the corner when it differs. Pressed keys come from /tmp/obsessive-rice-keys,
// which Hyprland lua fills; "press: on/off" is a view preference in state/keyboard.json.
import { useState } from 'react';
import { Pressable, Surface, Text, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, F } from '../theme.ts';
import { shellPath, statePath } from '../rice/env.ts';
import { jsonFile, patchJson } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { hypr } from '../rice/hypr.ts';
import { keyboard } from '../rice/services.ts';
import { ipcHandler } from '../rice/ipc.ts';

const Keymaps = loadQmlJs<any>(join(shellPath, 'modules/keyboard/keymaps.js'));
const prefsPath = join(statePath, 'keyboard.json');
const prefs = jsonFile(prefsPath, { schema_version: 1, show_pressed: true });
const pressedPath = '/tmp/obsessive-rice-keys';

// Keyboard.qml's pressedFile: a watched FileView over space-separated xkb codes.
const pressed = createStore<Record<string, true>>({}, () => {
  const read = () => {
    const map: Record<string, true> = {};
    try {
      for (const p of readFileSync(pressedPath, 'utf8').trim().split(/\s+/)) {
        const n = Number(p);
        if (Number.isFinite(n) && n > 0) map[String(n)] = true;
      }
    } catch {}
    pressed.set(map);
  };
  try { readFileSync(pressedPath); } catch { try { writeFileSync(pressedPath, ''); } catch {} }
  read();
  // A key press rewrites the file; an inotify watch on /tmp would wake on every temp file, so poll.
  const t = setInterval(read, 120);
  return () => clearInterval(t);
}, 0);

const toggleShowPressed = () => {
  const on = !(prefs.get().data.show_pressed !== false);
  patchJson(prefsPath, { show_pressed: on });
  if (!on) { try { writeFileSync(pressedPath, ''); } catch {} }
};
ipcHandler('keyboard', {
  togglepress: () => { toggleShowPressed(); return ''; },
  status: () => `layout=${keyboard.get().label} show_pressed=${prefs.get().data.show_pressed !== false}`,
});

const PAD = 8; // Appearance.sizes.padding * 2
const GAP = 2;
const NONE: Record<string, true> = {};

function Board({ width, label, arabic, down }: { width: number; label: string; arabic: boolean; down: Record<string, true> }) {
  const rows: any[][] = Keymaps.rowsFor(label);
  const slot = Math.max(0, width - PAD * 2) / 15;
  const keyH = Math.max(1, slot - GAP);
  return (
    <View style={{ padding: PAD }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', height: keyH, marginTop: r ? GAP : 0 }}>
          {row.map((k, i) => {
            const mod = !!k.mod;
            const main = String(k.main || '');
            const shift = String(k.shift || '');
            const phys = String(k.phys || '');
            const showShift = !mod && shift !== '' && shift.toLowerCase() !== main.toLowerCase();
            const showPhys = !mod && phys !== '' && phys.toLowerCase() !== main.toLowerCase();
            const isDown = Number(k.code) > 0 && !!down[String(k.code)];
            const last = i === row.length - 1;
            const fam = arabic ? F.arabic : F.mono;
            return (
              <View key={i} style={{ width: (Number(k.u) || 1) * slot, height: keyH, paddingRight: last ? 0 : GAP }}>
                <View style={{ flex: 1, backgroundColor: isDown ? C.text : C.surface, borderWidth: 1, borderColor: isDown ? C.text : C.border }}>
                  {showShift ? <Text style={{ position: 'absolute', left: GAP - 1, top: GAP - 1, color: isDown ? C.base : C.muted, fontFamily: fam, fontSize: F.small }}>{shift}</Text> : null}
                  {showPhys ? <Text style={{ position: 'absolute', right: GAP - 1, top: GAP - 1, color: isDown ? C.base : C.overlay, fontFamily: F.mono, fontSize: F.small }}>{phys}</Text> : null}
                  <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: mod ? 0 : GAP - 1, alignItems: 'center', justifyContent: mod ? 'center' : 'flex-end' }}>
                    <Text style={{ color: isDown ? C.base : mod ? C.muted : C.text, fontFamily: !mod && arabic ? F.arabic : F.mono, fontSize: mod ? F.small : F.base, fontWeight: mod ? 'normal' : 'medium' }}>{main}</Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function KeyboardPanel({ output, width }: { output: string; width: number }) {
  const activeWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === output)?.activeWorkspace ?? 0);
  const kb = useStore(keyboard, (s) => s);
  const showPressed = useStore(prefs, (s) => s.data.show_pressed !== false);
  const [hov, setHov] = useState(false);
  if (activeWs !== 9006) return null;
  return <KeyboardSurface output={output} width={width} kb={kb} showPressed={showPressed} hov={hov} setHov={setHov} />;
}

// Split so the pressed-keys poll only runs while the panel is mapped.
function KeyboardSurface({ output, width, kb, showPressed, hov, setHov }: any) {
  const down = useStore(pressed, (s) => s);
  return (
    <Surface output={output} namespace="rice-keyboard" layer="top" anchor={{ top: true, bottom: true, left: true, right: true }} exclusiveZone={0}>
      <View style={{ flex: 1, backgroundColor: C.base }}>
        <View style={{ height: 40, backgroundColor: C.surface, borderBottomWidth: 1, borderColor: C.overlay, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 6 }}>
          <Text style={{ flex: 1, color: C.subtext, fontFamily: F.mono, fontSize: F.small, fontWeight: 'bold' }}>KEYBOARD</Text>
          <Pressable onPress={toggleShowPressed} onHoverChange={setHov} style={{ width: 72, height: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: hov ? C.overlay : 'transparent' }}>
            <Text style={{ color: showPressed ? C.yellow : C.muted, fontFamily: F.mono, fontSize: F.small }}>{showPressed ? 'press: on' : 'press: off'}</Text>
          </Pressable>
          <View style={{ width: 8 }} />
          <Text style={{ color: C.text, fontFamily: F.mono, fontSize: F.base, fontWeight: 'bold' }}>{kb.label}</Text>
        </View>
        <View style={{ height: 22, paddingLeft: 10, justifyContent: 'center' }}>
          <Text numberOfLines={1} style={{ color: C.muted, fontFamily: F.mono, fontSize: F.small }}>{kb.keymapName}</Text>
        </View>
        <View style={{ height: 1, backgroundColor: C.overlay }} />
        <Board width={width} label={kb.label} arabic={kb.label === 'AR'} down={showPressed ? down : NONE} />
      </View>
    </Surface>
  );
}
