import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNotificationService } from '../../services/src/notifications.ts';
import { UsageError } from './args.ts';
import { buildNotifyMessage, findNotifySocket, sendControlMessage } from './commands/notify.ts';
import { bundle, webEntryFor } from './commands/web.ts';
import { parseExports, REPO_ROOT } from './env.ts';
import { parseLayers } from './hyprland.ts';
import { isWatchedSource } from './watch.ts';

const MAIN = join(import.meta.dir, 'main.ts');
let dir: string;
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'rs-cli-'))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function cli(...args: string[]) {
  const proc = Bun.spawn([process.execPath, MAIN, ...args], { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

describe('notify', () => {
  test('builds the control message', () => {
    expect(buildNotifyMessage(['Hi'], { app: 'me', urgency: 'low', timeout: '0', progress: '50', action: ['ok=O=K'] })).toEqual({
      cmd: 'notify', appName: 'me', summary: 'Hi', urgency: 'low', timeoutMs: 0, progress: 50, actions: [{ key: 'ok', label: 'O=K' }],
    });
    expect(() => buildNotifyMessage(['Hi'], { urgency: 'loud' })).toThrow(UsageError);
    expect(() => buildNotifyMessage(['Hi'], { urgency: 'low', action: ['=x'] })).toThrow(UsageError);
  });

  test('the command reaches a real NotificationService', async () => {
    const service = createNotificationService();
    const socket = await service.startControlSocket(join(dir, 'react-shell-notify.sock'));
    try {
      expect(findNotifySocket({ XDG_RUNTIME_DIR: dir })).toBe(socket);
      const result = await cli('notify', 'Hello', 'wörld "quoted"', '--urgency', 'critical', '--socket', socket);
      expect(result).toMatchObject({ code: 0, stderr: '' });
      expect(service.getSnapshot()).toMatchObject([{ summary: 'Hello', body: 'wörld "quoted"', urgency: 'critical', appName: 'react-shell' }]);
      expect(await sendControlMessage(socket, { cmd: 'nope' })).toEqual({ ok: false, error: 'unknown_cmd' });
    } finally {
      service.stop();
    }
  });

  test('fails clearly when nothing listens', async () => {
    const { code, stderr } = await cli('notify', 'Hi', '--socket', join(dir, 'absent.sock'));
    expect(code).toBe(1);
    expect(stderr).toContain('cannot reach');
  });
});

test('usage errors exit 2', async () => {
  expect((await cli('frobnicate')).code).toBe(2);
  expect((await cli('dev')).code).toBe(2);
  expect((await cli('dev', join(dir, 'absent.tsx'))).code).toBe(2);
});

describe('web bundle', () => {
  test('stubs native-only modules', async () => {
    const entry = join(dir, 'page.ts');
    writeFileSync(entry, `import { dlopen } from 'bun:ffi';\nimport { anything } from '@react-shell/native';\ndocument.title = String(dlopen) + String(anything);`);
    expect(await bundle(entry)).toMatchObject({ ok: true, errors: [] });
  });

  test('core bundles for the browser', async () => {
    const entry = join(dir, 'core.ts');
    writeFileSync(entry, `import { View } from ${JSON.stringify(join(REPO_ROOT, 'packages/core/src/index.ts'))};\nconsole.log(View);`);
    expect((await bundle(entry)).errors).toEqual([]);
  });

  test('a syntax error becomes a page, not a crash', async () => {
    const entry = join(dir, 'broken.ts');
    writeFileSync(entry, 'const = ;');
    const result = await bundle(entry);
    expect(result.ok).toBe(false);
    expect(result.js).toContain('replaceChildren');
  });

  test('prefers an app’s own server, then the .web sibling of a .wayland entry', () => {
    writeFileSync(join(dir, 'entry.web.tsx'), '');
    expect(webEntryFor(join(dir, 'entry.wayland.tsx'))).toBe(join(dir, 'entry.web.tsx'));
    expect(webEntryFor(join(dir, 'other.wayland.tsx'))).toBe(join(dir, 'other.wayland.tsx'));
    writeFileSync(join(dir, 'server.web.ts'), '');
    expect(webEntryFor(join(dir, 'entry.wayland.tsx'))).toBe(join(dir, 'server.web.ts'));
    expect(webEntryFor(join(dir, 'page.tsx'))).toBe(join(dir, 'page.tsx'));
  });
});

test('parseExports undoes bash quoting', () => {
  expect(parseExports('export A=wayland-1\nnoise\nexport B=a\\ b\n')).toEqual({ A: 'wayland-1', B: 'a b' });
});

test('parseLayers flattens monitors and levels', () => {
  const raw = { 'DP-1': { levels: { '0': [], '2': [{ address: '0x1', x: 1, y: 2, w: 3, h: 4, namespace: 'bar', pid: 9 }] } } };
  expect(parseLayers(raw)).toEqual([{ monitor: 'DP-1', level: 'top', address: '0x1', x: 1, y: 2, width: 3, height: 4, namespace: 'bar', pid: 9 }]);
});

test('watcher ignores tests and generated files', () => {
  expect(isWatchedSource('src/Bar.tsx')).toBe(true);
  for (const path of ['src/Bar.test.tsx', 'node_modules/x/index.js', 'build/a.ts', 'notes.md']) expect(isWatchedSource(path)).toBe(false);
});
