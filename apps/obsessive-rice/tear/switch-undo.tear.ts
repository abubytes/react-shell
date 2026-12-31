// The switch/undo scripts as a system, in the lane's ref sandbox only (its own pid
// namespace, /run/user, HOME and obsessive-rice copy; the live session is never seen).
// Actions: switch or undo, each clean or with one injected failure (a PATH shim makes
// `hyprctl reload` or `hyprctl dispatch` fail, or SIGKILLs the script right after its
// `luac -p`). Contract (docs/hc-behaviour.md): paths.lua is only ever the original or
// the switched copy; after a clean step, or a switch that failed (it rolls back), the
// running shell is the one paths.lua names; an undo (clean, or with hyprctl failing)
// always gives back the byte-identical paths.lua with Quickshell running and no port.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { assert, choice, expect, host, test, type Choice } from '@anomaly/tear/mbt';
import { LANE, TREE } from './shells.ts';

const HY = TREE + 'scripts/hc/hc-hypr.sh';
const ENV = { ...process.env, LANG: 'C.UTF-8', HC_LANE: LANE, HC_CPUS: process.env.HC_CPUS || '4,5' };
const D = join(process.env.HOME!, `.cache/rs-hc/lanes/${LANE}/ref`);
const ROOT = join(D, 'root');
const PATHS = join(ROOT, 'hypr/lib/paths.lua');
const RICE = process.env.HC_RICE_ROOT || join(process.env.HOME!, 'code/obsessive-rice');
const RS = TREE.replace(/\/$/, '');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const ORIG = readFileSync(join(RICE, 'hypr/lib/paths.lua'));
const ORIG_LINE = 'M.qs = "qs -p " .. shell_quote(M.repo("quickshell"))';
const MARK = '-- react-shell: M.qs runs the port (scripts/switch-to-react-shell.sh; undo: scripts/switch-to-quickshell.sh)';
const SWITCHED = ORIG.toString().replace(ORIG_LINE, MARK + '\nM.qs = shell_quote([==[' + RS + '/scripts/rs-qs]==]) .. " -p " .. shell_quote(M.repo("quickshell"))');
const SHA = { orig: sha(ORIG), switched: sha(SWITCHED) };

type Fault = 'none' | 'reload' | 'dispatch' | 'crash';
type Act = { op: 'switch' | 'undo'; fault: Fault };
type Snap = { paths: 'orig' | 'switched' | 'other'; qs: number; rs: number; qsAnswers: boolean; rsAnswers: boolean };
interface State { last: Act | null; rc: string; before: string }

