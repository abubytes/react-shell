import { useMemo } from 'react';
import { bun, coalesce, createBackoff, createLineSplitter, delay, nativeIO, type BackoffOptions } from './runtime.ts';
import { createStore, useService, useStore } from './store.ts';
import type {
  HyprlandMonitor,
  HyprlandService,
  HyprlandState,
  HyprlandWindow,
  HyprlandWorkspace,
  ServiceMode,
} from './types.ts';

// ── Pure parsing ────────────────────────────────────────────────────────────

export type HyprlandEvent =
  | { type: 'workspace'; name: string }
  | { type: 'workspacev2'; id: number; name: string }
  | { type: 'createworkspace'; name: string }
  | { type: 'destroyworkspace'; name: string }
  | { type: 'activewindow'; className: string; title: string }
  | { type: 'activewindowv2'; address: string }
  | { type: 'windowtitlev2'; address: string; title: string }
  | { type: 'focusedmon'; monitor: string; workspace: string }
  | { type: 'openwindow'; address: string; workspace: string; className: string; title: string }
  | { type: 'closewindow'; address: string }
  | { type: 'other'; name: string; data: string };

/** Event payloads omit the `0x` that JSON replies carry. */
function normalizeAddress(address: string): string {
  return !address || address.startsWith('0x') ? address : `0x${address}`;
}

/** Split on the first `limit - 1` commas; the rest (often a title) stays whole. */
function splitFields(data: string, limit: number): string[] {
  const fields: string[] = [];
  let rest = data;
  while (fields.length < limit - 1) {
    const comma = rest.indexOf(',');
    if (comma < 0) break;
    fields.push(rest.slice(0, comma));
    rest = rest.slice(comma + 1);
  }
  fields.push(rest);
  while (fields.length < limit) fields.push('');
  return fields;
}

/** Parse one `EVENT>>DATA` line from socket2. Returns null for malformed lines. */
export function parseHyprlandEvent(line: string): HyprlandEvent | null {
  const separator = line.indexOf('>>');
  if (separator <= 0) return null;
  const name = line.slice(0, separator);
  const data = line.slice(separator + 2).replace(/\r?\n$/, '');
  const field = (limit: number) => splitFields(data, limit) as [string, string, string, string];

  switch (name) {
    case 'workspace':
    case 'createworkspace':
    case 'destroyworkspace':
      return { type: name, name: data };
    case 'workspacev2': {
      const [id, workspace] = field(2);
      return /^-?\d+$/.test(id) ? { type: name, id: Number(id), name: workspace } : null;
    }
    case 'activewindow': {
      const [className, title] = field(2);
      return { type: name, className, title };
    }
    case 'activewindowv2':
    case 'closewindow':
      return { type: name, address: normalizeAddress(data) };
    case 'windowtitlev2': {
      const [address, title] = field(2);
      return { type: name, address: normalizeAddress(address), title };
    }
    case 'focusedmon': {
      const [monitor, workspace] = field(2);
      return { type: name, monitor, workspace };
    }
    case 'openwindow': {
      const [address, workspace, className, title] = field(4);
      return { type: name, address: normalizeAddress(address), workspace, className, title };
    }
    default:
      return { type: 'other', name, data };
  }
}

/** Shape of an entry in the `j/workspaces` reply (the parts we use). */
export interface RawHyprlandWorkspace {
  id: number;
  name?: string;
  monitor?: string;
  windows?: number;
}

/**
 * Turn the raw workspace list into what a bar renders: special workspaces
 * removed, sorted, with 1..`persistent` and the active one always present.
 * Named workspaces (negative ids) sort after the numbered ones.
 */
export function normalizeWorkspaces(
  raw: readonly RawHyprlandWorkspace[],
  activeId: number,
  persistent = 5,
): HyprlandWorkspace[] {
  const byId = new Map<number, RawHyprlandWorkspace>();
  for (let id = 1; id <= persistent; id++) byId.set(id, { id });
  if (activeId !== 0) byId.set(activeId, { id: activeId });
  for (const workspace of raw) {
    if (Number.isInteger(workspace?.id) && !workspace.name?.startsWith('special')) byId.set(workspace.id, workspace);
  }
  const rank = (id: number) => (id > 0 ? id : Number.MAX_SAFE_INTEGER / 2 - id);
  return [...byId.values()]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map(({ id, name, monitor, windows }) => ({
      id,
      name: name || String(id),
      monitor: monitor ?? '',
      windows: windows ?? 0,
      isActive: id === activeId,
      isOccupied: (windows ?? 0) > 0,
    }));
}

