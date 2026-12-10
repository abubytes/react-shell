import type { Env } from './env.ts';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Monitor extends Box {
  id: number;
  name: string;
  scale: number;
  focused: boolean;
  /** Space claimed by exclusive zones: left, top, right, bottom. */
  reserved: [number, number, number, number];
  activeWorkspace: { id: number; name: string };
}

export type LayerLevel = 'background' | 'bottom' | 'top' | 'overlay';

export interface Layer extends Box {
  monitor: string;
  level: LayerLevel;
  namespace: string;
  pid: number;
  address: string;
}

export interface Workspace {
  id: number;
  name: string;
  monitor: string;
  windows: number;
}

const LEVELS: LayerLevel[] = ['background', 'bottom', 'top', 'overlay'];

interface RawLayer {
  address: string;
  x: number;
  y: number;
  w: number;
  h: number;
  namespace: string;
  pid: number;
}

/** Flattens `hyprctl layers -j`. */
export function parseLayers(raw: Record<string, { levels: Record<string, RawLayer[]> }>): Layer[] {
  return Object.entries(raw).flatMap(([monitor, { levels }]) =>
    Object.entries(levels).flatMap(([level, layers]) =>
      layers.map(({ w, h, x, y, namespace, pid, address }) => ({
        monitor,
        level: LEVELS[Number(level)] ?? 'top',
        namespace,
        pid,
        address,
        x,
        y,
        width: w,
        height: h,
      })),
    ),
  );
}

/** Queries and controls one Hyprland instance through hyprctl. */
export class Hyprland {
  constructor(readonly env: Env) {}

  private async run(...args: string[]): Promise<string> {
    const proc = Bun.spawn(['hyprctl', ...args], { env: this.env, stdout: 'pipe', stderr: 'pipe' });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`hyprctl ${args.join(' ')} failed (${code}): ${(err || out).trim()}`);
    return out;
  }

  private async json<T>(query: string): Promise<T> {
    return JSON.parse(await this.run(query, '-j')) as T;
  }

  monitors = () => this.json<Monitor[]>('monitors');
  workspaces = () => this.json<Workspace[]>('workspaces');
  layers = async () => parseLayers(await this.json('layers'));
  activeWorkspace = async () => (await this.json<Workspace>('activeworkspace')).id;

  async switchWorkspace(id: number): Promise<void> {
    // Hyprland 0.56+ dispatchers are Lua; older ones take `workspace <id>`.
    const lua = await this.run('dispatch', `hl.dsp.focus({ workspace = ${id} })`).catch((error: Error) => error.message);
    if (lua.trim() === 'ok') return;
    const legacy = await this.run('dispatch', 'workspace', String(id)).catch((error: Error) => error.message);
    if (legacy.trim() !== 'ok') throw new Error(`cannot switch to workspace ${id}: ${lua.trim()}`);
  }
}
