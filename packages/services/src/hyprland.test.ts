import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createHyprlandService,
  findHyprlandSocketDir,
  hyprlandRequest,
  normalizeWorkspaces,
  parseHyprlandEvent,
} from './hyprland.ts';
import type { HyprlandService } from './types.ts';

async function until(condition: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting until ${label}`);
    await Bun.sleep(5);
  }
}

/** A stand-in Hyprland serving both sockets from a temp directory. */
function createFakeHyprland(dir: string) {
  const requests: string[] = [];
  const subscribers = new Set<{ write(data: string | Uint8Array): number; end(): void }>();
  let activeId = 1;
  let title = 'vim, notes.md';
  let extraWindows = 0;

  const reply = (command: string): string => {
    switch (command) {
      case 'j/workspaces':
        return JSON.stringify([
          { id: 2, name: '2', monitor: 'DP-1', windows: 1 + extraWindows },
          { id: 1, name: '1', monitor: 'DP-1', windows: 2 },
          { id: -99, name: 'special:scratch', monitor: 'DP-1', windows: 1 },
        ]);
      case 'j/activeworkspace':
        return JSON.stringify({ id: activeId, name: String(activeId) });
      case 'j/activewindow':
        return JSON.stringify({ address: '0xabc', class: 'kitty', title });
      case 'j/monitors':
        return JSON.stringify([
          { id: 0, name: 'DP-1', x: 0, y: 0, width: 2560, height: 1440, scale: 1.25, refreshRate: 144, focused: true, activeWorkspace: { id: activeId, name: '' } },
        ]);
    }
    const match = /^dispatch workspace (\d+)$/.exec(command);
    if (!match) return command.startsWith('dispatch exec ') ? 'ok' : 'Invalid dispatcher';
    activeId = Number(match[1]);
    emit(`workspace>>${activeId}\nworkspacev2>>${activeId},${activeId}\n`);
    return 'ok';
  };

  const commandServer = Bun.listen({
    unix: join(dir, '.socket.sock'),
    socket: {
      data(socket, chunk) {
        const command = chunk.toString();
        requests.push(command);
        socket.end(reply(command));
      },
    },
  });
  const listenForEvents = () =>
    Bun.listen({
      unix: join(dir, '.socket2.sock'),
      socket: {
        open: (socket) => void subscribers.add(socket),
        close: (socket) => void subscribers.delete(socket),
        data() {},
      },
    });
  let eventServer = listenForEvents();
  function emit(data: string | Uint8Array): void {
    for (const socket of subscribers) socket.write(data);
  }

  return {
    requests,
    emit,
    subscribers,
    set: (next: { title?: string; extraWindows?: number }) => {
      title = next.title ?? title;
      extraWindows = next.extraWindows ?? extraWindows;
    },
    dropEvents() {
      eventServer.stop(true);
      rmSync(join(dir, '.socket2.sock'), { force: true });
    },
    restoreEvents() {
      eventServer = listenForEvents();
    },
    stop() {
      commandServer.stop(true);
      eventServer.stop(true);
    },
  };
}

describe('parseHyprlandEvent', () => {
  test.each([
    ['workspace>>3', { type: 'workspace', name: '3' }],
    ['workspacev2>>-1337,web, dev', { type: 'workspacev2', id: -1337, name: 'web, dev' }],
    ['createworkspace>>4', { type: 'createworkspace', name: '4' }],
    ['destroyworkspace>>4', { type: 'destroyworkspace', name: '4' }],
    ['activewindow>>firefox,a, b >> c', { type: 'activewindow', className: 'firefox', title: 'a, b >> c' }],
    ['activewindow>>,', { type: 'activewindow', className: '', title: '' }],
    ['activewindowv2>>55d0', { type: 'activewindowv2', address: '0x55d0' }],
    ['activewindowv2>>', { type: 'activewindowv2', address: '' }],
    ['focusedmon>>DP-1,2', { type: 'focusedmon', monitor: 'DP-1', workspace: '2' }],
    ['openwindow>>55d0,2,kitty,x, y', { type: 'openwindow', address: '0x55d0', workspace: '2', className: 'kitty', title: 'x, y' }],
    ['closewindow>>55d0', { type: 'closewindow', address: '0x55d0' }],
    ['submap>>resize', { type: 'other', name: 'submap', data: 'resize' }],
  ])('%s', (line, expected) => {
    expect(parseHyprlandEvent(line)).toEqual(expected as never);
  });

  test.each(['', 'garbage', '>>data', 'workspacev2>>x,y'])('rejects %p', (line) => {
    expect(parseHyprlandEvent(line)).toBeNull();
  });
});

describe('normalizeWorkspaces', () => {
  test('pads, sorts, drops special and keeps the active one', () => {
    const result = normalizeWorkspaces(
      [
        { id: 9, name: '9', windows: 1 },
        { id: -1337, name: 'web', windows: 1 },
        { id: -99, name: 'special:magic', windows: 2 },
        { id: 2, name: '2', windows: 3, monitor: 'DP-1' },
      ],
      7,
    );
    expect(result.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 7, 9, -1337]);
    expect(result.filter(({ isActive }) => isActive).map(({ id }) => id)).toEqual([7]);
    expect(result[1]).toEqual({ id: 2, name: '2', monitor: 'DP-1', windows: 3, isActive: false, isOccupied: true });
    expect(result.at(-1)!.name).toBe('web');
  });

  test('can skip padding', () => {
    expect(normalizeWorkspaces([{ id: 3 }], 3, 0).map(({ id }) => id)).toEqual([3]);
  });
});

describe('findHyprlandSocketDir', () => {
  test('needs an instance signature', () => {
    expect(findHyprlandSocketDir(() => undefined)).toBeNull();
    const env: Record<string, string> = { HYPRLAND_INSTANCE_SIGNATURE: 'sig', XDG_RUNTIME_DIR: '/run/user/7' };
    expect(findHyprlandSocketDir((name) => env[name])).toBe('/run/user/7/hypr/sig');
  });
});

describe('mock Hyprland', () => {
  test.each([{ mode: 'mock' as const }, { mode: 'native' as const, socketDir: null }])('%p is interactive', async (options) => {
    const service = createHyprlandService(options);
    expect(service.store.get()).toMatchObject({ activeId: 1, isMock: true });
    expect(service.store.get().workspaces.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5]);
    await service.switchWorkspace(3);
    expect(service.store.get().activeId).toBe(3);
    expect(service.store.get().workspaces.find(({ isActive }) => isActive)!.id).toBe(3);
    expect(service.store.get().activeWindow.className).toBe('code');
    await service.switchWorkspace('+1');
    expect(service.store.get().activeWindow.title).toBe('');
    await service.dispatch('workspace 2');
    await service.switchWorkspace(-5);
    expect(service.store.get().activeId).toBe(2);
  });
});

describe('Hyprland IPC over Unix sockets', () => {
  let dir: string;
  let fake: ReturnType<typeof createFakeHyprland>;
  let service: HyprlandService;
  let unsubscribe: () => void;
  const state = () => service.store.get();

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hypr-'));
    fake = createFakeHyprland(dir);
    service = createHyprlandService({ mode: 'native', socketDir: dir, backoff: { minMs: 10, maxMs: 40 } });
    unsubscribe = service.store.subscribe(() => {});
    await until(() => state().isConnected && state().monitors.length > 0, 'first snapshot');
  });

  afterEach(() => {
    unsubscribe();
    service.dispose();
    fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  test('loads the initial snapshot', () => {
    expect(state()).toMatchObject({
      activeId: 1,
      isMock: false,
      activeWindow: { title: 'vim, notes.md', className: 'kitty', address: '0xabc' },
    });
    expect(state().workspaces.map(({ id, windows }) => [id, windows])).toEqual([[1, 2], [2, 1], [3, 0], [4, 0], [5, 0]]);
    expect(state().monitors[0]).toMatchObject({ name: 'DP-1', width: 2560, scale: 1.25, activeWorkspaceId: 1 });
  });

  test('switchWorkspace updates at once and sends the dispatch', async () => {
    const done = service.switchWorkspace(4);
    expect(state().activeId).toBe(4);
    await done;
    expect(fake.requests).toContain('dispatch workspace 4');
    await Bun.sleep(80);
    expect(state().activeId).toBe(4);
  });

  test('a refused switch falls back to the real workspace', async () => {
    const original = console.error;
    console.error = () => {};
    await service.switchWorkspace(-42);
    await until(() => state().activeId === 1, 'rollback');
    console.error = original;
  });

  test('live events update state, even split inside a UTF-8 character', async () => {
    fake.set({ title: 'café' });
    const bytes = new TextEncoder().encode('activewindowv2>>abc\nactivewindow>>kitty,café\n');
    const split = bytes.length - 2; // between the two bytes of é
    fake.emit(bytes.slice(0, split));
    await Bun.sleep(15);
    fake.emit(bytes.slice(split));
    await until(() => state().activeWindow.title === 'café', 'title event');
  });

  test('window events refresh workspace occupancy', async () => {
    fake.set({ extraWindows: 4 });
    fake.emit('openwindow>>def,2,kitty,new\n');
    await until(() => state().workspaces[1]!.windows === 5, 'refresh');
  });

  test('reconnects with backoff after socket2 drops', async () => {
    fake.dropEvents();
    await until(() => !state().isConnected, 'disconnect');
    await Bun.sleep(60);
    expect(state().workspaces).toHaveLength(5); // last known state survives
    fake.restoreEvents();
    await until(() => state().isConnected, 'reconnect');
    fake.emit('workspacev2>>2,2\n');
    await until(() => fake.subscribers.size === 1, 'single connection');
  });

  test('exec and dispatch report success and refusal', async () => {
    await service.exec('kitty');
    expect(fake.requests).toContain('dispatch exec kitty');
    expect(service.dispatch('nonsense')).rejects.toThrow('Invalid dispatcher');
  });

  test('closes the event socket after the last subscriber leaves', async () => {
    unsubscribe();
    await until(() => fake.subscribers.size === 0, 'socket closed');
    expect(state().isConnected).toBe(false);
  });

  test('requests fail cleanly when no Hyprland is listening', () => {
    expect(hyprlandRequest(join(dir, 'nowhere'), 'j/monitors')).rejects.toThrow();
  });
});
