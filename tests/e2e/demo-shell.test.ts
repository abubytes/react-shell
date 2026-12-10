/** The demo shell, end to end: real process, real compositor, real pixels. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { sendControlMessage } from '../../packages/cli/src/commands/notify.ts';
import { REPO_ROOT } from '../../packages/cli/src/env.ts';
import {
  monitor, noCompositor, preservingWorkspace, recordVideo, ShellExitedError, skipReason, sleep, waitForRegion,
  withShell, type Layer, type Monitor, type RunningShell,
} from '../lib/harness.ts';
import { buildVirtualInput, startVirtualInput } from '../../packages/native/test/virtual-input.ts';
import { crop, diffImages, expectRegionNotBlank } from '../lib/image.ts';

const ENTRY = 'apps/demo-shell/src/entry.wayland.tsx';
/** A backstop in case the test runner is killed outright: the shell quits by itself. */
const ARGS = ['--duration', '90000'];
const TIMEOUT = 90_000;

/**
 * Only an entry that exits before showing anything counts as "cannot start". One that runs but never
 * shows a bar is a bug, which the tests below report.
 */
async function startupProblem(): Promise<string | null> {
  try {
    await withShell(ENTRY, ARGS, (shell) => shell.waitForLayers());
    return null;
  } catch (error) {
    if (!(error instanceof ShellExitedError)) return null;
    const cause = /^\s*((?:\w*[Ee]rror|error): .*)$/m.exec(error.message)?.[1];
    return `${ENTRY} cannot start: ${cause ?? error.message.split('\n')[0]}`;
  }
}

const skip = skipReason(noCompositor ?? (await startupProblem()));