const NO_WINDOW: HyprlandWindow = { title: '', className: '', address: '' };

type Json = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const num = (value: unknown, fallback = 0) => (typeof value === 'number' ? value : fallback);

function normalizeWindow(raw: Json | null): HyprlandWindow {
  if (!raw?.address) return NO_WINDOW;
  return { title: str(raw.title), className: str(raw.class), address: normalizeAddress(str(raw.address)) };
}

function normalizeMonitors(raw: readonly Json[]): HyprlandMonitor[] {
  return raw.map((monitor) => ({
    id: num(monitor.id),
    name: str(monitor.name),
    x: num(monitor.x),
    y: num(monitor.y),
    width: num(monitor.width),
    height: num(monitor.height),
    scale: num(monitor.scale, 1),
    refreshRate: num(monitor.refreshRate, 60),
    focused: monitor.focused === true,
    activeWorkspaceId: num((monitor.activeWorkspace as Json | undefined)?.id),
  }));
}

/** Reuse the previous reference when nothing changed, so selectors stay stable. */
function reuse<T>(previous: T, next: T): T {
  return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}

// ── IPC ─────────────────────────────────────────────────────────────────────

const REQUEST_TIMEOUT_MS = 2000;

/** Directory holding Hyprland's sockets, or null outside a Hyprland session. */
export function findHyprlandSocketDir(env: (name: string) => string | undefined = nativeIO.env): string | null {
  const signature = env('HYPRLAND_INSTANCE_SIGNATURE');
  if (!signature) return null;
  const runtimeDir = env('XDG_RUNTIME_DIR') ?? `/run/user/${nativeIO.uid()}`;
  return `${runtimeDir}/hypr/${signature}`;
}

/** Send one request to Hyprland's command socket and resolve with the reply. */
export function hyprlandRequest(socketDir: string, command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!bun) return reject(new Error('Hyprland IPC needs the Bun runtime'));
    const decoder = new TextDecoder();
    let reply = '';
    let close = () => {};
    const cancelTimeout = delay(() => {
      reject(new Error(`Hyprland did not answer "${command}" in time`));
      close();
    }, REQUEST_TIMEOUT_MS);
    const fail = (error: unknown) => {
      cancelTimeout();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    let pending: Uint8Array = new TextEncoder().encode(command);
    const write = (socket: { write(data: Uint8Array): number }) => {
      if (pending.length) pending = pending.subarray(Math.max(0, socket.write(pending)));
    };
    bun
      .connect({
        unix: `${socketDir}/.socket.sock`,
        socket: {
          open(socket) {
            close = () => socket.end();
            write(socket);
          },
          drain: write,
          data(_, chunk) {
            reply += decoder.decode(chunk, { stream: true });
          },
          end(socket) {
            socket.end();
          },
          close() {
            cancelTimeout();
            resolve(reply + decoder.decode());
          },
          error: (_, error) => fail(error),
          connectError: (_, error) => fail(error),
        },
      })
      .catch(fail);
  });
}

/** Stream socket2 events with automatic reconnection. Returns stop. */
export function watchHyprlandEvents(
  socketDir: string,
  handlers: { onConnect(): void; onDisconnect(): void; onEvent(event: HyprlandEvent): void },
  backoffOptions: BackoffOptions = { minMs: 250, maxMs: 10_000 },
): () => void {
  const backoff = createBackoff(backoffOptions);
  let stopped = false;
  let close = () => {};
  let cancelRetry = () => {};

  const connect = () => {
    let connected = false;
    let finished = false;
    // Failure may be reported by several callbacks; act on the first only.
    const finish = () => {
      if (finished) return;
      finished = true;
      if (stopped) return;
      if (connected) handlers.onDisconnect();
      cancelRetry = delay(connect, backoff.next());
    };
    const feed = createLineSplitter((line) => {
      const event = stopped ? null : parseHyprlandEvent(line);
      if (event) handlers.onEvent(event);
    });
    bun
      ?.connect({
        unix: `${socketDir}/.socket2.sock`,
        socket: {
          open(socket) {
            if (stopped) return void socket.end();
            connected = true;
            close = () => socket.end();
            backoff.reset();
            handlers.onConnect();
          },
          data(_, chunk) {
            feed(chunk);
          },
          end(socket) {
            socket.end();
            finish();
          },
          close: finish,
          error: finish,
          connectError: finish,
        },
      })
      .catch(finish);
  };
  connect();

  return () => {
    stopped = true;
    cancelRetry();
    close();
  };
}

