// VolumeOsd.qml + VolumeOsdCard.qml + the read side of services/Volume.qml.
// user intent (Volume.qml) -> the popup lists the physical outputs (alsa/bluez),
// pops on any level or mute change, hides 1.4 s after the last one, and never
// pops for outputs appearing at startup. Strategy here: one long-lived
// `pactl subscribe`; a sink event re-reads `pactl -f json list sinks` (coalesced),
// and only a changed pct/mute restarts the hide timer. The volume keys
// (GlobalShortcut volumeUp/volumeDown, `volume up|down|flash`) are rice/compatIpc.ts.
import { useEffect, useState } from 'react';
import { Surface, View } from '@react-shell/core';
import { createStore, useStore, type Store } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { runCmd } from '../rice/stores.ts';

const EXCLUDED = ['mac-sink', 'MacMicPlay', 'MacMicBuiltinPlay', 'MacMicExternalPlay', 'phone_wifi_mic_clock'];
const HOLD_MS = 1400;
export interface OsdRow { name: string; label: string; pct: number; muted: boolean }
const DEMO = process.env.RICE_PORT_DEMO_OSD === '1';
const demoRows: OsdRow[] = [
  { name: 'alsa_output.pci-0000_00_1f.3.analog-stereo', label: 'Built-in Audio Analog Stereo', pct: 45, muted: false },
  { name: 'bluez_output.demo', label: 'Headset', pct: 30, muted: true },
];

type OsdState = { rows: OsdRow[]; shown: boolean };
let osdFlash: (() => void) | null = null;
/** Volume.qml hideTimer.restart(): show the popup for 1.4 s (`volume flash`, every key step). */
export const flashVolumeOsd = () => osdFlash?.();
/** Re-read the sinks now (after a step), instead of waiting for pactl subscribe. */
export const readVolumeNow = () => osdRead?.();
let osdRead: (() => void) | null = null;
export const volumeOsd: Store<OsdState> = createStore<OsdState>({ rows: DEMO ? demoRows : [], shown: DEMO }, () => {
  if (DEMO) return () => {};
  const get = () => volumeOsd.get();
  const set = (p: Partial<OsdState>) => volumeOsd.patch(p);
  let hide: ReturnType<typeof setTimeout> | null = null;
  let armed = false;
  let pending: ReturnType<typeof setTimeout> | null = null;
  const read = async () => {
    const out = await runCmd(['pactl', '-f', 'json', 'list', 'sinks'], { timeoutMs: 3000 });
    let sinks: any[] = [];
    try { sinks = JSON.parse(out); } catch { return; }
    const all: OsdRow[] = sinks.filter((s) => !EXCLUDED.includes(String(s.name))).map((s) => {
      const ch = Object.values(s.volume ?? {}) as any[];
      const pct = ch.length ? Math.round(ch.reduce((a, c) => a + parseInt(String(c.value_percent), 10), 0) / ch.length) : 0;
      return { name: String(s.name), label: String(s.description || s.name), pct, muted: !!s.mute };
    });
    const phys = all.filter((x) => /^(alsa_output|bluez_output)\./.test(x.name));
    const want = phys.length ? phys : all;
    const cur = get().rows;
    const sameSet = cur.length === want.length && cur.every((c, i) => c.name === want[i]!.name);
    const changed = sameSet && want.some((w, i) => w.pct !== cur[i]!.pct || w.muted !== cur[i]!.muted);
    if (!sameSet || changed) set({ rows: want });
    if (changed && armed) flash();
  };
  const flash = () => {
    set({ shown: true });
    if (hide) clearTimeout(hide);
    hide = setTimeout(() => set({ shown: false }), HOLD_MS);
  };
  osdFlash = flash;
  const proc = Bun.spawn(['pactl', 'subscribe'], { stdout: 'pipe', stderr: 'ignore' });
  (async () => {
    const dec = new TextDecoder();
    for await (const chunk of proc.stdout as any) {
      if (!/on sink #/.test(dec.decode(chunk))) continue;
      if (!pending) pending = setTimeout(() => { pending = null; void read(); }, 30);
    }
  })().catch(() => {});
  osdRead = () => void read();
  void read();
  const arm = setTimeout(() => { armed = true; void read(); }, 3000);
  return () => { proc.kill(); clearTimeout(arm); if (hide) clearTimeout(hide); };
});

function Bar({ pct, color }: { pct: number; color: string }) {
  // Behavior on width: 120 ms OutCubic, done as a short state glide.
  const [w, setW] = useState(pct);
  useEffect(() => {
    const from = w, start = Date.now();
    const id = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / 120);
      setW(from + (pct - from) * (1 - Math.pow(1 - t, 3)));
      if (t >= 1) clearInterval(id);
    }, 16);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pct]);
  return (
    <View style={{ height: 6, backgroundColor: C.overlay }}>
      <View style={{ height: 6, width: `${Math.max(0, Math.min(100, w))}%`, backgroundColor: color }} />
    </View>
  );
}

export function VolumeOsd({ output }: { output: string }) {
  const { rows, shown } = useStore(volumeOsd);
  if (!shown || rows.length === 0) return null;
  const pad = 10;
  const h = pad * 2 + rows.length * 30 + (rows.length - 1) * pad;
  return (
    <Surface namespace="volume-osd" output={output} layer="overlay" anchor={['bottom']} margin={{ bottom: 90 }} width={300} height={h} exclusiveZone={-1} keyboardInteractivity="none">
      <View style={{ width: 300, height: h, backgroundColor: C.base, borderWidth: 1, borderColor: C.border, padding: pad, gap: pad }}>
        {rows.map((r) => (
          <View key={r.name} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', height: 20 }}>
              <View style={{ flex: 1, marginRight: pad }}>
                <T color={r.muted ? C.muted : C.subtext} family={F.sans} size={F.base} lines={1}>{r.label}</T>
              </View>
              <T color={r.muted ? C.red : C.text} family={F.mono} size={F.large}>{(r.muted ? 'muted ' : '') + r.pct + '%'}</T>
            </View>
            <Bar pct={r.pct} color={r.muted ? C.muted : C.accent} />
          </View>
        ))}
      </View>
    </Surface>
  );
}
