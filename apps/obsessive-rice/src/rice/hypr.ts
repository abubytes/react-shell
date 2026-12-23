// Hyprland view the rice needs beyond the framework's hook: every monitor with its
// active workspace, all clients (toplevels) and the focused workspace, refreshed on
// socket2 events (coalesced), plus Lua dispatch for the fork's `obs.*` helpers.
import { createStore, findHyprlandSocketDir, hyprlandRequest, watchHyprlandEvents } from '@react-shell/services';
import { DRY_RUN } from './env.ts';

export interface HMonitor {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  focused: boolean;
  activeWorkspace: number;
}
export interface HClient {
  address: string; // without 0x
  cls: string;
  title: string;
  workspace: number;
  /** "special:name" for special workspaces */
  wsName: string;
  monitorName: string;
  focusHistoryID: number;
  urgent: boolean;
}
export interface HyprState {
  monitors: readonly HMonitor[];
  clients: readonly HClient[];
  workspaceMonitor: Readonly<Record<number, string>>;
  focusedWorkspace: number;
  activeAddress: string;
  connected: boolean;
}

const dir = findHyprlandSocketDir((n) => process.env[n]);
const req = (c: string) => (dir ? hyprlandRequest(dir, c) : Promise.reject(new Error('no hyprland')));

async function snapshot(): Promise<Omit<HyprState, 'connected'>> {
  const [mon, cli, wss, aw] = await Promise.all(['j/monitors', 'j/clients', 'j/workspaces', 'j/activewindow'].map(req));
  const monitors = (JSON.parse(mon!) as any[]).map((m) => ({
    name: String(m.name),
    x: m.x,
    y: m.y,
    width: m.width,
    height: m.height,
    focused: !!m.focused,
    activeWorkspace: Number(m.activeWorkspace?.id ?? 0),
  }));
  const workspaceMonitor: Record<number, string> = {};
  for (const w of JSON.parse(wss!) as any[]) workspaceMonitor[w.id] = String(w.monitor);
  const active = (() => {
    try {
      return String(JSON.parse(aw!).address ?? '').replace(/^0x/, '');
    } catch {
      return '';
    }
  })();
  const clients = (JSON.parse(cli!) as any[])
    .filter((c) => c.mapped !== false && Number(c.workspace?.id) > -99)
    .map((c) => ({
      address: String(c.address).replace(/^0x/, ''),
      cls: String(c.class || c.initialClass || ''),
      title: String(c.title || ''),
      workspace: Number(c.workspace?.id ?? 0),
      wsName: String(c.workspace?.name ?? ''),
      monitorName: workspaceMonitor[Number(c.workspace?.id)] ?? '',
      focusHistoryID: Number(c.focusHistoryID ?? 99),
      urgent: !!c.urgent,
    }));
  const focused = monitors.find((m) => m.focused)?.activeWorkspace ?? 1;
  return { monitors, clients, workspaceMonitor, focusedWorkspace: focused, activeAddress: active };
}

export const hypr = createStore<HyprState>(
  { monitors: [], clients: [], workspaceMonitor: {}, focusedWorkspace: 1, activeAddress: '', connected: false },
  () => {
    if (!dir) return () => {};
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inflight = false;
    let again = false;
    const refresh = () => {
      if (inflight) return void (again = true);
      inflight = true;
      snapshot()
        .then((s) => hypr.patch(s))
        .catch(() => {})
        .finally(() => {
          inflight = false;
          if (again) {
            again = false;
            refresh();
          }
        });
    };
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        refresh();
      }, 16);
    };
    refresh();
    const stop = watchHyprlandEvents(dir, {
      onConnect: () => (hypr.patch({ connected: true }), refresh()),
      onDisconnect: () => hypr.patch({ connected: false }),
      onEvent: (ev) => {
        // Title ticks (terminal spinners) and focus moves are patched in place; only
        // structural events re-read the whole client list.
        if (ev.type === 'windowtitlev2') {
          const a = ev.address.replace(/^0x/, '');
          const cur = hypr.get().clients;
          if (cur.some((c) => c.address === a)) hypr.patch({ clients: cur.map((c) => (c.address === a ? { ...c, title: ev.title } : c)) });
          return;
        }
        if (ev.type === 'activewindowv2') return hypr.patch({ activeAddress: ev.address.replace(/^0x/, '') });
        if (ev.type === 'activewindow' || (ev.type === 'other' && /^(windowtitle|urgent|minimized)$/.test(ev.name))) return;
        soon();
      },
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  },
  5000,
);

/** `hyprctl dispatch <lua>` on the fork (obs.* helpers live in hypr/hyprland.lua). */
export function dispatchLua(lua: string): void {
  // Workspace/focus dispatches only move the view of the compositor the port is on
  // (the headless one in tests), so the dry run lets them through unless asked not to.
  if (DRY_RUN && process.env.RICE_PORT_DRY_RUN_HYPR === '1') return void console.log(`[dry-run] dispatch ${lua}`);
  req(`dispatch ${lua}`).catch((e) => console.error('[hypr]', e));
}

/** One `hyprctl <cmd>` request; '' on failure. */
export const hyprRequest = (c: string): Promise<string> => req(c).catch(() => '');
