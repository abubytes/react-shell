/** Proves the harness against a surface whose pixels are known, without packages/core. */
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NATIVE_LIB } from '../../packages/cli/src/commands/doctor.ts';
import { REPO_ROOT } from '../../packages/cli/src/env.ts';
import { BAR_HEIGHT, BLOCKS, NAMESPACE, WORKSPACE_COLORS } from '../fixtures/known-surface-colors.ts';
import {
  artifact, hyprland, monitor, noCompositor, preservingWorkspace, recordVideo, ShellExitedError, skipReason, sleep,
  videoColors, waitForRegion, withShell, type Layer, type Monitor,
} from '../lib/harness.ts';
import { colorDistance, dominantColor, expectDominantColor, expectMatchesGolden, parseHex } from '../lib/image.ts';

const FIXTURE = 'tests/fixtures/known-surface.ts';
const skip = skipReason(
  noCompositor ?? (existsSync(NATIVE_LIB) ? null : 'packages/native is not built (bun run build:native)'),
);

function middle({ x, y, width, height }: Layer) {
  const third = Math.floor(width / 3);
  return { x: x + third + 2, y, width: third - 4, height };
}

const shows = (hex: string) => (part: Parameters<typeof dominantColor>[0]) =>
  colorDistance(dominantColor(part).color, parseHex(hex)) <= 6;

describe.skipIf(skip !== null)(`harness self-test${skip ? ` [skipped: ${skip}]` : ''}`, () => {
  test('a known surface: geometry, colours, golden image', async () => {
    const output: Monitor = await monitor();
    await preservingWorkspace(() =>
      withShell(FIXTURE, [], async (shell) => {
        await shell.hyprland.switchWorkspace(1);
        const [bar] = await shell.waitForLayers();
        expect(bar).toMatchObject({ namespace: NAMESPACE, level: 'overlay', x: output.x, y: output.y, width: output.width, height: BAR_HEIGHT });
        await waitForRegion(middle(bar!), shows(WORKSPACE_COLORS[0]!), 'the fixture to paint');

        const { output: image, surface } = await shell.captureLayer(bar!, 'harness-known-surface.png');
        const third = output.width / 3;
        expectDominantColor(image, { x: 0, y: 0, width: third, height: BAR_HEIGHT }, BLOCKS.left, { minFraction: 0.99 });
        expectDominantColor(image, middle(bar!), WORKSPACE_COLORS[0]!, { minFraction: 0.99 });
        expectDominantColor(image, { x: third * 2, y: 0, width: third, height: BAR_HEIGHT }, BLOCKS.right, { minFraction: 0.99 });
        expectMatchesGolden(surface, 'known-surface');
      }),
    );
  }, 60_000);

  test('a surface reacting to workspace switches, on video', async () => {
    await preservingWorkspace(() =>
      withShell(FIXTURE, [], async (shell) => {
        await shell.hyprland.switchWorkspace(1);
        const [bar] = await shell.waitForLayers();
        await waitForRegion(middle(bar!), shows(WORKSPACE_COLORS[0]!), 'workspace 1');

        // Keep switching until the recording is done, however long that takes to get going.
        let done = false;
        const recording = recordVideo('harness-workspaces.mp4', 6).finally(() => (done = true));
        for (let i = 0; !done; i++) {
          const id = [2, 3, 1][i % 3]!;
          await shell.hyprland.switchWorkspace(id);
          await waitForRegion(middle(bar!), shows(WORKSPACE_COLORS[id - 1]!), `workspace ${id}`);
          await sleep(300);
        }
        const { path } = await recording;
        const frames = videoColors(path, middle(bar!));
        // Video compression and colour conversion shift colours a little.
        const seen = WORKSPACE_COLORS.slice(0, 3).filter((hex) => frames.some((rgb) => colorDistance(rgb, parseHex(hex)) < 24));
        expect(seen.length).toBeGreaterThanOrEqual(2);
      }),
    );
  }, 60_000);

  test('the surface and process are gone afterwards, even when the test fails', async () => {
    let pid = 0;
    const failing = withShell(FIXTURE, [], async (shell) => {
      pid = shell.process.pid;
      await shell.waitForLayers();
      throw new Error('deliberate');
    });
    await expect(failing).rejects.toThrow('deliberate');
    expect(existsSync(`/proc/${pid}`) && !readFileSync(`/proc/${pid}/stat`, 'utf8').includes(') Z')).toBe(false);
    for (let i = 0; i < 20 && (await hyprland().layers()).some((l) => l.pid === pid); i++) await sleep(100);
    expect((await hyprland().layers()).filter((l) => l.pid === pid)).toEqual([]);
  }, 30_000);

  test('a shell that dies early is reported at once, with its output', async () => {
    const started = Date.now();
    const failing = withShell(FIXTURE, ['--crash'], (shell) => shell.waitForLayers());
    await expect(failing).rejects.toThrow(ShellExitedError);
    await expect(withShell(FIXTURE, ['--crash'], (shell) => shell.waitForLayers())).rejects.toThrow(/code 3[^]*crashing on request/);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 30_000);

  test('react-shell screenshot', async () => {
    const out = artifact('cli-screenshot.png');
    const proc = Bun.spawn([process.execPath, join(REPO_ROOT, 'packages/cli/src/main.ts'), 'screenshot', join(REPO_ROOT, FIXTURE), out], {
      stdout: 'pipe', stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    expect(stdout).toContain(`${NAMESPACE}  overlay`);
    expect(existsSync(out)).toBe(true);
  }, 60_000);
});
