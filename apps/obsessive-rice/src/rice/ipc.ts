// `qs ipc call <target> <function> [args]` for the port: IpcHandler targets
// register their functions here, and a unix socket in $XDG_RUNTIME_DIR takes
// one request line per connection (see the socket handler) and answers with the result.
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

/** Runs a registered function like `qs ipc call` does and returns what it prints. */
export async function callIpc(target: string, fn: string, ...args: string[]): Promise<string> {
  const f = targets.get(target)?.[fn];
  // `qs ipc show`
  if (target === '__show__') return [...targets].map(([t, fs]) => `target ${t}\n` + Object.keys(fs).map((n) => `  function ${n}()`).join('\n')).join('\n');
  // the same words `qs ipc call` prints
  if (!f) return targets.has(target) ? 'Function not found.' : 'Target not found.';
  try {
    const r = await f(...args);
    return r === undefined ? '' : typeof r === 'string' ? r : JSON.stringify(r);
  } catch (e) {
    return `error: ${e}`;
  }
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
      async data(socket, data) {
        // one line: a JSON array ["target", "fn", ...args] (keeps quoted args whole),
        // or the older "target fn arg..." split on whitespace
        const line = data.toString().trim();
        let parts: string[];
        try { parts = line.startsWith('[') ? (JSON.parse(line) as unknown[]).map(String) : line.split(/\s+/); }
        catch { parts = line.split(/\s+/); }
        const [target = '', fn = '', ...args] = parts;
        socket.end((await callIpc(target, fn, ...args)) + '\n');
      },
    },
  });
  process.on('exit', () => {
    try {
      unlinkSync(ipcSocketPath);
    } catch {}
  });
}