const run = async (argv: string[], timeoutMs = 30_000) => {
  const p = Bun.spawn(['nice', '-n', '19', ...argv], { env: ENV, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  const t = setTimeout(() => p.kill(), timeoutMs);
  const out = await new Response(p.stdout).text();
  const code = await p.exited; clearTimeout(t);
  return { out, code };
};
// run a script inside the sandbox (a child of its Hyprland) and wait for its exit code
let n = 0;
async function inbox(script: string, timeoutS: number): Promise<string> {
  const tag = `tear-sw-${process.pid}-${n++}`;
  writeFileSync(join(D, `tmp/${tag}.sh`), script);
  await run([HY, 'ref', 'ctl', 'dispatch', `hl.dsp.exec_cmd([==[bash /tmp/${tag}.sh >/tmp/${tag}.log 2>&1; echo $? >/tmp/${tag}.rc]==])`]);
  for (let i = 0; i < timeoutS * 2; i++) {
    if (existsSync(join(D, `tmp/${tag}.rc`))) return readFileSync(join(D, `tmp/${tag}.rc`), 'utf8').trim();
    await Bun.sleep(500);
  }
  return 'timeout';
}
const FAULT_BIN = '/tmp/tear-fault-bin';
function writeShims() {
  const dir = join(D, 'tmp/tear-fault-bin');
  mkdirSync(dir, { recursive: true });
  // write + rename: a shim from the last trial may still be running (ETXTBSY)
  const put = (name: string, body: string) => { writeFileSync(join(dir, name + '.new'), body, { mode: 0o755 }); renameSync(join(dir, name + '.new'), join(dir, name)); };
  const real = (name: string) => `real=$(PATH=\${PATH#${FAULT_BIN}:} command -v ${name})`;
  put('hyprctl', `#!/bin/bash\n${real('hyprctl')}\ncase "$TEAR_FAULT:$1" in reload:reload|dispatch:dispatch) echo "tear: injected hyprctl $1 failure" >&2; exit 1 ;; esac\nexec "$real" "$@"\n`);
  put('luac', `#!/bin/bash\n${real('luac')}\n"$real" "$@" || exit $?\n[ "$TEAR_FAULT" = crash ] && kill -9 $PPID\nexit 0\n`);
}
async function probe(): Promise<{ qs: number; rs: number }> {
  const tag = await inbox(`for p in /proc/[0-9]*; do a=$(tr '\\0' ' ' <$p/cmdline 2>/dev/null) || continue
case $a in "qs -p ${ROOT}/quickshell"*) echo qs ;; *obsessive-rice/src/entry.wayland.tsx*) echo rs ;; esac; done >/tmp/tear-probe.out\n`, 30);
  const out = tag === 'timeout' ? '' : readFileSync(join(D, 'tmp/tear-probe.out'), 'utf8');
  return { qs: out.split('\n').filter((l) => l === 'qs').length, rs: out.split('\n').filter((l) => l === 'rs').length };
}
const answers = async (argv: string[]) => (await run([HY, 'ref', 'run', ...argv], 15_000)).out.includes('visible');
async function snapshot(): Promise<Snap> {
  const s = sha(readFileSync(PATHS));
  const { qs, rs } = await probe();
  return {
    paths: s === SHA.orig ? 'orig' : s === SHA.switched ? 'switched' : 'other', qs, rs,
    qsAnswers: await answers(['qs', '-p', join(ROOT, 'quickshell'), 'ipc', 'call', 'limbo', 'status']),
    rsAnswers: await answers(['env', `XDG_RUNTIME_DIR=/run/user/${process.getuid!()}`, RS + '/scripts/rs-qs', 'ipc', 'call', 'limbo', 'status']),
  };
}

const sw = host<null, Act, string, Snap>({
  async open() {
    writeShims();
    // start from Quickshell with the original file (a clean undo, then the file itself)
    if (sha(readFileSync(PATHS)) !== SHA.orig) await inbox(`RS_RICE_ROOT='${ROOT}' '${RS}/scripts/switch-to-quickshell.sh'\n`, 180);
    if (sha(readFileSync(PATHS)) !== SHA.orig) writeFileSync(PATHS, ORIG);
    rmSync(join(D, 'home/.cache/rs-hc/backup'), { recursive: true, force: true });
    const s = await probe();
    if (s.qs === 0) await inbox(`RS_RICE_ROOT='${ROOT}' '${RS}/scripts/switch-to-quickshell.sh' || true\n`, 180);
    return null;
  },
  act: (_x, a) => inbox(`export PATH=${FAULT_BIN}:$PATH TEAR_FAULT=${a.fault}\nRS_RICE_ROOT='${ROOT}' '${RS}/scripts/switch-to-${a.op === 'switch' ? 'react-shell' : 'quickshell'}.sh'\n`, 240),
  observe: () => snapshot(),
});

export default test<Act, State, { sw: typeof sw }>({
  id: 'switch-undo-sandbox',
  maxSteps: 4,
  hosts: { sw },
  state: () => ({ last: null, rc: '', before: 'orig' }),
  choices(): Choice<Act>[] {
    return (['switch', 'undo'] as const).flatMap((op) => [
      choice<Act>({ op, fault: 'none' }, 3), choice<Act>({ op, fault: 'reload' }), choice<Act>({ op, fault: 'dispatch' }), choice<Act>({ op, fault: 'crash' }),
    ]);
  },
  act(w, a) { w.state.last = a; w.state.before = (w.snapshots.sw as Snap | undefined)?.paths ?? 'orig'; w.hosts.sw.send(a); },
  reply(w, _sent, rc) { w.state.rc = String(rc); },
  check(w) {
    const s = w.snapshots.sw as Snap;
    const a = w.state.last;
    assert(s.paths !== 'other', 'paths-is-original-or-switched', 'paths.lua is neither the original nor the switched copy');
    // a clean step, or a failed switch (its ERR trap rolls back), leaves the shell paths.lua names
    // ... and so does an undo whose hyprctl fails (it still starts Quickshell); only a
    // SIGKILL can leave a mixed state, which the next clean step must repair
    const settled = !a || a.fault !== 'crash' && (a.fault === 'none' || a.op === 'undo' || w.state.rc !== '0');
    if (settled) {
      const want = s.paths === 'orig' ? { qs: true, qsAnswers: true, rs: 0 } : { qs: false, rsAnswers: true, rs: 1 };
      const got = s.paths === 'orig' ? { qs: s.qs > 0, qsAnswers: s.qsAnswers, rs: s.rs } : { qs: s.qs > 0, rsAnswers: s.rsAnswers, rs: s.rs };
      expect(got, 'running-shell-matches-paths').toEqual(want);
    }
    // a switch that started from the original and failed puts it back (a second switch only refuses)
    if (a && a.op === 'switch' && a.fault !== 'crash' && w.state.rc !== '0' && w.state.before === 'orig') expect(s.paths, 'failed-switch-rolls-back').toEqual('orig');
    if (a && a.op === 'undo' && a.fault !== 'crash') expect(s.paths, 'undo-restores-byte-identical').toEqual('orig');
  },
});
