// The lane's two headless shells (scripts/hc): ref = Quickshell, cand = the port.
// Only ever the sandboxed instances of HC_LANE (default "tear"), never the live session.
import { fileURLToPath } from 'node:url';

export const TREE = fileURLToPath(new URL('../../..', import.meta.url));
const HY = TREE + 'scripts/hc/hc-hypr.sh';
export const LANE = process.env.HC_LANE || 'tear';
const ENV = { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', HC_LANE: LANE, HC_CPUS: process.env.HC_CPUS || '4,5' };
export type Side = 'ref' | 'cand';

/** `qs ipc call` (ref) or the port's ipc.ts (cand) inside the lane's instance: stdout, trimmed. */
export async function ipc(side: Side, target: string, fn: string, ...args: string[]): Promise<string> {
  const p = Bun.spawn(['nice', '-n', '19', 'taskset', '-c', ENV.HC_CPUS!, HY, side, 'ipc', target, fn, ...args], {
    env: ENV, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore',
  });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  await p.exited;
  // qs prints "Target not found." / "Function not found." on stderr; ipc.ts on stdout
  return (out.trim() || err.trim()).trim();
}
export const both = (target: string, fn: string, ...args: string[]) =>
  Promise.all([ipc('ref', target, fn, ...args), ipc('cand', target, fn, ...args)]).then(([ref, cand]) => ({ ref, cand }));

/** JSON text, parsed when it parses (the two shells indent differently). */
export const norm = (s: string): unknown => { try { return JSON.parse(s); } catch { return s; } };

/** The port's IPC socket in the lane's cand run dir, without the wrapper process:
 *  calls sent this way really overlap (the wrapper spreads them ~50 ms apart). */
export function candSocket(target: string, fn: string, ...args: string[]): Promise<string> {
  const path = `${process.env.HOME}/.cache/rs-hc/lanes/${LANE}/cand/run/obsessive-rice-port.sock`;
  let out = '';
  return new Promise<string>((resolve, reject) => {
    Bun.connect({
      unix: path,
      socket: {
        open(s) { s.write(JSON.stringify([target, fn, ...args]) + '\n'); },
        data(_s, d) { out += d.toString(); },
        close() { resolve(out.trim()); },
        error(_s, e) { reject(e); },
      },
    }).catch(reject);
  });
}
