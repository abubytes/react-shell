/** `react-shell dev`: edits show up in the running shell. */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../packages/cli/src/env.ts';
import { hyprland, noCompositor, ShellExitedError, skipReason, sleep, waitForRegion, withShell, type Layer } from '../lib/harness.ts';
import { colorDistance, dominantColor, parseHex } from '../lib/image.ts';

// Inside the repo, so that @react-shell/* resolves through the root tsconfig.
mkdirSync(join(REPO_ROOT, 'artifacts/tmp'), { recursive: true });
const dir = mkdtempSync(join(REPO_ROOT, 'artifacts/tmp/dev-'));
const entry = join(dir, 'shell.tsx');
const namespace = `react-shell-dev-${process.pid}`;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const source = (color: string) => `
import { renderShell, Shell, Surface, View } from '@react-shell/core';
renderShell(
  <Shell>
    <Surface namespace="${namespace}" layer="overlay" anchor={['bottom', 'left']} width={200} height={100} keyboardInteractivity="none">
      <View className="w-full h-full" style={{ backgroundColor: '${color}' }} />
    </Surface>
  </Shell>,
);
`;

const RED = '#e11d48';
const BLUE = '#2563eb';
const GREEN = '#16a34a';

async function startupProblem(): Promise<string | null> {
  writeFileSync(entry, source(RED));
  try {
    await withShell(entry.slice(REPO_ROOT.length + 1), [], (shell) => shell.waitForLayers());
    return null;
  } catch (error) {
    return error instanceof ShellExitedError ? `a minimal shell cannot start: ${error.message.split('\n')[1] ?? error.message}` : null;
  }
}
const skip = skipReason(noCompositor ?? (await startupProblem()));

const ours = async () => (await hyprland().layers()).filter((layer) => layer.namespace === namespace);

async function waitForSurface(timeoutMs = 15_000): Promise<Layer> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(100)) {
    const [layer] = await ours();
    if (layer) return layer;
  }
  throw new Error('the surface never appeared');
}

const shows = (color: string) => waitForRegion(waitForSurface, (part) => colorDistance(dominantColor(part).color, parseHex(color)) <= 6, `the surface to be ${color}`, 10_000);

describe.skipIf(skip !== null)(`react-shell dev${skip ? ` [skipped: ${skip}]` : ''}`, () => {
  for (const mode of ['hot', 'restart']) {
    test(`--reload ${mode}: applies edits, survives syntax errors, cleans up on SIGTERM`, async () => {
      writeFileSync(entry, source(RED));
      const cli = Bun.spawn([process.execPath, join(REPO_ROOT, 'packages/cli/src/main.ts'), 'dev', entry, '--headless', '--reload', mode], {
        stdout: 'pipe', stderr: 'pipe',
      });
      let log = '';
      for (const stream of [cli.stdout, cli.stderr]) {
        void (async () => { for await (const chunk of stream) log += new TextDecoder().decode(chunk); })();
      }
      try {
        const before = await waitForSurface();
        await shows(RED);

        writeFileSync(entry, source(BLUE));
        await shows(BLUE);
        const after = await waitForSurface();
        expect(await ours()).toHaveLength(1);
        // Hot reloading keeps the process and the surface itself.
        if (mode === 'hot') expect([after.pid, after.address]).toEqual([before.pid, before.address]);
        else expect(after.pid).not.toBe(before.pid);

        writeFileSync(entry, source(GREEN).replace('renderShell(', 'renderShell(('));
        await sleep(1500);
        await shows(BLUE);
        writeFileSync(entry, source(GREEN));
        await shows(GREEN);
      } catch (error) {
        (error as Error).message += `\n--- dev output ---\n${log}`;
        throw error;
      } finally {
        cli.kill('SIGTERM');
        await cli.exited;
      }
      for (let i = 0; i < 30 && (await ours()).length; i++) await sleep(100);
      expect(await ours()).toEqual([]);
      expect(cli.exitCode).toBe(143);
    }, 90_000);
  }
});