// ── Services ────────────────────────────────────────────────────────────────

const MOCK_WINDOWS: Record<number, { windows: number; window: HyprlandWindow }> = {
  1: { windows: 2, window: { title: 'react-shell — zsh', className: 'kitty', address: '0x1' } },
  2: { windows: 1, window: { title: 'React – The library for web and native UIs', className: 'firefox', address: '0x2' } },
  3: { windows: 1, window: { title: 'hyprland.ts — react-shell', className: 'code', address: '0x3' } },
};

function mockState(activeId: number): HyprlandState {
  const raw = Object.entries(MOCK_WINDOWS).map(([id, { windows }]) => ({ id: Number(id), windows, monitor: 'MOCK-1' }));
  return {
    workspaces: normalizeWorkspaces(raw, activeId),
    activeId,
    activeWindow: MOCK_WINDOWS[activeId]?.window ?? NO_WINDOW,
    monitors: [
      {
        id: 0,
        name: 'MOCK-1',
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        scale: 1,
        refreshRate: 60,
        focused: true,
        activeWorkspaceId: activeId,
      },
    ],
    isConnected: false,
    isMock: true,
  };
}

/** In-memory Hyprland with five switchable workspaces. */
export function createMockHyprlandService(): HyprlandService {
  const store = createStore(mockState(1));
  const switchWorkspace = async (target: number | string) => {
    const current = store.get().activeId;
    const step = typeof target === 'string' ? /^[em]?([+-]\d+)$/.exec(target) : null;
    const id = step ? current + Number(step[1]) : Number(target);
    if (Number.isInteger(id) && id > 0 && id !== current) store.set(mockState(id));
  };
  return {
    store,
    switchWorkspace,
    async dispatch(command) {
      const match = /^workspace\s+(.+)$/.exec(command.trim());
      if (match) await switchWorkspace(match[1]!);
    },
    async exec() {},
    dispose: store.dispose,
  };
}

/** Events after which the workspace or monitor lists may have changed. */
const REFRESH_EVENTS =
  /^(workspace|createworkspace|destroyworkspace|moveworkspace|renameworkspace|focusedmon|openwindow|closewindow|movewindow|monitoradded|monitorremoved|configreloaded)(v2)?$/;

export interface HyprlandServiceOptions {
  mode?: ServiceMode;
  /** Defaults to the running session's socket directory. */
  socketDir?: string | null;
  backoff?: BackoffOptions;
}

