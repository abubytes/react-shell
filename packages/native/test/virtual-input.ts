// Builds and drives virtual-input.c.
import { mkdirSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const dir = import.meta.dir;

function run(...cmd: string[]): string {
  const p = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new Error(`${cmd.join(' ')}\n${p.stderr}`);
  return p.stdout.toString().trim();
}

export function buildVirtualInput(): string {
  const build = join(dir, '../build');
  const gen = join(build, `test.${process.pid}`);
  const out = join(build, 'virtual-input');
  mkdirSync(gen, { recursive: true });
  const sources = [join(dir, 'virtual-input.c')];
  for (const name of ['virtual-keyboard-unstable-v1', 'wlr-virtual-pointer-unstable-v1']) {
    const xml = join(dir, `${name}.xml`);
    run('wayland-scanner', 'client-header', xml, join(gen, `${name}-client-protocol.h`));
    run('wayland-scanner', 'private-code', xml, join(gen, `${name}.c`));
    sources.push(join(gen, `${name}.c`));
  }
  const flags = run('pkg-config', '--cflags', '--libs', 'wayland-client', 'xkbcommon').split(/\s+/);
  run('gcc', '-O1', '-Wall', `-I${gen}`, '-o', join(gen, 'out'), ...sources, ...flags);
  renameSync(join(gen, 'out'), out);
  rmSync(gen, { recursive: true });
  return out;
}

export interface VirtualInput {
  send(...commands: string[]): void;
  close(): Promise<number>;
}

export function startVirtualInput(binary: string): VirtualInput {
  const proc = Bun.spawn([binary], { stdin: 'pipe', stdout: 'ignore', stderr: 'inherit' });
  return {
    send(...commands) {
      for (const command of commands) proc.stdin.write(`${command}\n`);
      proc.stdin.flush();
    },
    close() {
      proc.stdin.end();
      return proc.exited;
    },
  };
}
