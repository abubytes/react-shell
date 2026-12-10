import { useMemo } from 'react';
import { clamp, coalesce, every, nativeIO, superviseLines, type SystemIO } from './runtime.ts';
import { createStore, useService, useStore } from './store.ts';
import type { AudioService, AudioState, ServiceMode } from './types.ts';

const MOCK_STATE: AudioState = { volume: 72, muted: false, sinkName: 'Demo Speakers', isMock: true };

/** `Volume: 0.45 [MUTED]` */
export function parseWpctlVolume(output: string): { volume: number; muted: boolean } | null {
  const match = /Volume:\s*(\d+(?:\.\d+)?)/.exec(output);
  return match ? { volume: toPercent(Number(match[1]) * 100), muted: output.includes('[MUTED]') } : null;
}

/** `Volume: front-left: 29491 /  45% / -20.81 dB, …` */
export function parsePactlVolume(output: string): number | null {
  const match = /(\d+)%/.exec(output);
  return match ? toPercent(Number(match[1])) : null;
}

/** True for `pactl subscribe` lines that can change the default sink's state. */
export function isSinkEvent(line: string): boolean {
  return /\bon (sink|server|card) /.test(`${line} `);
}

const toPercent = (volume: number) => Math.round(clamp(volume, 0, 100));

async function readWpctl(io: SystemIO): Promise<AudioState | null> {
  const [volume, inspect] = await Promise.all([
    io.exec(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@']),
    io.exec(['wpctl', 'inspect', '@DEFAULT_AUDIO_SINK@']),
  ]);
  const parsed = volume === null ? null : parseWpctlVolume(volume);
  // PipeWire's placeholder when there is no real output.
  if (!parsed || inspect?.includes('"auto_null"')) return null;
  const property = (name: string) => new RegExp(`${name} = "(.*)"`).exec(inspect ?? '')?.[1];
  return { ...parsed, sinkName: property('node\\.description') ?? property('node\\.name') ?? 'Default Output', isMock: false };
}

async function readPactl(io: SystemIO): Promise<AudioState | null> {
  const [output, mute, sink] = await Promise.all([
    io.exec(['pactl', 'get-sink-volume', '@DEFAULT_SINK@']),
    io.exec(['pactl', 'get-sink-mute', '@DEFAULT_SINK@']),
    io.exec(['pactl', 'get-default-sink']),
  ]);
  const volume = output === null ? null : parsePactlVolume(output);
  const sinkName = sink?.trim() ?? '';
  if (volume === null || sinkName === 'auto_null') return null;
  return { volume, muted: mute?.includes('yes') ?? false, sinkName: sinkName || 'Default Output', isMock: false };
}

type AudioChange = Partial<Pick<AudioState, 'volume' | 'muted'>>;

export interface AudioServiceOptions {
  mode?: ServiceMode;
  io?: SystemIO;
}

export function createAudioService({ mode = 'native', io = nativeIO }: AudioServiceOptions = {}): AudioService {
  const isNative = mode === 'native';
  let backend: 'wpctl' | 'pactl' | null = null;
  // While unsubscribed the state goes stale, so actions must re-read it first.
  let isActive = false;
  let isFresh = !isNative;
  let queued: AudioChange | null = null;
  let isWriting = false;

  const store = createStore(MOCK_STATE, isNative ? start : undefined);

  async function load(): Promise<void> {
    let state: AudioState | null = null;
    backend = null;
    if (io.which('wpctl') && (state = await readWpctl(io))) backend = 'wpctl';
    else if (io.which('pactl') && (state = await readPactl(io))) backend = 'pactl';
    isFresh = isActive;
    if (isWriting) return; // the write re-reads when it finishes
    if (state) store.set(state);
    else if (!store.get().isMock) store.set(MOCK_STATE);
  }

  const refresh = coalesce(load);

  function start(): () => void {
    isActive = true;
    const stop = io.which('pactl')
      ? superviseLines(io, ['pactl', 'subscribe'], refresh.trigger, (line) => {
          if (isSinkEvent(line)) refresh.trigger();
        })
      : io.which('wpctl')
        ? every(refresh.trigger, 3000) // wpctl alone has no event stream
        : () => {};
    refresh.trigger();
    return () => {
      stop();
      refresh.cancel();
      isActive = false;
      isFresh = false;
    };
  }

  function write(change: AudioChange): Promise<unknown> {
    const { volume, muted } = change;
    const commands: string[][] = [];
    if (backend === 'wpctl') {
      if (volume !== undefined) commands.push(['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', (volume / 100).toFixed(2)]);
      if (muted !== undefined) commands.push(['wpctl', 'set-mute', '@DEFAULT_AUDIO_SINK@', muted ? '1' : '0']);
    } else if (backend === 'pactl') {
      if (volume !== undefined) commands.push(['pactl', 'set-sink-volume', '@DEFAULT_SINK@', `${volume}%`]);
      if (muted !== undefined) commands.push(['pactl', 'set-sink-mute', '@DEFAULT_SINK@', muted ? '1' : '0']);
    }
    return Promise.all(commands.map((command) => io.exec(command)));
  }

  /** Write the newest queued change; a slider drag collapses to its latest value. */
  async function flush(): Promise<void> {
    if (isWriting) return;
    isWriting = true;
    while (queued) {
      const change: AudioChange = queued;
      queued = null;
      await write(change);
    }
    isWriting = false;
    refresh.trigger();
  }

  async function change(compute: (state: AudioState) => AudioChange): Promise<void> {
    if (!isFresh) await load();
    const next = compute(store.get());
    store.patch(next);
    if (store.get().isMock) return;
    queued = { ...queued, ...next };
    void flush();
  }

  return {
    store,
    setVolume: (volume) => void change(() => ({ volume: toPercent(volume) })),
    stepVolume: (delta) => void change((state) => ({ volume: toPercent(state.volume + delta) })),
    toggleMute: () => void change((state) => ({ muted: !state.muted })),
    dispose: store.dispose,
  };
}

export function useAudio() {
  const service = useService('audio', (mode) => createAudioService({ mode }));
  const state = useStore(service.store);
  return useMemo(
    () => ({
      ...state,
      setVolume: service.setVolume,
      stepVolume: service.stepVolume,
      toggleMute: service.toggleMute,
    }),
    [service, state],
  );
}
