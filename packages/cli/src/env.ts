import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../..');

export type Env = Record<string, string>;

/** What scripts/hypr-env.sh prints: `export KEY=value`, with bash %q quoting. */
export function parseExports(text: string): Env {
  const env: Env = {};
  for (const line of text.split('\n')) {
    const match = /^export (\w+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]!] = match[2]!.replace(/\\(.)/g, '$1');
  }
  return env;
}

/** `process.env` plus overrides, without undefined values. */
export function baseEnv(overrides: Env = {}): Env {
  const env: Env = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  const localBin = `${homedir()}/.local/bin`;
  if (!(env.PATH ?? '').split(':').includes(localBin)) env.PATH = `${env.PATH ?? ''}:${localBin}`;
  return { ...env, ...overrides };
}

/** Environment for a client of the headless Hyprland, or null if it isn't running. */
export function headlessEnv(): Env | null {
  const result = Bun.spawnSync(['bash', resolve(REPO_ROOT, 'scripts/hypr-env.sh')], { stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) return null;
  const exports = parseExports(result.stdout.toString());
  if (!exports.WAYLAND_DISPLAY || !exports.HYPRLAND_INSTANCE_SIGNATURE) return null;
  const env = baseEnv(exports);
  delete env.DISPLAY; // never fall back to an X server
  return env;
}

/** The session's own compositor if there is one, else the headless one. */
export function currentOrHeadlessEnv(): { env: Env; kind: 'current' | 'headless' } | null {
  if (process.env.WAYLAND_DISPLAY) return { env: baseEnv(), kind: 'current' };
  const env = headlessEnv();
  return env && { env, kind: 'headless' };
}

/** Absolute path of an entry file given on the command line, or null. */
export function resolveEntry(entry: string): string | null {
  const path = resolve(entry);
  return existsSync(path) && statSync(path).isFile() ? path : null;
}
