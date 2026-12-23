// services/Recording.qml: is a take live (dictation via Mic's /tmp/dictate-recording,
// or a voice note to Jilad via /tmp/noman-recording), since when, and a 40-bar mic meter.
import { statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { micFlags } from './services.ts';
import { act, runCmd } from './stores.ts';
import { repoPath } from './env.ts';
import { readFileSync } from 'node:fs';

export const BAR_COUNT = 40;
const zeros = () => Array.from({ length: BAR_COUNT }, () => 0);
const NOMAN = '/tmp/noman-recording';

export interface RecState { noman: boolean; shareMics: boolean; startedAt: number; levels: number[] }
export const recording = createStore<RecState>({ noman: false, shareMics: true, startedAt: 0, levels: zeros() }, () => {
  // Same seed-then-watch shape as the QML: create the flag as "0" if missing.
  try { if (!existsSync(NOMAN)) writeFileSync(NOMAN, '0'); } catch {}
  let meter: ReturnType<typeof Bun.spawn> | null = null;
  let wasActive = false;
  const readNoman = () => { try { return readFileSync(NOMAN, 'utf8').trim() === '1'; } catch { return false; } };
  const refreshShare = async () => {
    const out = await runCmd([join(repoPath, 'scripts/ai/mic-share'), 'status']);
    if (out.trim()) recording.set({ ...recording.get(), shareMics: out.trim() !== 'off' });
  };
  const sync = () => {
    const noman = readNoman();
    const dict = micFlags.get().dictating;
    const active = dict || noman;
    if (noman !== recording.get().noman) recording.set({ ...recording.get(), noman });
    if (active && !wasActive) {
      // user intent (2026-12-18) -> a reload mid-take keeps counting from the real start:
      // the flag's mtime is the start time.
      let t = Date.now();
      try { const m = statSync(dict ? '/tmp/dictate-recording' : NOMAN).mtimeMs; if (m > 0 && m <= t) t = m; } catch {}
      recording.set({ ...recording.get(), startedAt: t, levels: zeros() });
      void refreshShare();
      // mic_level.py owns its parec child, so killing it never leaves a recorder behind.
      // RICE_PORT_NO_MIC=1 (tests) keeps the meter off entirely: the bars stay flat.
      if (process.env.RICE_PORT_NO_MIC !== '1') {
        try {
          meter = Bun.spawn(['python3', '-u', join(repoPath, 'scripts/ai/mic_level.py'), '--parec'], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
          const m = meter;
          (async () => {
            let buf = '';
            for await (const chunk of m.stdout as any) {
              buf += new TextDecoder().decode(chunk);
              let i;
              while ((i = buf.indexOf('\n')) >= 0) {
                const v = Number(buf.slice(0, i)); buf = buf.slice(i + 1);
                if (!Number.isFinite(v)) continue;
                const s = recording.get();
                recording.set({ ...s, levels: [...s.levels.slice(1), v] });
              }
            }
          })().catch(() => {});
        } catch {}
      }
    }
    if (!active && wasActive) { meter?.kill(); meter = null; }
    wasActive = active;
  };
  const unsubMic = micFlags.subscribe(sync);
  const t = setInterval(sync, 250);
  sync();
  return () => { unsubMic(); clearInterval(t); meter?.kill(); meter = null; };
}, 2000);

export const recMode = (dictating: boolean, noman: boolean) => (dictating ? 'dictate' : noman ? 'noman' : '');
export function toggleShareMics() {
  act('mic-share toggle', [join(repoPath, 'scripts/ai/mic-share'), 'toggle']);
  setTimeout(() => void runCmd([join(repoPath, 'scripts/ai/mic-share'), 'status']).then((o) => { if (o.trim()) recording.set({ ...recording.get(), shareMics: o.trim() !== 'off' }); }), 400);
}
export const cancelVoiceNote = () => act('voice note cancel', [join(repoPath, 'scripts/ai/noman-ptt'), 'cancel']);
