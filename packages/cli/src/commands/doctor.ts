import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ParsedCommand } from '../args.ts';
import { currentOrHeadlessEnv, REPO_ROOT, type Env } from '../env.ts';

/** `fail` means shells cannot be built or run; `warn` means something optional is missing. */
export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

/** Everything `doctor` learns about the machine goes through here, so tests can fake it. */
export interface DoctorSystem {
  bunVersion: string;
  compositor: { env: Env; kind: 'current' | 'headless' } | null;
  /** Standard output and exit code, or null when the program isn't installed. */
  exec(command: string[], env?: Env): { code: number; stdout: string } | null;
  exists(path: string): boolean;
  /** Throws when the shared library cannot be loaded. */
  loadLibrary(path: string): void;
}

const MIN_BUN = '1.4.0';
const PKG_CONFIG = ['wayland-client', 'wayland-cursor', 'cairo', 'pangocairo', 'xkbcommon'];
export const NATIVE_LIB = resolve(REPO_ROOT, 'packages/native/build/libreact_shell_native.so');
const BUILD_TOOLS = ['gcc', 'wayland-scanner'];
const CAPTURE_TOOLS = ['grim', 'ffmpeg', 'wf-recorder'];
/** First choices of `font-sans` / `font-mono` in packages/style; others are substitutes. */
const FONTS = [
  ['sans', ['IBM Plex Sans', 'Noto Sans', 'Ubuntu Sans']],
  ['mono', ['Ubuntu Mono', 'DejaVu Sans Mono']],
] as const;

export function realSystem(): DoctorSystem {
  return {
    bunVersion: Bun.version,
    compositor: currentOrHeadlessEnv(),
    exec(command, env) {
      const path = Bun.which(command[0]!, { PATH: env?.PATH ?? process.env.PATH ?? '' });
      if (!path) return null;
      const result = Bun.spawnSync([path, ...command.slice(1)], { env: env ?? process.env, stdout: 'pipe', stderr: 'ignore', timeout: 5000 });
      return { code: result.exitCode ?? -1, stdout: result.stdout.toString() };
    },
    exists: existsSync,
    loadLibrary(path) {
      const { dlopen } = require('bun:ffi') as typeof import('bun:ffi');
      dlopen(path, { rs_event_size: { args: [], returns: 'int' } }).close();
    },
  };
}

function checkCompositor(system: DoctorSystem): CheckResult[] {
  const reach = 'compositor';
  const layerShell = 'layer-shell protocol';
  const { compositor } = system;
  if (!compositor) {
    const detail = 'no WAYLAND_DISPLAY and no headless Hyprland (systemctl --user start headless-hyprland.service)';
    return [
      { name: reach, status: 'fail', detail },
      { name: layerShell, status: 'fail', detail: 'no compositor to ask' },
    ];
  }
  const label = `${compositor.kind}, ${compositor.env.WAYLAND_DISPLAY}`;
  const info = system.exec(['wayland-info'], compositor.env);
  if (!info) {
    // Without wayland-info, the socket's existence is the best available evidence.
    const display = compositor.env.WAYLAND_DISPLAY ?? '';
    const socket = display.startsWith('/') ? display : `${compositor.env.XDG_RUNTIME_DIR}/${display}`;
    const found = system.exists(socket);
    return [
      { name: reach, status: found ? 'warn' : 'fail', detail: found ? `${label}: socket exists, but not tested (wayland-info missing)` : `${label}: no socket at ${socket}` },
      { name: layerShell, status: 'warn', detail: 'unknown: install wayland-info (wayland-utils)' },
    ];
  }
  if (info.code !== 0) {
    return [
      { name: reach, status: 'fail', detail: `${label}: connection failed` },
      { name: layerShell, status: 'fail', detail: 'no compositor to ask' },
    ];
  }
  const version = /'zwlr_layer_shell_v1',\s*version:\s*(\d+)/.exec(info.stdout)?.[1];
  return [
    { name: reach, status: 'pass', detail: label },
    version
      ? { name: layerShell, status: 'pass', detail: `zwlr_layer_shell_v1 version ${version}` }
      : { name: layerShell, status: 'fail', detail: 'compositor does not advertise zwlr_layer_shell_v1' },
  ];
}

