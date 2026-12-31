// services/Snip.qml: the region snip's open/close state, its IpcHandler (target "snip") and
// the encode step (scripts/runtime/snip-encode.sh: crop, JPEG bytes as image/png, written to
// /tmp/screenshot.png and wl-copy'd). Like every effect in the port, the encode is only
// logged under RICE_PORT_DRY_RUN.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { repoPath } from './env.ts';
import { act } from './stores.ts';
import { ipcHandler } from './ipc.ts';

export const snip = createStore({ active: false });
export const Snip = {
  encodeScript: join(repoPath, 'scripts/runtime/snip-encode.sh'),
  open: () => snip.set({ active: true }),
  close: () => snip.set({ active: false }),
  toggle: () => snip.set({ active: !snip.get().active }),
  encode(path: string, w: number, h: number, x: number, y: number) {
    act('snip encode', [Snip.encodeScript, path, String(Math.round(w)), String(Math.round(h)), String(Math.round(x)), String(Math.round(y))]);
  },
};

ipcHandler('snip', {
  open: () => Snip.open(),
  close: () => Snip.close(),
  toggle: () => Snip.toggle(),
});