export function createHyprlandService(options: HyprlandServiceOptions = {}): HyprlandService {
  const { mode = 'native', socketDir = findHyprlandSocketDir(), backoff } = options;
  if (mode === 'mock' || !socketDir || !bun) return createMockHyprlandService();

  const initial: HyprlandState = {
    workspaces: normalizeWorkspaces([], 0),
    activeId: 0,
    activeWindow: NO_WINDOW,
    monitors: [],
    isConnected: false,
    isMock: false,
  };
  // Bumped whenever an event changes state, so older snapshots get discarded.
  let revision = 0;
  let discarded = 0;

  const store = createStore(initial, () => {
    const stop = watchHyprlandEvents(
      socketDir,
      {
        onConnect() {
          store.patch({ isConnected: true });
          refresh.trigger();
        },
        onDisconnect: () => store.patch({ isConnected: false }),
        onEvent,
      },
      backoff,
    );
    return () => {
      stop();
      refresh.cancel();
      store.patch({ isConnected: false });
    };
  });

  const request = (command: string) => hyprlandRequest(socketDir, command);

  const refresh = coalesce(async () => {
    const startRevision = revision;
    try {
      const [workspaces, active, window, monitors] = (
        await Promise.all(['j/workspaces', 'j/activeworkspace', 'j/activewindow', 'j/monitors'].map(request))
      ).map((reply) => JSON.parse(reply)) as [RawHyprlandWorkspace[], Json, Json | null, Json[]];

      // Bounded, so a flood of events cannot starve updates.
      if (revision !== startRevision && discarded++ < 5) return refresh.trigger();
      discarded = 0;

      const state = store.get();
      const activeId = num(active.id);
      store.patch({
        activeId,
        workspaces: reuse(state.workspaces, normalizeWorkspaces(workspaces, activeId)),
        activeWindow: reuse(state.activeWindow, normalizeWindow(window)),
        monitors: reuse(state.monitors, normalizeMonitors(monitors)),
      });
    } catch (error) {
      // Expected when Hyprland exits mid-request; reconnecting refreshes again.
      if (store.get().isConnected) console.error('[services] Hyprland refresh failed', error);
    }
  });

  /** Apply a switch immediately, ahead of the authoritative refresh. */
  function setActive(activeId: number): void {
    const { workspaces } = store.get();
    store.patch({ activeId, workspaces: reuse(workspaces, normalizeWorkspaces(workspaces, activeId)) });
  }

  function onEvent(event: HyprlandEvent): void {
    const { activeWindow, workspaces } = store.get();
    const name = event.type === 'other' ? event.name : event.type;
    const isRefresh = REFRESH_EVENTS.test(name);
    if (isRefresh || name.startsWith('activewindow') || name === 'windowtitlev2') revision++;

    switch (event.type) {
      case 'workspacev2':
        setActive(event.id);
        break;
      case 'workspace':
      case 'focusedmon': {
        const target = event.type === 'workspace' ? event.name : event.workspace;
        const known = workspaces.find((workspace) => workspace.name === target);
        if (known) setActive(known.id);
        break;
      }
      case 'activewindow':
        store.patch({ activeWindow: reuse(activeWindow, { ...activeWindow, className: event.className, title: event.title }) });
        break;
      case 'activewindowv2':
        store.patch({ activeWindow: event.address ? reuse(activeWindow, { ...activeWindow, address: event.address }) : NO_WINDOW });
        break;
      case 'windowtitlev2':
        if (event.address === activeWindow.address) {
          store.patch({ activeWindow: reuse(activeWindow, { ...activeWindow, title: event.title }) });
        }
        break;
      case 'closewindow':
        if (event.address === activeWindow.address) store.patch({ activeWindow: NO_WINDOW });
        break;
    }
    if (isRefresh) refresh.trigger();
  }

  async function dispatch(command: string): Promise<void> {
    const reply = (await request(`dispatch ${command}`)).trim();
    if (reply !== 'ok') throw new Error(`Hyprland rejected "dispatch ${command}": ${reply}`);
  }

  // Hyprland >= 0.56 with a Lua config only accepts `hl.dsp.*` dispatchers;
  // older versions only accept the legacy text form. Try one, remember which works.
  let luaDispatch: boolean | undefined;
  async function dispatchCompat(legacy: string, lua: string): Promise<void> {
    if (luaDispatch === true) return dispatch(lua);
    try {
      await dispatch(legacy);
      luaDispatch = false;
    } catch (error) {
      if (luaDispatch === false || !String(error).includes('hl.dispatch')) throw error;
      await dispatch(lua);
      luaDispatch = true;
    }
  }

  return {
    store,
    dispatch,
    exec: (command) =>
      dispatchCompat(`exec ${command}`, `hl.dsp.exec_cmd(${JSON.stringify(command)})`),
    async switchWorkspace(target) {
      let selector = String(target);
      if (typeof target === 'number') {
        // Named workspaces have negative ids, which dispatch reads as relative.
        if (target < 0) {
          const named = store.get().workspaces.find((workspace) => workspace.id === target);
          selector = `name:${named?.name ?? target}`;
        }
        revision++;
        setActive(target);
      }
      try {
        const luaTarget = /^-?\d+$/.test(selector) ? selector : JSON.stringify(selector);
        await dispatchCompat(`workspace ${selector}`, `hl.dsp.focus({ workspace = ${luaTarget} })`);
      } catch (error) {
        console.error('[services]', error);
      }
      refresh.trigger();
    },
    dispose: store.dispose,
  };
}

// ── Hooks ───────────────────────────────────────────────────────────────────

/** The service itself, for `dispatch` and `exec`. */
export function useHyprland(): HyprlandService {
  return useService('hyprland', (mode) => createHyprlandService({ mode }));
}

export function useHyprlandWorkspaces() {
  const service = useHyprland();
  const { workspaces, activeId, isConnected, isMock } = useStore(service.store);
  return useMemo(
    () => ({ workspaces, activeId, isConnected, isMock, switchWorkspace: service.switchWorkspace }),
    [service, workspaces, activeId, isConnected, isMock],
  );
}

export function useHyprlandActiveWindow(): HyprlandWindow {
  return useStore(useHyprland().store, (state) => state.activeWindow);
}

export function useHyprlandMonitors(): readonly HyprlandMonitor[] {
  return useStore(useHyprland().store, (state) => state.monitors);
}
