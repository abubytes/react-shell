import { describe, expect, test } from 'bun:test';
import { formatReport, runChecks, type CheckStatus, type DoctorSystem } from './commands/doctor.ts';

const LAYER_SHELL = "interface: 'zwlr_layer_shell_v1',   version:  5, name: 35";

/** A healthy machine; `commands` overrides replies by program name, null meaning "not installed". */
function system(
  overrides: Partial<DoctorSystem> = {},
  commands: Record<string, { code: number; stdout: string } | null> = {},
): DoctorSystem {
  const replies: typeof commands = {
    'wayland-info': { code: 0, stdout: LAYER_SHELL },
    hyprctl: { code: 0, stdout: '{"version": "0.56.0"}' },
    'fc-list': { code: 0, stdout: 'Noto Sans,Noto Sans Light\nDejaVu Sans Mono\n' },
    ...commands,
  };
  return {
    bunVersion: '1.4.4',
    compositor: { kind: 'headless', env: { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/run/x', HYPRLAND_INSTANCE_SIGNATURE: 'sig' } },
    exec: ([program]) => (program! in replies ? replies[program!]! : { code: 0, stdout: '1.2.3\n' }),
    exists: () => true,
    loadLibrary: () => {},
    ...overrides,
  };
}

function status(name: string, sys: DoctorSystem): CheckStatus | undefined {
  return runChecks(sys).find((result) => result.name === name)?.status;
}

describe('doctor', () => {
  test('a healthy machine passes everything', () => {
    expect(runChecks(system()).filter((result) => result.status !== 'pass')).toEqual([]);
  });

  test('bun version', () => {
    expect(status('bun', system({ bunVersion: '1.3.9' }))).toBe('fail');
    expect(status('bun', system({ bunVersion: '1.10.0' }))).toBe('pass');
  });

  test('missing libraries', () => {
    expect(status('cairo', system({}, { 'pkg-config': null }))).toBe('fail');
    const noXkb = system({ exec: (cmd) => (cmd[2] === 'xkbcommon' ? { code: 1, stdout: '' } : { code: 0, stdout: '1' }) });
    expect(status('xkbcommon', noXkb)).toBe('fail');
    expect(status('cairo', noXkb)).toBe('pass');
  });

  test('native library missing or broken', () => {
    expect(status('native library', system({ exists: () => false }))).toBe('fail');
    const broken = system({ loadLibrary: () => { throw new Error('bad ELF'); } });
    expect(status('native library', broken)).toBe('fail');
  });

  test('compositor missing, refusing, or without layer-shell', () => {
    expect(status('compositor', system({ compositor: null }))).toBe('fail');
    const refused = system({}, { 'wayland-info': { code: 1, stdout: '' } });
    expect(status('compositor', refused)).toBe('fail');
    expect(status('layer-shell protocol', refused)).toBe('fail');
    const gnome = system({}, { 'wayland-info': { code: 0, stdout: "interface: 'wl_compositor', version: 6" } });
    expect(status('compositor', gnome)).toBe('pass');
    expect(status('layer-shell protocol', gnome)).toBe('fail');
  });

  test('without wayland-info the socket decides', () => {
    expect(status('compositor', system({}, { 'wayland-info': null }))).toBe('warn');
    expect(status('compositor', system({ exists: () => false }, { 'wayland-info': null }))).toBe('fail');
  });

  test('optional things only warn', () => {
    expect(status('hyprland ipc', system({}, { hyprctl: null }))).toBe('warn');
    expect(status('capture tools', system({}, { grim: null }))).toBe('warn');
    expect(status('font (sans)', system({}, { 'fc-list': { code: 0, stdout: 'Comic Neue\n' } }))).toBe('warn');
    expect(status('fonts', system({}, { 'fc-list': { code: 0, stdout: '' } }))).toBe('fail');
  });

  test('report counts each status', () => {
    const report = formatReport(runChecks(system({ bunVersion: '1.0.0' }, { grim: null })));
    expect(report).toMatch(/FAIL {2}bun/);
    expect(report).toMatch(/\d+ passed, 1 warnings, 1 failed$/);
  });
});
