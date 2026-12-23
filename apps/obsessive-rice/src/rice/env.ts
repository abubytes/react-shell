// Port of Config.qml + Machine.qml: where the rice lives and the machine facts.
// user intent -> never hardcode the checkout: RICE_ROOT / RICE_STATE_DIR / RICE_ENV_FILE
// win; otherwise the rice is looked for next to this repo (../obsessive-rice) and then
// under $HOME/code/obsessive-rice.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const env = process.env;
const HOME = env.HOME ?? '';

function guessRoot(): string {
  const here = dirname(new URL(import.meta.url).pathname);
  const candidates = [resolve(here, '../../../../../obsessive-rice'), join(HOME, 'code/obsessive-rice')];
  return candidates.find((c) => existsSync(join(c, 'quickshell/shell.qml'))) ?? candidates[1]!;
}

export const repoPath = env.RICE_ROOT || env.OBSESSIVE_RICE_ROOT || guessRoot();
export const statePath = env.RICE_STATE_DIR || env.OBSESSIVE_RICE_STATE_DIR || join(repoPath, 'state');
export const shellPath = join(repoPath, 'quickshell');
export const iconsPath = join(shellPath, 'assets/icons') + '/';
export const envFile = env.RICE_ENV_FILE || join(env.XDG_CONFIG_HOME || join(HOME, '.config'), 'obsessive-rice/rice.env');
/** RICE_PORT_DRY_RUN=1: actions that change the world are logged, not run. */
export const DRY_RUN = env.RICE_PORT_DRY_RUN === '1';

type Entry = { value: string; literal: boolean };
function parse(text: string): Record<string, Entry> {
  const out: Record<string, Entry> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^export\s+/, '');
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2]!.trim();
    let literal = false;
    const q = v.charAt(0);
    if (q === '"' || q === "'") {
      const close = v.indexOf(q, 1);
      v = close > 0 ? v.slice(1, close) : v.slice(1);
      literal = q === "'";
    } else v = v.replace(/\s+#.*$/, '').trim();
    out[m[1]!] = { value: v, literal };
  }
  return out;
}
const read = (p: string) => {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return '';
  }
};
const machine = parse(read(envFile));
const example = parse(read(join(repoPath, 'config/rice.env.example')));

function lookup(name: string, depth: number): string {
  if (name === 'RICE_ROOT') return repoPath;
  if (name === 'RICE_STATE_DIR') return statePath;
  const v = resolveKey(name, depth + 1);
  return v ?? env[name] ?? '';
}
function expand(s: string, depth: number): string {
  if (depth > 16) return s;
  if (s.startsWith('~/')) s = HOME + s.slice(1);
  s = s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_m, n, def) => {
    const v = lookup(n, depth);
    return v === '' ? expand(def, depth + 1) : v;
  });
  s = s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, n) => lookup(n, depth));
  return s.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, n) => lookup(n, depth));
}
function resolveKey(key: string, depth: number): string | null {
  if (env[key] !== undefined) return String(env[key]);
  const e = machine[key] ?? example[key];
  if (!e) return null;
  return e.literal ? e.value : expand(e.value, depth);
}
export const machineGet = (key: string, fallback = '') => resolveKey(key, 0) ?? fallback;

export const Machine = {
  monLaptop: machineGet('RICE_MON_LAPTOP'),
  monMain: machineGet('RICE_MON_MAIN'),
  monInfo: machineGet('RICE_MON_INFO'),
  weQuotaEndpoint: machineGet('WE_QUOTA_ENDPOINT'),
  bun: machineGet('RICE_BUN') || 'bun',
  hijriCli: machineGet('RICE_HIJRI_CLI'),
  prayerCli: machineGet('RICE_PRAYER_CLI'),
  awwApi: machineGet('AWW_API'),
  awApi: machineGet('AW_API'),
};

export const Config = {
  aiUsageApiBase: env.AI_USAGE_API_BASE || 'http://127.0.0.1:8768',
  oalarmApiBase: env.ALARM_API || 'http://127.0.0.1:8770',
  weatherCity: env.WEATHER_CITY || 'Cairo, Egypt',
  weatherLatitude: Number(env.WEATHER_LATITUDE || 30.0444),
  weatherLongitude: Number(env.WEATHER_LONGITUDE || 31.2357),
  resourceDiskPath: HOME || '/',
};
