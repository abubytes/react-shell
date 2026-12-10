import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { headlessEnv, REPO_ROOT, type Env } from '../../packages/cli/src/env.ts';
import { Hyprland, type Box, type Layer, type Monitor } from '../../packages/cli/src/hyprland.ts';
import { captureScreenshot, captureVideo, ShellProcess, sleep, waitForLayers } from '../../packages/cli/src/process.ts';
import { ARTIFACTS, crop, diffImages, type Rgb } from './image.ts';
import { readPng, type Image } from './png.ts';

export { ShellExitedError, sleep } from '../../packages/cli/src/process.ts';
export type { Layer, Monitor } from '../../packages/cli/src/hyprland.ts';

const OUTPUT = 'HEADLESS-1';
const env = headlessEnv();
// Screenshots must not show the notifications of whoever runs the tests.
if (env) delete env.REACT_SHELL_DBUS_NOTIFICATIONS;

/** Why e2e tests cannot run at all on this machine, or null. */
export const noCompositor: string | null = env
  ? null
  : 'no headless Hyprland is running (systemctl --user start headless-hyprland.service)';

/** With E2E_REQUIRE=1 a reason to skip is an error, so CI can't go green by skipping everything. */
export function skipReason(reason: string | null): string | null {
  if (reason && process.env.E2E_REQUIRE === '1') throw new Error(`E2E_REQUIRE=1, but: ${reason}`);
  if (reason) console.warn(`[e2e] skipping: ${reason}`);
  return reason;
}

export const artifact = (name: string) => join(ARTIFACTS, name);

const headless = (): Env => {
  if (!env) throw new Error(noCompositor!);
  return env;
};

export const hyprland = (): Hyprland => new Hyprland(headless());

export async function monitor(): Promise<Monitor> {
  const found = (await hyprland().monitors()).find(({ name }) => name === OUTPUT);
  if (!found) throw new Error(`${OUTPUT} is not connected`);
  return found;
}

/** Captures the whole output. Kept at `name` under artifacts/e2e if given, otherwise discarded. */
export async function screenshot(name?: string): Promise<Image> {
  const scratch = name ? null : mkdtempSync(join(tmpdir(), 'rs-shot-'));
  const path = name ? artifact(name) : join(scratch!, 'shot.png');
  mkdirSync(dirname(path), { recursive: true });
  try {
    await captureScreenshot(headless(), path);
    return readPng(path);
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Records for about `seconds`. On a loaded machine the recorder starts late and the file comes out
 * shorter, so the actual length is returned and nothing should depend on the first second.
 */
export async function recordVideo(name: string, seconds: number): Promise<{ path: string; seconds: number }> {
  const path = artifact(name);
  mkdirSync(dirname(path), { recursive: true });
  await captureVideo(headless(), path, seconds);
  const probe = Bun.spawnSync(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]);
  return { path, seconds: Number(probe.stdout.toString()) };
}

/** The average colour of a region in each of `fps` frames per second of a video. */
export function videoColors(path: string, { x, y, width, height }: Box, fps = 5): Rgb[] {
  const filter = `fps=${fps},crop=${width}:${height}:${x}:${y},scale=1:1:flags=area`;
  const { exitCode, stdout, stderr } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', path, '-vf', filter, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  if (exitCode !== 0) throw new Error(`ffmpeg: ${stderr.toString()}`);
  return Array.from({ length: stdout.length / 3 }, (_, i) => [stdout[i * 3]!, stdout[i * 3 + 1]!, stdout[i * 3 + 2]!] as const);
}

/** Other clients' exclusive zones can move a surface at any time, so a region may be looked up afresh. */
export type Region = Box | (() => Promise<Box>);
const resolveRegion = async (region: Region) => (typeof region === 'function' ? region() : region);

/** Screenshots until a region satisfies `done`, or fails after `timeoutMs`. Returns the last one. */
export async function waitForRegion(region: Region, done: (part: Image) => boolean, what: string, timeoutMs = 6000): Promise<Image> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const box = await resolveRegion(region);
    const image = await screenshot();
    if (done(crop(image, box))) return image;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await sleep(150);
  }
}

