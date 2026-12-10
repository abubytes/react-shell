/** `native` talks to the Linux desktop; `mock` is fully simulated (web preview). */
export type ServiceMode = 'native' | 'mock';

export interface ReadableStore<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

/** Every service exposes one immutable state snapshot plus imperative actions. */
export interface Service<T> {
  readonly store: ReadableStore<T>;
  /** Stop all sockets, processes and timers right away. */
  dispose(): void;
}

// ── Hyprland ────────────────────────────────────────────────────────────────

export interface HyprlandWorkspace {
  id: number;
  name: string;
  monitor: string;
  windows: number;
  isActive: boolean;
  isOccupied: boolean;
}

export interface HyprlandWindow {
  title: string;
  className: string;
  /** `0x…` address, or `''` when nothing is focused. */
  address: string;
}

export interface HyprlandMonitor {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  refreshRate: number;
  focused: boolean;
  activeWorkspaceId: number;
}

export interface HyprlandState {
  workspaces: readonly HyprlandWorkspace[];
  activeId: number;
  activeWindow: HyprlandWindow;
  monitors: readonly HyprlandMonitor[];
  /** True while the live event socket is open. Always false for the mock. */
  isConnected: boolean;
  isMock: boolean;
}

export interface HyprlandService extends Service<HyprlandState> {
  /** Focus a workspace by id, or by Hyprland selector (`'name:web'`, `'e+1'`). */
  switchWorkspace(id: number | string): Promise<void>;
  /** Run a dispatcher, e.g. `dispatch('killactive')`. Rejects if Hyprland refuses. */
  dispatch(command: string): Promise<void>;
  exec(command: string): Promise<void>;
}

// ── Audio ───────────────────────────────────────────────────────────────────

export interface AudioState {
  /** 0..100 */
  volume: number;
  muted: boolean;
  sinkName: string;
  isMock: boolean;
}

export interface AudioService extends Service<AudioState> {
  setVolume(volume: number): void;
  stepVolume(delta: number): void;
  toggleMute(): void;
}

// ── MPRIS ───────────────────────────────────────────────────────────────────

export type PlaybackStatus = 'Playing' | 'Paused' | 'Stopped';

export interface MprisState {
  title: string;
  artist: string;
  album: string;
  artUrl: string;
  status: PlaybackStatus;
  positionSec: number;
  lengthSec: number;
  playerName: string;
  isMock: boolean;
}

export interface MprisService extends Service<MprisState> {
  playPause(): void;
  next(): void;
  previous(): void;
  /** Seek to an absolute position in seconds. */
  seek(sec: number): void;
}

// ── System ──────────────────────────────────────────────────────────────────

export interface ClockState {
  now: Date;
  /** `14:05:09` */
  time: string;
  /** `14:05` */
  timeShort: string;
  /** `Dec 10` */
  date: string;
  /** `Thursday` */
  weekday: string;
  seconds: number;
}

export type BatteryStatus = 'Charging' | 'Discharging' | 'Full' | 'Not charging' | 'Unknown';

export interface BatteryState {
  percentage: number;
  status: BatteryStatus;
  isPresent: boolean;
  isMock: boolean;
}

export type NetworkType = 'wifi' | 'ethernet' | 'disconnected';

export interface NetworkState {
  connected: boolean;
  type: NetworkType;
  /** Kernel interface name, or `''`. */
  interfaceName: string;
  /** Wi-Fi network name, or `''`. */
  ssid: string;
  /** 0..100; 100 on ethernet. */
  strength: number;
  isMock: boolean;
}

export interface SystemStatsState {
  /** 0..100 */
  cpuPercent: number;
  /** 0..100 */
  ramPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  isMock: boolean;
}

export interface AppEntry {
  /** Desktop file id, e.g. `firefox.desktop`. */
  id: string;
  name: string;
  genericName: string;
  comment: string;
  /** Command with desktop-entry field codes already stripped. */
  exec: string;
  /** Icon theme name or absolute path. */
  icon: string;
  categories: readonly string[];
  keywords: readonly string[];
  terminal: boolean;
}

export interface AppsState {
  apps: readonly AppEntry[];
  isMock: boolean;
}

export interface AppsService extends Service<AppsState> {
  /** Start an app detached from the shell. Does nothing for mock entries. */
  launch(app: AppEntry): void;
}

// ── Icons ───────────────────────────────────────────────────────────────────

export interface IconsState {
  /** The icon theme in use. */
  theme: string;
  isMock: boolean;
}

export interface IconService extends Service<IconsState> {
  /** The file of an icon as it should look at `size` pixels, or null. `name` may also be a path. */
  lookup(name: string, size?: number): string | null;
}

/** Everything a `ShellServicesProvider` can override. */
export interface ShellServices {
  hyprland: HyprlandService;
  audio: AudioService;
  mpris: MprisService;
  clock: Service<ClockState>;
  battery: Service<BatteryState>;
  network: Service<NetworkState>;
  systemStats: Service<SystemStatsState>;
  apps: AppsService;
  icons: IconService;
}
