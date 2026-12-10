import { useMemo } from 'react';
import { clamp, coalesce, every, nativeIO, superviseLines, type SystemIO } from './runtime.ts';
import { createStore, useService, useStore } from './store.ts';
import type { MprisService, MprisState, PlaybackStatus, ServiceMode } from './types.ts';

// ── Demo player ─────────────────────────────────────────────────────────────

type Track = Pick<MprisState, 'title' | 'artist' | 'album' | 'artUrl' | 'lengthSec'>;

const coverArt = (from: string, to: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x2="1" y2="1">` +
      `<stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
      `<rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="32" r="14" fill="#fff" fill-opacity=".25"/></svg>`,
  )}`;

export const DEMO_PLAYLIST: readonly Track[] = [
  { title: 'Midnight Reconciler', artist: 'The Fibers', album: 'Concurrent Mode', artUrl: coverArt('#7c3aed', '#ec4899'), lengthSec: 214 },
  { title: 'Damage Tracking', artist: 'Wayland Drift', album: 'Layer Surface', artUrl: coverArt('#0ea5e9', '#10b981'), lengthSec: 187 },
  { title: 'Flexbox Sunset', artist: 'Yoga & The Nodes', album: 'Soft Wrap', artUrl: coverArt('#f97316', '#facc15'), lengthSec: 243 },
];

/** Restart the track instead of going back once this far into it. */
const RESTART_AFTER_SEC = 3;

function createDemoPlayer() {
  let index = 0;
  let positionSec = 42;
  let status: PlaybackStatus = 'Playing';
  const track = () => DEMO_PLAYLIST[index]!;
  const skip = (by: number) => {
    index = (index + by + DEMO_PLAYLIST.length) % DEMO_PLAYLIST.length;
    positionSec = 0;
  };
  return {
    snapshot: (): MprisState => ({ ...track(), status, positionSec, playerName: 'demo', isMock: true }),
    playPause: () => void (status = status === 'Playing' ? 'Paused' : 'Playing'),
    next: () => skip(1),
    previous: () => (positionSec > RESTART_AFTER_SEC ? void (positionSec = 0) : skip(-1)),
    seek: (sec: number) => void (positionSec = clamp(sec, 0, track().lengthSec)),
    advance(sec: number) {
      positionSec += sec;
      if (positionSec >= track().lengthSec) skip(1);
    },
  };
}

// ── Live players ────────────────────────────────────────────────────────────

const BUS_PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const PLAYER_INTERFACE = 'org.mpris.MediaPlayer2.Player';
const MICROS = 1_000_000;

interface LivePlayer {
  /** D-Bus name for busctl, player name for playerctl. */
  target: string;
  trackId: string;
  state: MprisState;
}

interface Backend {
  watchCommand: readonly string[];
  read(): Promise<LivePlayer | null>;
  command(player: LivePlayer, action: 'playPause' | 'next' | 'previous'): readonly string[];
  seek(player: LivePlayer, sec: number): readonly string[];
}

const toStatus = (value: unknown): PlaybackStatus => (value === 'Playing' || value === 'Paused' ? value : 'Stopped');

/** busctl wraps every variant as `{ type, data }`. */
function unwrap(value: unknown): unknown {
  return value && typeof value === 'object' && 'data' in value ? (value as { data: unknown }).data : value;
}

/** Parse `busctl --json=short` output of `Properties.GetAll` on a player. */
export function parseBusctlPlayer(busName: string, json: string): LivePlayer | null {
  try {
    const properties = JSON.parse(json).data[0] as Record<string, unknown>;
    const metadata = (unwrap(properties.Metadata) ?? {}) as Record<string, unknown>;
    const text = (key: string) => {
      const value = unwrap(metadata[key]);
      return Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '';
    };
    const seconds = (value: unknown) => Math.max(0, Number(unwrap(value) ?? 0) || 0) / MICROS;
    return {
      target: busName,
      trackId: text('mpris:trackid'),
      state: {
        title: text('xesam:title'),
        artist: text('xesam:artist'),
        album: text('xesam:album'),
        artUrl: text('mpris:artUrl'),
        status: toStatus(unwrap(properties.PlaybackStatus)),
        positionSec: seconds(properties.Position),
        lengthSec: seconds(metadata['mpris:length']),
        playerName: busName.slice(BUS_PREFIX.length).replace(/\.instance.*$/, ''),
        isMock: false,
      },
    };
  } catch {
    return null;
  }
}

/** Prefer what is playing, then what is paused. */
function pickPlayer(players: readonly (LivePlayer | null)[]): LivePlayer | null {
  const alive = players.filter((player) => player !== null);
  return (
    alive.find((player) => player.state.status === 'Playing') ??
    alive.find((player) => player.state.status === 'Paused') ??
    alive[0] ??
    null
  );
}

function busctlBackend(io: SystemIO): Backend {
  // `--` keeps negative seek offsets from being read as options.
  const call = (...args: string[]) => ['busctl', '--user', '--json=short', '--', 'call', ...args];
  const player = (target: string, ...args: string[]) => call(target, PLAYER_PATH, PLAYER_INTERFACE, ...args);
  return {
    watchCommand: [
      'busctl',
      '--user',
      '--json=short',
      `--match=type='signal',path='${PLAYER_PATH}'`,
      `--match=type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0namespace='org.mpris.MediaPlayer2'`,
      'monitor',
    ],
    async read() {
      const reply = await io.exec(
        call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames'),
      );
      if (reply === null) return null;
      let names: string[];
      try {
        names = JSON.parse(reply).data[0];
      } catch {
        return null;
      }
      return pickPlayer(
        await Promise.all(
          names
            // playerctld is a proxy for the real players.
            .filter((name) => name.startsWith(BUS_PREFIX) && name !== `${BUS_PREFIX}playerctld`)
            .map(async (name) => {
              const json = await io.exec(
                call(name, PLAYER_PATH, 'org.freedesktop.DBus.Properties', 'GetAll', 's', PLAYER_INTERFACE),
              );
              return json === null ? null : parseBusctlPlayer(name, json);
            }),
        ),
      );
    },
    command: ({ target }, action) => player(target, { playPause: 'PlayPause', next: 'Next', previous: 'Previous' }[action]),
    seek({ target, trackId, state }, sec) {
      return trackId
        ? player(target, 'SetPosition', 'ox', trackId, String(Math.round(sec * MICROS)))
        : player(target, 'Seek', 'x', String(Math.round((sec - state.positionSec) * MICROS)));
    },
  };
}

const PLAYERCTL_FIELDS = ['playerName', 'status', 'title', 'artist', 'album', 'mpris:artUrl', 'position', 'mpris:length'];
const FIELD_SEPARATOR = '\x1f';

export function parsePlayerctl(output: string): LivePlayer | null {
  const [playerName, status, title, artist, album, artUrl, position, length] = output.replace(/\n$/, '').split(FIELD_SEPARATOR);
  if (!playerName || length === undefined) return null;
  return {
    target: playerName,
    trackId: '',
    state: {
      title: title!,
      artist: artist!,
      album: album!,
      artUrl: artUrl!,
      status: toStatus(status),
      positionSec: (Number(position) || 0) / MICROS,
      lengthSec: (Number(length) || 0) / MICROS,
      playerName,
      isMock: false,
    },
  };
}

function playerctlBackend(io: SystemIO): Backend {
  const format = PLAYERCTL_FIELDS.map((field) => `{{${field}}}`).join(FIELD_SEPARATOR);
  return {
    watchCommand: ['playerctl', '--follow', 'metadata', '--format', '{{playerName}} {{status}} {{title}}'],
    async read() {
      const output = await io.exec(['playerctl', 'metadata', '--format', format]);
      return output === null ? null : parsePlayerctl(output);
    },
    command: ({ target }, action) => ['playerctl', '-p', target, action === 'playPause' ? 'play-pause' : action],
    seek: ({ target }, sec) => ['playerctl', '-p', target, 'position', String(sec)],
  };
}

// ── Service ─────────────────────────────────────────────────────────────────

export interface MprisServiceOptions {
  mode?: ServiceMode;
  io?: SystemIO;
  /** How often the playback position advances. */
  tickMs?: number;
}

export function createMprisService(options: MprisServiceOptions = {}): MprisService {
  const { mode = 'native', io = nativeIO, tickMs = 1000 } = options;
  const backend =
    mode === 'mock' ? null : io.which('busctl') ? busctlBackend(io) : io.which('playerctl') ? playerctlBackend(io) : null;
  const demo = createDemoPlayer();
  let live: LivePlayer | null = null;
  // While unsubscribed a player may come or go, so actions must look first.
  let isActive = false;
  let isFresh = !backend;

  const store = createStore(demo.snapshot(), start);

  async function load(): Promise<void> {
    live = (await backend?.read()) ?? null;
    isFresh = isActive || !backend;
    show(live?.state ?? demo.snapshot());
  }

  let last = 0;
  let stopTicking: (() => void) | null = null;

  /** A timer for the position, but only while one moves. The demo doesn't play on a real desktop by itself. */
  function syncTicking(): void {
    const { status, isMock } = store.get();
    if (isActive && status === 'Playing' && !(isMock && backend)) {
      if (stopTicking) return;
      last = performance.now();
      stopTicking = every(tick, tickMs);
    } else {
      stopTicking?.();
      stopTicking = null;
    }
  }

  function show(state: MprisState): void {
    store.set(state);
    syncTicking();
  }

  function tick(): void {
    const now = performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    const { positionSec, lengthSec, isMock } = store.get();
    if (isMock) {
      demo.advance(elapsed);
      show(demo.snapshot());
    } else {
      const next = positionSec + elapsed;
      store.patch({ positionSec: lengthSec > 0 ? Math.min(next, lengthSec) : next });
    }
  }

  const refresh = coalesce(load, 50);

  function start(): () => void {
    isActive = true;
    syncTicking();
    const stopWatching = backend
      ? superviseLines(io, backend.watchCommand, refresh.trigger, refresh.trigger)
      : () => {};
    return () => {
      isActive = false;
      syncTicking();
      stopWatching();
      refresh.cancel();
      isFresh = !backend;
    };
  }

  async function act(
    runLive: (backend: Backend, player: LivePlayer) => readonly string[],
    runDemo: () => void,
  ): Promise<void> {
    if (!isFresh) await load();
    if (backend && live) {
      await io.exec(runLive(backend, { ...live, state: store.get() }));
      refresh.trigger();
    } else {
      runDemo();
      show(demo.snapshot());
    }
  }

  return {
    store,
    playPause: () => void act((b, player) => b.command(player, 'playPause'), demo.playPause),
    next: () => void act((b, player) => b.command(player, 'next'), demo.next),
    previous: () => void act((b, player) => b.command(player, 'previous'), demo.previous),
    seek: (sec) => void act((b, player) => b.seek(player, Math.max(0, sec)), () => demo.seek(sec)),
    dispose: store.dispose,
  };
}

export function useMpris() {
  const service = useService('mpris', (mode) => createMprisService({ mode }));
  const state = useStore(service.store);
  return useMemo(
    () => ({
      ...state,
      playPause: service.playPause,
      next: service.next,
      previous: service.previous,
      seek: service.seek,
    }),
    [service, state],
  );
}
