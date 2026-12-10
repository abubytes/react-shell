import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement, useEffect, type ReactNode } from 'react';
import { createAudioService, isSinkEvent, parsePactlVolume, parseWpctlVolume, useAudio } from './audio.ts';
import { useHyprlandActiveWindow, useHyprlandWorkspaces } from './hyprland.ts';
import { createMprisService, DEMO_PLAYLIST, parseBusctlPlayer, parsePlayerctl, useMpris } from './mpris.ts';
import { createBackoff, nativeIO, type SystemIO } from './runtime.ts';
import { createStore, ShellServicesProvider, useServiceMode } from './store.ts';
import {
  cleanExec,
  cpuPercent,
  createAppsService,
  createBatteryService,
  createClockService,
  createNetworkService,
  createSystemStatsService,
  FALLBACK_APPS,
  filterApps,
  formatClock,
  msUntilNextTick,
  parseCpuTimes,
  parseDesktopEntry,
  parseMemInfo,
  parseNmcliWifi,
  parseProcWireless,
  scanApps,
  useApps,
  useBattery,
  useClock,
  useNetwork,
  useSystemStats,
} from './system.ts';

async function until(condition: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting until ${label}`);
    await Bun.sleep(5);
  }
}

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'services-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(path: string, content: string): void {
  const full = join(dir, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

/** A fake OS: real files, scripted commands, hand-fed event streams. */
function fakeIO(commands: string[], exec: (command: string) => string | null | Promise<string | null>) {
  const ran: string[] = [];
  const feeds: ((line: string) => void)[] = [];
  const io: SystemIO = {
    ...nativeIO,
    which: (command) => commands.includes(command),
    async exec(command) {
      ran.push(command.join(' '));
      return exec(command.join(' '));
    },
    lines(_, onLine) {
      feeds.push(onLine);
      return () => void feeds.splice(feeds.indexOf(onLine), 1);
    },
  };
  return { io, ran, feeds, emit: (line: string) => feeds.forEach((feed) => feed(line)) };
}

describe('store', () => {
  test('runs its resource only while subscribed, surviving quick remounts', async () => {
    const log: string[] = [];
    const store = createStore({ a: 1 }, () => (log.push('start'), () => log.push('stop')), 20);
    const first = store.subscribe(() => {});
    first();
    const second = store.subscribe(() => {});
    await Bun.sleep(40);
    expect(log).toEqual(['start']);
    second();
    second();
    await Bun.sleep(40);
    expect(log).toEqual(['start', 'stop']);
  });

  test('ignores shallow-equal updates', () => {
    const store = createStore({ a: 1, b: 2 });
    let notified = 0;
    store.subscribe(() => notified++);
    store.patch({ a: 1 });
    expect(notified).toBe(0);
    store.patch({ a: 2 });
    expect(notified).toBe(1);
  });

  test('backoff doubles up to its cap', () => {
    const backoff = createBackoff({ minMs: 10, maxMs: 35 });
    expect([backoff.next(), backoff.next(), backoff.next(), backoff.next()]).toEqual([10, 20, 35, 35]);
    backoff.reset();
    expect(backoff.next()).toBe(10);
  });
});

describe('native IO', () => {
  test('exec resolves stdout or null, never rejecting', async () => {
    expect(await nativeIO.exec(['echo', 'hi'])).toBe('hi\n');
    expect(await nativeIO.exec(['false'])).toBeNull();
    expect(await nativeIO.exec(['no-such-command-here'])).toBeNull();
  });

  test('lines streams output, then reports exit', async () => {
    const lines: string[] = [];
    await new Promise<void>((done) => nativeIO.lines(['printf', 'a\\nb\\n'], (line) => lines.push(line), done));
    expect(lines).toEqual(['a', 'b']);
  });
});

describe('audio', () => {
  test('parsers', () => {
    expect(parseWpctlVolume('Volume: 0.45\n')).toEqual({ volume: 45, muted: false });
    expect(parseWpctlVolume('Volume: 1.30 [MUTED]')).toEqual({ volume: 100, muted: true });
    expect(parseWpctlVolume('nope')).toBeNull();
    expect(parsePactlVolume('Volume: front-left: 29491 /  45% / -20.81 dB')).toBe(45);
    expect(isSinkEvent("Event 'change' on sink #56")).toBe(true);
    expect(isSinkEvent("Event 'change' on sink-input #56")).toBe(false);
  });

  test('mock is interactive and clamps', () => {
    const { store, setVolume, stepVolume, toggleMute } = createAudioService({ mode: 'mock' });
    expect(store.get()).toMatchObject({ volume: 72, muted: false, isMock: true });
    setVolume(140);
    expect(store.get().volume).toBe(100);
    stepVolume(-5);
    expect(store.get().volume).toBe(95);
    setVolume(NaN);
    expect(store.get().volume).toBe(0);
    toggleMute();
    expect(store.get().muted).toBe(true);
  });

  /** A tiny WirePlumber. */
  function fakeWpctl() {
    const sink = { volume: 0.4, muted: false };
    const os = fakeIO(['wpctl', 'pactl'], async (command) => {
      await Bun.sleep(5);
      const [, verb, , value] = command.split(' ');
      if (verb === 'get-volume') return `Volume: ${sink.volume.toFixed(2)}${sink.muted ? ' [MUTED]' : ''}`;
      if (verb === 'inspect') return '  * node.description = "Studio Monitors"\n  * node.name = "alsa_out"';
      if (verb === 'set-volume') sink.volume = Number(value);
      if (verb === 'set-mute') sink.muted = value === '1';
      return '';
    });
    return { ...os, sink };
  }

  test('reads, writes and follows external changes without polling', async () => {
    const { io, sink, ran, emit } = fakeWpctl();
    const audio = createAudioService({ mode: 'native', io });
    const unsubscribe = audio.store.subscribe(() => {});
    await until(() => !audio.store.get().isMock, 'first read');
    expect(audio.store.get()).toMatchObject({ volume: 40, sinkName: 'Studio Monitors' });

    for (let volume = 41; volume <= 60; volume++) audio.setVolume(volume); // slider drag
    expect(audio.store.get().volume).toBe(60);
    await until(() => sink.volume === 0.6, 'write');
    expect(ran.filter((command) => command.includes('set-volume')).length).toBeLessThanOrEqual(2);
    audio.toggleMute();
    await until(() => sink.muted, 'mute');

    await Bun.sleep(100);
    const idle = ran.length;
    await Bun.sleep(60);
    expect(ran.length).toBe(idle);

    sink.volume = 0.1;
    emit("Event 'change' on sink #56");
    await until(() => audio.store.get().volume === 10, 'external change');
    unsubscribe();
    audio.dispose();
  });

  test('acts on the real volume even when nobody is subscribed', async () => {
    const { io, sink } = fakeWpctl();
    const audio = createAudioService({ mode: 'native', io });
    audio.stepVolume(5);
    await until(() => sink.volume === 0.45, 'first step');
    await Bun.sleep(50);
    sink.volume = 0.2;
    audio.stepVolume(5);
    await until(() => sink.volume === 0.25, 'second step');
  });

  test('falls back to pactl, and treats a dummy sink as none', async () => {
    let defaultSink = 'alsa_out';
    const { io, emit } = fakeIO(['pactl'], (command) =>
      command.includes('get-sink-volume') ? 'Volume: x / 33% /' : command.includes('mute') ? 'Mute: yes' : defaultSink,
    );
    const audio = createAudioService({ mode: 'native', io });
    const unsubscribe = audio.store.subscribe(() => {});
    await until(() => audio.store.get().volume === 33, 'pactl read');
    expect(audio.store.get()).toEqual({ volume: 33, muted: true, sinkName: 'alsa_out', isMock: false });
    defaultSink = 'auto_null';
    emit("Event 'change' on server #0");
    await until(() => audio.store.get().isMock, 'fallback');
    audio.setVolume(5);
    expect(audio.store.get().volume).toBe(5);
    unsubscribe();
    audio.dispose();
  });
});

describe('mpris', () => {
  test('demo playlist plays, pauses, skips and seeks', async () => {
    const player = createMprisService({ mode: 'mock', tickMs: 10 });
    const state = player.store.get;
    expect(state()).toMatchObject({ title: DEMO_PLAYLIST[0]!.title, status: 'Playing', isMock: true });
    const unsubscribe = player.store.subscribe(() => {});
    const before = state().positionSec;
    await until(() => state().positionSec > before, 'ticking');

    player.playPause();
    await until(() => state().status === 'Paused', 'pause');
    const paused = state().positionSec;
    await Bun.sleep(40);
    expect(state().positionSec).toBe(paused);

    player.next();
    expect(state()).toMatchObject({ title: DEMO_PLAYLIST[1]!.title, positionSec: 0 });
    player.previous();
    expect(state().title).toBe(DEMO_PLAYLIST[0]!.title);
    player.previous();
    expect(state().title).toBe(DEMO_PLAYLIST[2]!.title);
    player.seek(100);
    expect(state().positionSec).toBe(100);
    player.previous(); // deep into a track: restart it
    expect(state()).toMatchObject({ title: DEMO_PLAYLIST[2]!.title, positionSec: 0 });

    player.seek(1e9);
    player.playPause();
    await until(() => state().title === DEMO_PLAYLIST[0]!.title, 'auto-advance');
    unsubscribe();
    player.dispose();
  });

  const NAME = 'org.mpris.MediaPlayer2.firefox.instance_1_2';
  const properties = (title: string, status: string, trackId = '/track/1') =>
    JSON.stringify({
      type: 'a{sv}',
      data: [
        {
          PlaybackStatus: { type: 's', data: status },
          Position: { type: 'x', data: 10_500_000 },
          Metadata: {
            type: 'a{sv}',
            data: {
              'mpris:trackid': { type: 'o', data: trackId },
              'xesam:title': { type: 's', data: title },
              'xesam:artist': { type: 'as', data: ['A', 'B'] },
              'mpris:length': { type: 'x', data: 200_000_000 },
            },
          },
        },
      ],
    });

  test('parsers', () => {
    expect(parseBusctlPlayer(NAME, properties('Song', 'Playing'))!.state).toEqual({
      title: 'Song',
      artist: 'A, B',
      album: '',
      artUrl: '',
      status: 'Playing',
      positionSec: 10.5,
      lengthSec: 200,
      playerName: 'firefox',
      isMock: false,
    });
    expect(parseBusctlPlayer(NAME, '{"type":"a{sv}","data":[{}]}')!.state).toMatchObject({ title: '', status: 'Stopped' });
    expect(parseBusctlPlayer(NAME, 'not json')).toBeNull();
    expect(parsePlayerctl('mpv\x1fPaused\x1fT\x1fA\x1f\x1f\x1f1500000\x1f3000000\n')!.state).toMatchObject({
      title: 'T', status: 'Paused', positionSec: 1.5, lengthSec: 3, playerName: 'mpv',
    });
    expect(parsePlayerctl('No players found')).toBeNull();
  });

  test('prefers the playing player, controls it, and returns to the demo', async () => {
    let names = [NAME, 'org.mpris.MediaPlayer2.mpv', 'org.mpris.MediaPlayer2.playerctld', ':1.5'];
    const { io, ran, emit } = fakeIO(['busctl'], (command) => {
      if (command.endsWith('ListNames')) return JSON.stringify({ type: 'as', data: [names] });
      if (command.includes('GetAll')) return command.includes('mpv') ? properties('Live', 'Playing') : properties('Idle', 'Paused');
      return '{}';
    });
    const player = createMprisService({ mode: 'native', io });
    const unsubscribe = player.store.subscribe(() => {});
    await until(() => !player.store.get().isMock, 'live player');
    expect(player.store.get()).toMatchObject({ title: 'Live', playerName: 'mpv' });
    expect(ran.some((command) => command.includes('playerctld'))).toBe(false);

    player.playPause();
    player.seek(30);
    await until(() => ran.some((command) => command.endsWith('SetPosition ox /track/1 30000000')), 'seek');
    expect(ran.some((command) => command.endsWith('org.mpris.MediaPlayer2.mpv /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player PlayPause'))).toBe(true);

    names = [];
    emit('NameOwnerChanged');
    await until(() => player.store.get().isMock, 'demo again');
    player.next();
    await until(() => player.store.get().title === DEMO_PLAYLIST[1]!.title, 'demo control');
    unsubscribe();
    player.dispose();
  });
});

describe('clock', () => {
  test('formats', () => {
    expect(formatClock(new Date(2026, 11, 10, 4, 5, 9))).toMatchObject({
      time: '04:05:09', timeShort: '04:05', date: 'Dec 10', weekday: 'Thursday', seconds: 9,
    });
  });

  test('finds the next boundary', () => {
    expect(msUntilNextTick(10_250, 1000)).toBe(750);
    expect(msUntilNextTick(10_000, 1000)).toBe(1000);
  });

  test('ticks on the boundary, once each', async () => {
    const clock = createClockService({ intervalMs: 100 });
    const ticks: number[] = [];
    const unsubscribe = clock.store.subscribe(() => ticks.push(clock.store.get().now.getTime()));
    await Bun.sleep(460);
    unsubscribe();
    clock.dispose();
    const boundaries = ticks.map((time) => Math.floor(time / 100));
    expect(new Set(boundaries.slice(1)).size).toBe(boundaries.length - 1);
    expect(boundaries.length).toBeGreaterThanOrEqual(4);
    for (const time of ticks.slice(1)) expect(time % 100).toBeLessThan(60);
  });
});

describe('battery', () => {
  const read = () => createBatteryService({ root: dir, io: { ...nativeIO, which: () => false } }).store.get();

  test('invents nothing when absent, except in mock mode', () => {
    expect(read()).toEqual({ percentage: 0, status: 'Unknown', isPresent: false, isMock: false });
    expect(createBatteryService({ mode: 'mock' }).store.get()).toEqual({ percentage: 87, status: 'Charging', isPresent: true, isMock: true });
  });

  test('reads sysfs, averaging multiple batteries', () => {
    write('AC/online', '1');
    write('BAT0/capacity', '40\n');
    write('BAT0/status', 'Not charging\n');
    expect(read()).toEqual({ percentage: 40, status: 'Not charging', isPresent: true, isMock: false });
    write('BAT1/capacity', '61');
    write('BAT1/status', 'Discharging');
    expect(read()).toMatchObject({ percentage: 51, status: 'Discharging' });
  });
});

describe('network', () => {
  const create = (io = nativeIO) => createNetworkService({ root: dir, io });

  test('parsers', () => {
    expect(parseNmcliWifi('no:90:Other\nyes:64:Caf\\:e 5G\n')).toEqual({ ssid: 'Caf:e 5G', strength: 64 });
    expect(parseNmcliWifi('no:90:Other')).toBeNull();
    expect(parseProcWireless('Inter-| sta-|\n wlan0: 0000   35.  -75.', 'wlan0')).toBe(50);
  });

  test('reads sysfs', () => {
    write('lo/operstate', 'unknown');
    write('docker0/operstate', 'up');
    write('eth0/operstate', 'down');
    expect(create().store.get()).toMatchObject({ connected: false, type: 'disconnected', isMock: false });
    write('eth0/operstate', 'up');
    expect(create().store.get()).toMatchObject({ connected: true, type: 'ethernet', interfaceName: 'eth0', strength: 100 });
  });

  test('adds Wi-Fi details from nmcli', async () => {
    write('wlan0/operstate', 'up');
    write('wlan0/wireless/x', '');
    const { io } = fakeIO(['nmcli', 'ip'], () => 'yes:77:Home\n');
    const network = create(io);
    const unsubscribe = network.store.subscribe(() => {});
    await until(() => network.store.get().ssid === 'Home', 'ssid');
    expect(network.store.get()).toMatchObject({ type: 'wifi', strength: 77 });
    unsubscribe();
    network.dispose();
  });

  test('mock is connected', () => {
    expect(createNetworkService({ mode: 'mock' }).store.get()).toMatchObject({ connected: true, type: 'wifi', isMock: true });
  });
});

describe('system stats', () => {
  test('parsers', () => {
    const before = parseCpuTimes('cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1 2')!;
    expect(before).toEqual({ busy: 200, total: 1000 });
    expect(cpuPercent(before, { busy: 225, total: 1100 })).toBe(25);
    expect(cpuPercent(before, before)).toBe(0);
    expect(parseMemInfo('MemTotal: 1000 kB\nMemFree: 1 kB\nMemAvailable: 250 kB')).toEqual({
      ramPercent: 75, ramUsedBytes: 750 * 1024, ramTotalBytes: 1000 * 1024,
    });
    expect(parseMemInfo('')).toBeNull();
  });

  test.each(['native', 'mock'] as const)('%s values are in range', (mode) => {
    const stats = createSystemStatsService({ mode }).store.get();
    expect(stats.isMock).toBe(mode === 'mock');
    for (const value of [stats.cpuPercent, stats.ramPercent]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });
});

describe('apps', () => {
  const entry = (lines: string) => `[Desktop Entry]\nType=Application\n${lines}\n`;

  test('parses desktop entries', () => {
    const content =
      entry('Name=Fire\\sFox\nName[de]=Feuer\nGenericName=Web Browser\nExec=firefox --name "a b" %u\nIcon=ff\nKeywords=web;www;\nTerminal=true') +
      '[Desktop Action new]\nName=New Window\nExec=other\n';
    expect(parseDesktopEntry('ff.desktop', content)).toEqual({
      id: 'ff.desktop', name: 'Fire Fox', genericName: 'Web Browser', comment: '', exec: 'firefox --name "a b"',
      icon: 'ff', categories: [], keywords: ['web', 'www'], terminal: true,
    });
    for (const extra of ['NoDisplay=true', 'Hidden=true', 'OnlyShowIn=GNOME;', 'NotShowIn=Hyprland;']) {
      expect(parseDesktopEntry('x', entry(`Name=X\nExec=x\n${extra}`), ['Hyprland'])).toBeNull();
    }
    expect(parseDesktopEntry('x', '[Desktop Entry]\nType=Link\nName=X\nExec=x')).toBeNull();
    expect(cleanExec('app --pct=50%% %F')).toBe('app --pct=50%');
  });

  test('scans directories, letting user entries shadow or hide system ones', () => {
    write('user/a.desktop', entry('Name=Alpha Mine\nExec=a'));
    write('user/b.desktop', entry('Name=B\nExec=b\nHidden=true'));
    write('sys/a.desktop', entry('Name=Alpha\nExec=a'));
    write('sys/b.desktop', entry('Name=B\nExec=b'));
    write('sys/c.desktop', entry('Name=aardvark\nExec=c'));
    write('sys/readme.txt', 'x');
    const names = scanApps(nativeIO, [join(dir, 'user'), join(dir, 'sys'), join(dir, 'missing')]).map(({ name }) => name);
    expect(names).toEqual(['aardvark', 'Alpha Mine']);
  });

  test('picks up newly installed apps', async () => {
    write('a.desktop', entry('Name=A\nExec=a'));
    const apps = createAppsService({ dirs: [dir] });
    const unsubscribe = apps.store.subscribe(() => {});
    write('b.desktop', entry('Name=B\nExec=b'));
    await until(() => apps.store.get().apps.length === 2, 'rescan');
    unsubscribe();
    apps.dispose();
  });

  test('falls back to curated apps', () => {
    for (const apps of [createAppsService({ mode: 'mock' }), createAppsService({ dirs: [dir] })]) {
      expect(apps.store.get()).toEqual({ apps: FALLBACK_APPS, isMock: true });
    }
  });

  const search = (query: string) => filterApps(FALLBACK_APPS, query).map(({ name }) => name);

  test('fuzzy search', () => {
    expect(search('  ')).toHaveLength(FALLBACK_APPS.length);
    expect(search('TERM')[0]).toBe('Terminal');
    expect(search('calc')).toEqual(['Calculator']);
    expect(search('sm')[0]).toBe('System Monitor'); // acronym
    expect(search('brwsr')).toEqual(['Browser']); // subsequence
    expect(search('firefox')).toEqual(['Browser']); // command
    expect(search('ide')[0]).toBe('Code'); // keyword
    expect(search('system mon')[0]).toBe('System Monitor');
    expect(search('se')[0]).toBe('Settings'); // name beats keyword
    expect(search('zzzz')).toEqual([]);
    expect(filterApps([{ ...FALLBACK_APPS[0]!, name: 'Éditeur' }], 'edit')).toHaveLength(1);
  });
});

// ── Hooks under a real React root ───────────────────────────────────────────

/** Mount into a renderer with no output, so effects and updates really run. */
function mount(element: ReactNode): { unmount(): void } {
  const require = createRequire(import.meta.url);
  const Reconciler = require('react-reconciler') as any;
  const noop = () => {};
  let priority = 0;
  const renderer = Reconciler({
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    isPrimaryRenderer: false,
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    noTimeout: -1,
    getRootHostContext: () => ({}),
    getChildHostContext: () => ({}),
    getPublicInstance: (instance: unknown) => instance,
    prepareForCommit: () => null,
    resetAfterCommit: noop,
    shouldSetTextContent: () => false,
    createInstance: () => ({}),
    createTextInstance: () => ({}),
    appendInitialChild: noop,
    finalizeInitialChildren: () => false,
    clearContainer: noop,
    detachDeletedInstance: noop,
    setCurrentUpdatePriority: (next: number) => void (priority = next),
    getCurrentUpdatePriority: () => priority,
    resolveUpdatePriority: () => priority || 32,
    trackSchedulerEvent: noop,
    resolveEventType: () => null,
    resolveEventTimeStamp: () => -1,
    shouldAttemptEagerTransition: () => false,
    maySuspendCommit: () => false,
    NotPendingTransition: null,
    HostTransitionContext: { $$typeof: Symbol.for('react.context'), _currentValue: null, _currentValue2: null },
  });
  const fail = (error: unknown) => console.error(error);
  const root = renderer.createContainer({}, 1, null, false, null, '', fail, fail, fail, null);
  const render = (next: ReactNode) => {
    renderer.updateContainerSync(next, root, null, null);
    renderer.flushSyncWork();
    renderer.flushPassiveEffects();
  };
  render(element);
  return { unmount: () => render(null) };
}

describe('hooks', () => {
  function useEverything() {
    return {
      mode: useServiceMode(),
      hyprland: useHyprlandWorkspaces(),
      window: useHyprlandActiveWindow(),
      audio: useAudio(),
      mpris: useMpris(),
      clock: useClock(),
      battery: useBattery(),
      network: useNetwork(),
      stats: useSystemStats(),
      apps: useApps(),
    };
  }
  type Everything = ReturnType<typeof useEverything>;

  function Probe({ onRender }: { onRender(value: Everything): void }) {
    const value = useEverything();
    useEffect(() => onRender(value));
    return null;
  }

  test('mock provider drives every hook, reactively and without render loops', async () => {
    let latest!: Everything;
    let renders = 0;
    const onRender = (value: Everything) => {
      latest = value;
      renders++;
    };
    const root = mount(createElement(ShellServicesProvider, { mode: 'mock' }, createElement(Probe, { onRender })));
    expect(latest.mode).toBe('mock');
    for (const part of [latest.hyprland, latest.audio, latest.mpris, latest.battery, latest.network, latest.stats, latest.apps]) {
      expect(part?.isMock).toBe(true);
    }
    expect(renders).toBeLessThan(5);

    const { hyprland, audio } = latest;
    void hyprland.switchWorkspace(2);
    await until(() => latest.hyprland.activeId === 2, 'workspace re-render');
    expect(latest.window.className).toBe('firefox');
    audio.setVolume(10);
    await until(() => latest.audio.volume === 10, 'audio re-render');
    expect(latest.audio.setVolume).toBe(audio.setVolume);
    root.unmount();
  });

  test('overrides replace one service and survive nesting', () => {
    const custom = createAudioService({ mode: 'mock' });
    custom.setVolume(3);
    let latest!: Everything;
    const root = mount(
      createElement(
        ShellServicesProvider,
        { mode: 'mock', services: { audio: custom } },
        createElement(ShellServicesProvider, {}, createElement(Probe, { onRender: (value) => void (latest = value) })),
      ),
    );
    expect(latest.mode).toBe('mock');
    expect(latest.audio.volume).toBe(3);
    root.unmount();
  });
});

test('the package bundles for the browser without Node or Bun imports', async () => {
  write('entry.ts', `export { useHyprlandWorkspaces } from ${JSON.stringify(join(import.meta.dir, 'hyprland.ts'))};` +
    `export { useAudio } from ${JSON.stringify(join(import.meta.dir, 'audio.ts'))};` +
    `export { useMpris } from ${JSON.stringify(join(import.meta.dir, 'mpris.ts'))};` +
    `export { useApps } from ${JSON.stringify(join(import.meta.dir, 'system.ts'))};`);
  const build = await Bun.build({ entrypoints: [join(dir, 'entry.ts')], target: 'browser', external: ['react'] });
  expect(build.success).toBe(true);
  const imports = new Bun.Transpiler({ loader: 'js' }).scanImports(await build.outputs[0]!.text());
  expect([...new Set(imports.map(({ path }) => path))]).toEqual(['react']);
});