function checkHyprland(system: DoctorSystem): CheckResult {
  const name = 'hyprland ipc';
  const signature = system.compositor?.env.HYPRLAND_INSTANCE_SIGNATURE;
  if (!signature) return { name, status: 'warn', detail: 'not running under Hyprland; workspace widgets use mock data' };
  const reply = system.exec(['hyprctl', 'version', '-j'], system.compositor!.env);
  if (!reply) return { name, status: 'warn', detail: 'hyprctl not installed' };
  if (reply.code !== 0) return { name, status: 'warn', detail: 'hyprctl cannot reach the instance' };
  return { name, status: 'pass', detail: `version ${/"(?:version|tag)":\s*"([^"]+)"/.exec(reply.stdout)?.[1] ?? 'unknown'}` };
}

function checkNativeLib(system: DoctorSystem): CheckResult {
  const name = 'native library';
  if (!system.exists(NATIVE_LIB)) return { name, status: 'fail', detail: 'not built (bun run build:native)' };
  try {
    system.loadLibrary(NATIVE_LIB);
    return { name, status: 'pass', detail: 'loads' };
  } catch (error) {
    return { name, status: 'fail', detail: `does not load: ${(error as Error).message}` };
  }
}

function checkFonts(system: DoctorSystem): CheckResult[] {
  const list = system.exec(['fc-list', ':', 'family']);
  if (!list) return [{ name: 'fonts', status: 'warn', detail: 'unknown: fc-list (fontconfig) not installed' }];
  const families = new Set(list.stdout.split('\n').flatMap((line) => line.split(',')).map((family) => family.trim()).filter(Boolean));
  if (families.size === 0) return [{ name: 'fonts', status: 'fail', detail: 'no fonts installed; text cannot be drawn' }];
  return FONTS.map(([kind, wanted]) => {
    const found = wanted.find((family) => families.has(family));
    return found
      ? { name: `font (${kind})`, status: 'pass', detail: found }
      : { name: `font (${kind})`, status: 'warn', detail: `none of ${wanted.join(', ')}; a system default will be used` };
  });
}

function checkTools(system: DoctorSystem, name: string, tools: string[], purpose: string): CheckResult {
  const missing = tools.filter((tool) => !system.exec([tool, '--version']));
  return missing.length
    ? { name, status: 'warn', detail: `missing ${missing.join(', ')} (needed ${purpose})` }
    : { name, status: 'pass', detail: tools.join(', ') };
}

export function runChecks(system: DoctorSystem): CheckResult[] {
  const bunOk = Bun.semver.order(system.bunVersion, MIN_BUN) >= 0;
  return [
    { name: 'bun', status: bunOk ? 'pass' : 'fail', detail: bunOk ? system.bunVersion : `${system.bunVersion}, need >= ${MIN_BUN}` },
    ...PKG_CONFIG.map((pkg): CheckResult => {
      const result = system.exec(['pkg-config', '--modversion', pkg]);
      if (!result) return { name: pkg, status: 'fail', detail: 'pkg-config not installed' };
      return result.code === 0
        ? { name: pkg, status: 'pass', detail: result.stdout.trim() }
        : { name: pkg, status: 'fail', detail: 'development package not found by pkg-config' };
    }),
    checkTools(system, 'build tools', BUILD_TOOLS, 'to build packages/native'),
    checkNativeLib(system),
    ...checkCompositor(system),
    checkHyprland(system),
    ...checkFonts(system),
    checkTools(system, 'capture tools', CAPTURE_TOOLS, 'for screenshots and video'),
  ];
}

export function formatReport(results: CheckResult[]): string {
  const width = Math.max(...results.map(({ name }) => name.length));
  const rows = results.map(({ name, status, detail }) => `${status.toUpperCase()}  ${name.padEnd(width)}  ${detail}`);
  const count = (status: CheckStatus) => results.filter((result) => result.status === status).length;
  return `${rows.join('\n')}\n\n${count('pass')} passed, ${count('warn')} warnings, ${count('fail')} failed`;
}

export function doctor({ values }: ParsedCommand): number {
  const results = runChecks(realSystem());
  console.log(values.json ? JSON.stringify(results, null, 2) : formatReport(results));
  return results.some(({ status }) => status === 'fail') ? 1 : 0;
}
