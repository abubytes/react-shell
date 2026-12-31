// Timeline.qml limbo-dashboard visibility: enforced (lockout day in waste, or a block
// whose policy is "limbo"; PolicyPause lifts it), the latched manual toggle and the
// CTRL+ALT hold peek are separate OR'ed sources. user intent -> two arrows pin which
// working screens a peek covers (state/limbo-dashboard.json); the InfoBar never hosts it.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { statePath, Machine } from './env.ts';
import { jsonFile, patchJson, act } from './stores.ts';
import { timeline, runCli } from './timeline.ts';
import { ipcHandler } from './ipc.ts';

const screensPath = join(statePath, 'limbo-dashboard.json');
export const limboScreensFile = jsonFile(screensPath, { schema_version: 1, screens: 'laptop' });
export const pauseFile = jsonFile(join(statePath, 'policy-pause.json'), { paused_until: null as string | null, paused_until_epoch: 0 });
export const limboPeek = createStore({ manual: false, hold: false });
export const limboScreens = () => { const s = limboScreensFile.get().data.screens; return s === 'laptop' || s === 'main' || s === 'both' ? s : 'laptop'; };
export const peekCoversRole = (role: string) => { const s = limboScreens(); return s === 'both' ? role === 'laptop' || role === 'main' : s === role; };
export function limboState() {
  const tl = timeline.get();
  const dayOpen = tl.loaded && !tl.asleep;
  const inLimbo = dayOpen && !tl.active;
  const wasteLocked = inLimbo && tl.lockout;
  const policyLimbo = !!(tl.active && tl.active.policy && tl.active.policy.mode === 'limbo');
  const p = pauseFile.get().data;
  const paused = Number(p.paused_until_epoch || 0) * 1000 > Date.now() || (p.paused_until ? Date.parse(p.paused_until) > Date.now() : false);
  const enforced = (wasteLocked || policyLimbo) && !paused;
  const { manual, hold } = limboPeek.get();
  return { enforced, manual, hold, wasteLocked, selectable: inLimbo, visible: enforced || manual || hold, screens: limboScreens() };
}
export function setLimboScreens(screens: string) {
  const s = screens === 'left' || screens === 'laptop' ? 'laptop' : screens === 'right' || screens === 'main' ? 'main' : screens === 'both' ? 'both' : 'laptop';
  patchJson(screensPath, { screens: s });
  // choosing a screen is "put it here now": latch so the pick survives the hold release
  limboPeek.set({ ...limboPeek.get(), manual: true });
  return s;
}
export function toggleScreenRole(role: string) {
  const r = role === 'left' || role === 'laptop' ? 'laptop' : role === 'right' || role === 'main' ? 'main' : '';
  if (!r) return limboScreens();
  const onL = peekCoversRole('laptop'), onM = peekCoversRole('main');
  const nl = r === 'laptop' ? !onL : onL, nm = r === 'main' ? !onM : onM;
  if (!nl && !nm) return limboScreens(); // the last lit arrow is a no-op
  return setLimboScreens(nl && nm ? 'both' : nl ? 'laptop' : 'main');
}
export const setLockout = (on: boolean) => runCli(['lockout', on ? 'on' : 'off']);
// FocusMode.qml: state/focus-mode.json + laptop DPMS and Xiaomi DDC picture presets.
// Those are real hardware effects: act() (logged only in a dry run).
const focusModePath = join(statePath, 'focus-mode.json');
export const focusModeFile = jsonFile(focusModePath, { active: false });
export function toggleFocusMode() {
  const want = !focusModeFile.get().data.active;
  patchJson(focusModePath, { active: want });
  // Same laptop DPMS dispatch FocusMode.qml sends; the Xiaomi DDC preset script is not
  // ported (hardware-specific) and is only named in the log.
  const mon = Machine.monLaptop;
  act('focus mode ' + (want ? 'on' : 'off') + ' (laptop dpms; ddc preset not ported)',
    ['hyprctl', 'dispatch', `hl.dsp.dpms({ action = "${want ? 'off' : 'on'}", monitor = "${mon}" })`]);
}
const status = () => JSON.stringify({ visible: limboState().visible, manual_visible: limboPeek.get().manual, hold_visible: limboPeek.get().hold, enforced_visible: limboState().enforced, selectable: limboState().selectable, screens: limboScreens() }, null, 2);
ipcHandler('limbo', {
  show: () => { limboPeek.set({ ...limboPeek.get(), manual: true }); },
  hide: () => { limboPeek.set({ ...limboPeek.get(), manual: false }); },
  toggle: () => { limboPeek.set({ ...limboPeek.get(), manual: !limboPeek.get().manual }); return status(); },
  holdShow: () => { limboPeek.set({ ...limboPeek.get(), hold: true }); },
  holdHide: () => { limboPeek.set({ ...limboPeek.get(), hold: false }); },
  setScreens: (s: string) => { setLimboScreens(s); return status(); }, // Timeline.qml returns the status text
  status,
});
// Scroll events carry no modifiers here: the dashboard surface (keyboard on_demand)
// tracks Control from its key events, so ctrl+wheel cycles tabs instead of flipping days.
export const limboKeys = { ctrl: false };