/** Waits for animations to finish: two screenshots in a row that match, give or take a ticking clock. */
export async function waitForStill(region: Region, maxFraction = 0.01): Promise<Image> {
  let previous: Image | undefined;
  return waitForRegion(
    region,
    (part) => {
      const still = previous?.width === part.width && previous.height === part.height && diffImages(previous, part).fraction <= maxFraction;
      previous = part;
      return still;
    },
    'a region to stop changing',
  );
}

export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * A copy of XDG_RUNTIME_DIR made of symlinks. Everything in it works, but sockets a shell
 * creates (notifications) stay separate from those of other shells on this machine.
 */
function privateRuntimeDir(from: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'rs-run-'));
  for (const name of readdirSync(from)) {
    if (name !== 'react-shell-notify.sock') symlinkSync(join(from, name), join(dir, name));
  }
  return dir;
}

export interface RunningShell {
  process: ShellProcess;
  /** The shell's environment, for talking to its sockets. */
  env: Env;
  hyprland: Hyprland;
  /** Surfaces this shell has mapped right now. */
  layers(): Promise<Layer[]>;
  waitForLayers(ready?: (own: Layer[]) => boolean, timeoutMs?: number): Promise<Layer[]>;
  /** Where a surface is now. Throws once it is gone. */
  locate(layer: Layer): Promise<Layer>;
  /** Waits for a surface to settle; fails if another client's surface covers it meanwhile. */
  captureLayer(layer: Layer, name?: string): Promise<{ output: Image; surface: Image }>;
}

/** Runs a shell on the headless compositor for the duration of `use`, then always kills it. */
export async function withShell<T>(entry: string, args: string[], use: (shell: RunningShell) => Promise<T>): Promise<T> {
  const base = headless();
  const runtimeDir = privateRuntimeDir(base.XDG_RUNTIME_DIR!);
  const shellEnv = { ...base, XDG_RUNTIME_DIR: runtimeDir };
  const hypr = hyprland();
  const shell = new ShellProcess(join(REPO_ROOT, entry), { env: shellEnv, args });

  const layers = async () => (await hypr.layers()).filter((layer) => shell.owns(layer.pid));
  const locate = async ({ address, namespace }: Layer): Promise<Layer> => {
    const now = (await layers()).find((layer) => layer.address === address);
    if (!now) throw new Error(`surface ${namespace} is gone`);
    return now;
  };
  try {
    return await use({
      process: shell,
      env: shellEnv,
      hyprland: hypr,
      layers,
      locate,
      waitForLayers: (ready, timeoutMs) => waitForLayers(hypr, shell, ready, timeoutMs),
      async captureLayer(layer, name) {
        await waitForUncovered(hypr, shell, layer);
        await waitForStill(() => locate(layer));
        const now = await locate(layer);
        const output = await screenshot(name);
        return { output, surface: crop(output, now) };
      },
    });
  } catch (error) {
    if (error instanceof Error && shell.output && !error.message.includes(shell.tail())) {
      error.message += `\n--- shell output ---\n${shell.tail()}`;
    }
    throw error;
  } finally {
    await shell.kill();
    rmSync(runtimeDir, { recursive: true, force: true });
  }
}

const RANK = { background: 0, bottom: 1, top: 2, overlay: 3 };

/** The compositor is shared: give other clients a while to get out of the way of `layer`. */
async function waitForUncovered(hypr: Hyprland, shell: ShellProcess, layer: Layer, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const all = await hypr.layers();
    const now = all.find(({ address }) => address === layer.address) ?? layer;
    const covering = all.find(
      (other) =>
        !shell.owns(other.pid) &&
        other.monitor === layer.monitor &&
        RANK[other.level] >= RANK[layer.level] &&
        overlaps(other, now),
    );
    if (!covering) return;
    if (Date.now() > deadline) throw new Error(`${layer.namespace} may be covered by ${covering.namespace} of another process (pid ${covering.pid})`);
    await sleep(250);
  }
}

/** Runs `use`, then returns to the workspace that was active before. */
export async function preservingWorkspace<T>(use: () => Promise<T>): Promise<T> {
  const hypr = hyprland();
  const original = await hypr.activeWorkspace();
  try {
    return await use();
  } finally {
    await hypr.switchWorkspace(original);
  }
}
