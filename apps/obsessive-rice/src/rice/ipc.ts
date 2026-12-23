// `qs ipc call <target> <function> [args]` for the port: IpcHandler targets
// register their functions here, and a unix socket in $XDG_RUNTIME_DIR takes
// one "target function arg..." line per connection and answers with the result.
// Call it with scripts/ipc.ts (the Hyprland binds would call that instead of qs).
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';

type Fn = (...args: string[]) => unknown;
const targets = new Map<string, Record<string, Fn>>();

export const ipcSocketPath = join(process.env.XDG_RUNTIME_DIR || '/tmp', 'obsessive-rice-port.sock');

/** IpcHandler { target: name; function f(): ... } */
export function ipcHandler(target: string, fns: Record<string, Fn>): void {
  targets.set(target, { ...(targets.get(target) ?? {}), ...fns });
  start();
}

let started = false;
function start() {
  if (started) return;
  started = true;
  try {
    unlinkSync(ipcSocketPath);
  } catch {}
  Bun.listen({
    unix: ipcSocketPath,
    socket: {
      data(socket, data) {
        const [target = '', fn = '', ...args] = data.toString().trim().split(/\s+/);
        const f = targets.get(target)?.[fn];
        let out: string;
        if (!f) out = `no such function: ${target} ${fn}\n${[...targets].map(([t, fs]) => `${t}: ${Object.keys(fs).join(' ')}`).join('\n')}`;
        else {
          try {
            const r = f(...args);
            out = r === undefined ? '' : typeof r === 'string' ? r : JSON.stringify(r);
          } catch (e) {
            out = `error: ${e}`;
          }
        }
        socket.end(out + '\n');
      },
    },
  });
  process.on('exit', () => {
    try {
      unlinkSync(ipcSocketPath);
    } catch {}
  });
}