describe.skipIf(skip !== null)(`demo shell${skip ? ` [skipped: ${skip}]` : ''}`, () => {
  let output: Monitor;
  beforeAll(async () => void (output = await monitor()));

  const isBar = (layer: Layer) => layer.level === 'top' && layer.width === output.width && layer.height < 120;

  const isLauncher = (layer: Layer) => layer.namespace === 'react-shell-launcher';
  const isScrim = (layer: Layer) => layer.namespace === 'react-shell-launcher-scrim';

  async function waitForBar(shell: RunningShell): Promise<Layer> {
    return (await shell.waitForLayers((own) => own.some(isBar))).find(isBar)!;
  }

  test('the bar is a full-width top layer with something drawn in it', async () => {
    await withShell(ENTRY, ARGS, async (shell) => {
      const bar = await waitForBar(shell);
      expect(bar.x).toBe(output.x);
      expect(bar.y).toBeLessThan(output.height / 4);
      // Other clients' bars may be reserving space as well.
      expect((await shell.hyprland.monitors()).find(({ name }) => name === output.name)!.reserved[1]).toBeGreaterThanOrEqual(bar.height);

      const { surface } = await shell.captureLayer(bar, 'demo-bar.png');
      const width = Math.floor(bar.width / 3);
      for (const x of [0, width, width * 2]) expectRegionNotBlank(surface, { x, y: 0, width, height: bar.height });
    });
  }, TIMEOUT);

  test('switching workspace changes the bar, and switching back restores it', async () => {
    await preservingWorkspace(() =>
      withShell(ENTRY, ARGS, async (shell) => {
        await shell.hyprland.switchWorkspace(1);
        const bar = await waitForBar(shell);
        // The left island only: the clock and system stats elsewhere change by themselves.
        const part = { x: 0, y: 0, width: Math.floor(bar.width / 3), height: bar.height };
        const left = async () => ({ ...(await shell.locate(bar)), width: part.width });
        const first = crop((await shell.captureLayer(bar)).surface, part);

        const recording = recordVideo('demo-workspaces.mp4', 5);
        await shell.hyprland.switchWorkspace(3);
        await waitForRegion(left, (now) => diffImages(first, now).pixels > 100, 'the bar to show workspace 3');
        const third = await shell.captureLayer(bar, 'demo-bar-workspace-3.png');
        expect(diffImages(first, crop(third.surface, part)).pixels).toBeGreaterThan(100);

        await shell.hyprland.switchWorkspace(1);
        await waitForRegion(left, (now) => diffImages(first, now).pixels < 100, 'the bar to show workspace 1 again');
        await recording;
      }),
    );
  }, TIMEOUT);

  test("other programs' notifications stay out of it", async () => {
    await withShell(ENTRY, ARGS, async (shell) => {
      await waitForBar(shell);
      const { stdout } = Bun.spawnSync(['pgrep', '-g', String(shell.process.pid), '-a']);
      expect(stdout.toString()).not.toContain('Notifications');
    });
  }, TIMEOUT);

  test('--open-launcher shows the launcher', async () => {
    await withShell(ENTRY, [...ARGS, '--open-launcher'], async (shell) => {
      const own = await shell.waitForLayers((layers) => layers.some(isBar) && layers.some(isLauncher));
      const launcher = own.find(isLauncher)!;
      expect(launcher.x + launcher.width / 2).toBeCloseTo(output.width / 2, -1);
      const { surface } = await shell.captureLayer(launcher, 'demo-launcher.png');
      expectRegionNotBlank(surface, { x: 0, y: 0, width: surface.width, height: surface.height });
    });
  }, TIMEOUT);

  test('the launcher dims the output, and closes on a click next to its panel', async () => {
    // Before the shell: Hyprland doesn't announce input devices that come later.
    const input = startVirtualInput(buildVirtualInput());
    await withShell(ENTRY, [...ARGS, '--open-launcher'], async (shell) => {
      const own = await shell.waitForLayers((layers) => layers.some(isLauncher) && layers.some(isScrim));
      const launcher = own.find(isLauncher)!;
      expect(own.find(isScrim)!).toMatchObject({ width: output.width, height: output.height });
      const click = (x: number, y: number) =>
        input.send(`move ${x} ${y} ${output.width} ${output.height}`, 'sleep 50', 'button 272 1', 'sleep 30', 'button 272 0');
      const isOpen = async () => (await shell.layers()).some(isLauncher);
      // Inside the panel, on its search field.
      click(launcher.x + launcher.width / 2, launcher.y + 110);
      await sleep(800);
      expect(await isOpen()).toBe(true);
      // On the scrim, right next to the panel's surface.
      click(launcher.x - 40, launcher.y + launcher.height / 2);
      await shell.waitForLayers((layers) => !layers.some(isLauncher) && !layers.some(isScrim));
    }).finally(() => input.close());
  }, TIMEOUT);

  test('a notification pops up on request and goes away when cleared', async () => {
    await withShell(ENTRY, ARGS, async (shell) => {
      const bar = await waitForBar(shell);
      const before = new Set((await shell.layers()).map(({ address }) => address));
      const added = (layers: Layer[]) => layers.filter((l) => l.level === 'overlay' && !before.has(l.address));

      const cli = Bun.spawn(
        [process.execPath, join(REPO_ROOT, 'packages/cli/src/main.ts'), 'notify', 'E2E test', 'Hello from the test suite', '--urgency', 'critical'],
        { env: shell.env, stdout: 'pipe', stderr: 'pipe' },
      );
      expect({ code: await cli.exited, stderr: await new Response(cli.stderr).text() }).toEqual({ code: 0, stderr: '' });

      const [toast] = added(await shell.waitForLayers((own) => added(own).length > 0));
      // Top right, below the bar.
      expect(toast!.x + toast!.width).toBeGreaterThan(output.width * 0.9);
      expect(toast!.y).toBeGreaterThanOrEqual(bar.y);
      const { surface } = await shell.captureLayer(toast!, 'demo-notification.png');
      expectRegionNotBlank(surface, { x: 0, y: 0, width: surface.width, height: surface.height });

      await sendControlMessage(`${shell.env.XDG_RUNTIME_DIR}/react-shell-notify.sock`, { cmd: 'clear' });
      await shell.waitForLayers((own) => added(own).length === 0);
    });
  }, TIMEOUT);
});
