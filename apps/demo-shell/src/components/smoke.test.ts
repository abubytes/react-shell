import { beforeAll, describe, expect, test } from 'bun:test';

// Aliasing `@react-shell/core` to the web primitives is process-wide, so the components render
// in a child process: doing it here would leak into other packages' tests.
let html: Record<string, string> = {};

beforeAll(async () => {
  const child = Bun.spawn(
    [process.execPath, '--preload', './smoke.preload.ts', './smoke.fixture.tsx'],
    { cwd: import.meta.dir, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, REACT_SHELL_MODE: 'mock' } },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`smoke.fixture.tsx failed:\n${stderr}`);
  html = JSON.parse(stdout);
});

const count = (name: string, needle: string) => html[name]!.split(needle).length - 1;

describe('components render through the web primitives', () => {
  test('bar, backdrop, notifications and OSD', () => {
    expect(html.bar).toContain('id="top-bar"');
    expect(html.barEmpty).toContain('Nothing playing');
    expect(html.backdrop!.length).toBeGreaterThan(0);
    expect(html.notifications).toContain('id="notifications"');
    expect(html.osd).toContain('Volume');
  });

  test('launcher: an overlay with exclusive keyboard focus', () => {
    expect(html.launcher).toContain('data-layer="overlay"');
    expect(html.launcher).toContain('data-keyboard-interactivity="exclusive"');
    expect(html.launcher).toContain('data-shell-input');
    expect(html.launcher).toContain('Terminal');
  });

  test('launcher: closed, it is hidden, keyless and empty', () => {
    expect(html.launcherClosed).toContain('display:none');
    expect(html.launcherClosed).toContain('data-keyboard-interactivity="none"');
    expect(html.launcherClosed).not.toContain('data-shell-input');
  });

  test('launcher: filters, and highlights the match', () => {
    expect(count('launcherQuery', 'data-shell-pressable')).toBe(1);
    expect(html.launcherQuery).toContain('Sys');
    expect(html.launcherQuery).toContain('1 of 1');
  });

  test('launcher: empty states', () => {
    expect(html.launcherNoMatch).toContain('No matching apps');
    expect(html.launcherNoApps).toContain('No apps installed');
  });

  test('launcher: long lists render one window of rows', () => {
    expect(count('launcherManyApps', 'data-shell-pressable')).toBe(7);
    expect(html.launcherManyApps).toContain('of 40');
  });

  test('control center', () => {
    expect(html.controlCenter).toContain('Control Center');
    expect(html.controlCenterClosed).toContain('display:none');
    expect(html.controlCenterEmpty).toContain('On AC power');
    expect(html.controlCenterEmpty).toContain('Disconnected');
  });

  test('power menu', () => {
    for (const label of ['Lock', 'Suspend', 'Logout', 'Reboot', 'Shutdown']) expect(html.powerMenu).toContain(label);
    expect(html.powerMenuClosed).not.toContain('Shutdown');
  });
});
