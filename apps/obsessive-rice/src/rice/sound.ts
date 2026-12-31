// Sounds: Quickshell's SoundEffect (modules/limbo/hand/SoundBank.qml) and the
// timeline's `paplay` cues (services/Timeline.qml playSound), for the port.
// user intent -> the port sounds like the QML shell. Strategy: one short-lived
// `pw-play --volume V file` per cue (no audio library in the process); a cue
// keeps two voices like SoundBank, so quick hovers don't cut each other off.
// RICE_PORT_DRY_RUN=1 (or RICE_PORT_MUTE=1) only logs, so a test shell next to
// the real one stays silent. Every cue is logged as `[sound] ...` for the tests.
import { join } from 'node:path';
import { DRY_RUN, shellPath } from './env.ts';

const MUTE = DRY_RUN || process.env.RICE_PORT_MUTE === '1';
type Proc = ReturnType<typeof Bun.spawn>;

/** Plays one file once (`paplay path` in Timeline.qml); `proc` slot restarts like Process.running = false/true. */
export function playFile(path: string, volume = 1, slot?: { proc: Proc | null }): void {
  if (!path) return;
  const vol = Math.max(0, Math.min(1, volume));
  console.log(`[sound] ${path} vol=${vol.toFixed(2)}${MUTE ? ' (muted)' : ''}`);
  if (MUTE) return;
  try {
    if (slot?.proc && slot.proc.exitCode === null) slot.proc.kill();
    const p = Bun.spawn(['pw-play', '--volume', String(vol), path], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' });
    p.unref();
    if (slot) slot.proc = p;
  } catch (e) {
    console.error('[sound] pw-play failed', e);
  }
}

/** SoundBank.qml: Balatro's card sounds, two voices per name. */
export function soundBank(enabled: () => boolean = () => true) {
  const names = ['paper1', 'card1', 'cardSlide1', 'cardSlide2', 'cardFan2', 'foil1', 'holo1', 'polychrome1', 'negative'];
  const dir = join(shellPath, 'assets/sounds/card');
  const pools: Record<string, { proc: Proc | null }[]> = {};
  for (const n of names) pools[n] = [{ proc: null }, { proc: null }];
  const play = (name: string, _rate?: number, vol?: number) => {
    const pool = pools[name];
    if (!enabled() || !pool) return;
    // first idle voice, else restart the first one (SoundEffect.play() on a playing voice)
    const voice = pool.find((v) => !v.proc || v.proc.exitCode !== null || v.proc.killed) ?? pool[0]!;
    playFile(join(dir, name + '.wav'), vol === undefined ? 1 : vol, voice);
  };
  return {
    play,
    hover: () => play('paper1', 1, 0.35),
    edition(kind: string) {
      if (kind === 'foil') play('foil1', 1, 0.4);
      else if (kind === 'holo') play('holo1', 1, 0.4);
      else if (kind === 'polychrome') play('polychrome1', 1, 0.6);
    },
  };
}
