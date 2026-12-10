import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  computeCpuPercent,
  formatPerfMarkdown,
  MetricsCollector,
  readProcessMetrics,
  type BenchmarkReportEntry,
} from './metrics.ts';

export const DEFAULT_ARTIFACT_REPORT_PATH = '/home/duck/code/react-shell/artifacts/perf-report.json';
const PACKAGES_DIR = resolve(import.meta.dir, '../..');

export interface BenchCliOptions {
  jsonPath?: string;
  liveHyprland: boolean;
  idleDurationMs?: number;
}

export interface BenchSuiteReport {
  timestamp: string;
  platform: string;
  arch: string;
  runtime: string;
  liveHyprland: boolean;
  availablePackages: Record<string, boolean>;
  packageNotes: Record<string, string>;
  entries: BenchmarkReportEntry[];
  markdown: string;
}

interface PackageLoadResult<T = Record<string, unknown>> {
  mod: T | null;
  error?: string;
}

async function loadWorkspacePackage<T = Record<string, unknown>>(
  packageName: string,
): Promise<PackageLoadResult<T>> {
  try {
    const mod = (await import(packageName)) as T;
    return { mod };
  } catch (primaryErr) {
    const shortName = packageName.replace(/^@react-shell\//, '');
    const entryPath = resolve(PACKAGES_DIR, shortName, 'src/index.ts');
    if (existsSync(entryPath)) {
      try {
        const mod = (await import(entryPath)) as T;
        return { mod };
      } catch (fallbackErr) {
        return {
          mod: null,
          error: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
        };
      }
    }
    return {
      mod: null,
      error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
    };
  }
}

export function parseBenchArgs(argv: readonly string[]): BenchCliOptions {
  let jsonPath: string | undefined;
  let liveHyprland = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--live-hyprland') {
      liveHyprland = true;
    } else if (arg === '--json') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        jsonPath = resolve(next);
        i++;
      } else {
        jsonPath = DEFAULT_ARTIFACT_REPORT_PATH;
      }
    } else if (arg.startsWith('--json=')) {
      const raw = arg.slice('--json='.length).trim();
      jsonPath = raw ? resolve(raw) : DEFAULT_ARTIFACT_REPORT_PATH;
    }
  }

  return { jsonPath, liveHyprland };
}

const REALISTIC_BAR_CLASSES = [
  'flex flex-row items-center justify-between w-[1920px] h-[52px] px-3 py-1.5 bg-transparent',
  'flex flex-row items-center gap-1.5 px-3 h-10 rounded-2xl bg-zinc-900/80 border border-white/10 shadow-lg backdrop-blur-xl',
  'flex flex-row items-center justify-center w-7 h-[26px] rounded-xl bg-indigo-500/90 text-white text-xs font-semibold shadow-sm',
  'flex flex-row items-center justify-center w-7 h-[26px] rounded-xl bg-white/10 text-zinc-300 text-xs font-medium',
  'flex flex-row items-center gap-2 px-3.5 h-10 rounded-full bg-zinc-950/85 border border-white/15 shadow-xl',
  'text-sm font-semibold text-zinc-100 tracking-tight truncate',
  'flex flex-row items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300',
  'w-14 h-1.5 rounded-full bg-white/15 overflow-hidden',
  'h-full w-3/4 rounded-full bg-gradient-to-r from-sky-400 via-indigo-400 to-purple-400',
  'flex flex-row items-center justify-center w-6 h-6 rounded-lg bg-rose-500/20 text-rose-300 cursor-pointer',
] as const;

function runStyleBenchmarks(styleMod: Record<string, unknown> | null, err?: string): BenchmarkReportEntry[] {
  const tw = styleMod?.tw as ((className?: string) => Record<string, unknown>) | undefined;
  if (typeof tw !== 'function') {
    const reason = err ? `@react-shell/style unavailable: ${err}` : '@react-shell/style missing tw()';
    return [
      new MetricsCollector('Style Parser (tw cold)', { unit: 'us' }).finish({
        status: 'skipped',
        notes: reason,
      }),
      new MetricsCollector('Style Parser (tw cached)', { unit: 'us' }).finish({
        status: 'skipped',
        notes: reason,
      }),
    ];
  }

  const TOTAL_OPS = 10_000;
  const BATCH_SIZE = 100;
  const BATCHES = TOTAL_OPS / BATCH_SIZE;

  // Pre-build unique strings outside the timed loop so each call misses the tw() cache.
  const coldInputs = Array.from({ length: TOTAL_OPS }, (_, i) => {
    const base = REALISTIC_BAR_CLASSES[i % REALISTIC_BAR_CLASSES.length]!;
    return `${base} min-w-[${40 + i}px]`;
  });

  // Warm JIT lightly without polluting coldInputs.
  for (let i = 0; i < 200; i++) {
    tw(`${REALISTIC_BAR_CLASSES[i % REALISTIC_BAR_CLASSES.length]!} max-w-[${900 + i}px]`);
  }

  let sink = 0;
  const coldCollector = new MetricsCollector('Style Parser (tw cold)', { unit: 'us' });
  coldCollector.start();
  for (let b = 0; b < BATCHES; b++) {
    const offset = b * BATCH_SIZE;
    const t0 = performance.now();
    for (let j = 0; j < BATCH_SIZE; j++) {
      const parsed = tw(coldInputs[offset + j]);
      if (parsed.display) sink++;
    }
    const elapsedMs = performance.now() - t0;
    coldCollector.record(elapsedMs / BATCH_SIZE);
  }
  const coldEntry = coldCollector.finish({
    opsPerSample: 1,
    throughputLabel: 'ops/s',
    details: { totalOps: TOTAL_OPS, batchSize: BATCH_SIZE, sink },
    notes: `${TOTAL_OPS.toLocaleString('en-US')} unique strings (${BATCHES}x${BATCH_SIZE})`,
  });

  // Pre-warm the cached strings.
  for (let i = 0; i < REALISTIC_BAR_CLASSES.length; i++) {
    tw(REALISTIC_BAR_CLASSES[i]);
  }

  const cachedCollector = new MetricsCollector('Style Parser (tw cached)', { unit: 'us' });
  cachedCollector.start();
  for (let b = 0; b < BATCHES; b++) {
    const t0 = performance.now();
    for (let j = 0; j < BATCH_SIZE; j++) {
      const parsed = tw(REALISTIC_BAR_CLASSES[(b * BATCH_SIZE + j) % REALISTIC_BAR_CLASSES.length]);
      if (parsed.display) sink++;
    }
    const elapsedMs = performance.now() - t0;
    cachedCollector.record(elapsedMs / BATCH_SIZE);
  }
  const cachedEntry = cachedCollector.finish({
    opsPerSample: 1,
    throughputLabel: 'ops/s',
    details: { totalOps: TOTAL_OPS, batchSize: BATCH_SIZE, sink },
    notes: `${TOTAL_OPS.toLocaleString('en-US')} cache hits (${BATCHES}x${BATCH_SIZE})`,
  });

  return [coldEntry, cachedEntry];
}

interface LayoutNodeLike {
  id: string;
  children: LayoutNodeLike[];
  applyStyle(style: Record<string, unknown>): void;
  setMeasureFunc(fn: unknown): void;
  markDirty(): void;
  appendChild(child: LayoutNodeLike): void;
  computeLayout(w: number, h: number): void;
  disposeRecursive(): void;
}

function countLayoutNodes(root: LayoutNodeLike): number {
  let count = 1;
  for (const child of root.children) {
    count += countLayoutNodes(child);
  }
  return count;
}

function runLayoutBenchmark(
  layoutMod: Record<string, unknown> | null,
  err?: string,
): BenchmarkReportEntry {
  const LayoutNodeCtor = layoutMod?.LayoutNode as (new (id: string) => LayoutNodeLike) | undefined;
  const defaultTextMeasure = layoutMod?.defaultTextMeasure as
    | ((text: string, fontSize: number, maxWidth: number) => { width: number; height: number })
    | undefined;

  if (typeof LayoutNodeCtor !== 'function') {
    return new MetricsCollector('Yoga Flexbox Layout (40-node bar)', { unit: 'ms' }).finish({
      status: 'skipped',
      notes: err ? `@react-shell/layout unavailable: ${err}` : '@react-shell/layout missing LayoutNode',
    });
  }

  const makeText = (id: string, sampleText: string, fontSize = 13) => {
    const node = new LayoutNodeCtor(id);
    node.applyStyle({ height: Math.ceil(fontSize * 1.35) });
    if (typeof defaultTextMeasure === 'function') {
      node.setMeasureFunc((maxW: number) => defaultTextMeasure(sampleText, fontSize, maxW));
    } else {
      node.applyStyle({ width: sampleText.length * fontSize * 0.55 });
    }
    return node;
  };

  // Build an exact 40-node floating-island top bar tree (1920x52).
  const bar = new LayoutNodeCtor('bar');
  bar.applyStyle({
    width: 1920,
    height: 52,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
  });

  // Left island (1 + 1 + 1 + 6 + 1 + 2 = 12 nodes)
  const leftIsland = new LayoutNodeCtor('left-island');
  leftIsland.applyStyle({
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    height: 40,
  });
  const launcherBtn = new LayoutNodeCtor('launcher-btn');
  launcherBtn.applyStyle({ width: 28, height: 28 });
  leftIsland.appendChild(launcherBtn);

  const workspaces = new LayoutNodeCtor('workspaces');
  workspaces.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 4 });
  const wsPills: LayoutNodeLike[] = [];
  for (let i = 1; i <= 6; i++) {
    const ws = new LayoutNodeCtor(`ws-${i}`);
    ws.applyStyle({ width: i === 1 ? 34 : 26, height: 26 });
    workspaces.appendChild(ws);
    wsPills.push(ws);
  }
  leftIsland.appendChild(workspaces);

  const activeWindow = new LayoutNodeCtor('active-window');
  activeWindow.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 });
  const appIcon = new LayoutNodeCtor('app-icon');
  appIcon.applyStyle({ width: 16, height: 16 });
  const appTitle = makeText('app-title', 'ghostty — nvim packages/perf/src/bench.ts', 13);
  activeWindow.appendChild(appIcon);
  activeWindow.appendChild(appTitle);
  leftIsland.appendChild(activeWindow);

  // Center island (1 + 2 + 1 + 3 = 7 nodes)
  const centerIsland = new LayoutNodeCtor('center-island');
  centerIsland.applyStyle({
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    height: 40,
  });
  const clockIcon = new LayoutNodeCtor('clock-icon');
  clockIcon.applyStyle({ width: 16, height: 16 });
  const clockText = makeText('clock-text', 'Thu Dec 10  23:08', 13);
  centerIsland.appendChild(clockIcon);
  centerIsland.appendChild(clockText);

  const mediaChip = new LayoutNodeCtor('media-chip');
  mediaChip.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 6 });
  const mediaArt = new LayoutNodeCtor('media-art');
  mediaArt.applyStyle({ width: 20, height: 20 });
  const mediaTitle = makeText('media-title', 'Boards of Canada — Roygbiv', 12);
  const mediaProgress = new LayoutNodeCtor('media-progress');
  mediaProgress.applyStyle({ width: 48, height: 4 });
  mediaChip.appendChild(mediaArt);
  mediaChip.appendChild(mediaTitle);
  mediaChip.appendChild(mediaProgress);
  centerIsland.appendChild(mediaChip);

  // Right island (1 + (1+3) + (1+2) + (1+2) + (1+2) + (1+3) + 1 + 1 = 20 nodes)
  const rightIsland = new LayoutNodeCtor('right-island');
  rightIsland.applyStyle({
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 40,
  });

  const audioPill = new LayoutNodeCtor('audio-pill');
  audioPill.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 6 });
  const audioIcon = new LayoutNodeCtor('audio-icon');
  audioIcon.applyStyle({ width: 16, height: 16 });
  const audioBar = new LayoutNodeCtor('audio-bar');
  audioBar.applyStyle({ width: 56, height: 6 });
  const audioLabel = makeText('audio-label', '72%', 12);
  audioPill.appendChild(audioIcon);
  audioPill.appendChild(audioBar);
  audioPill.appendChild(audioLabel);
  rightIsland.appendChild(audioPill);

  const netPill = new LayoutNodeCtor('net-pill');
  netPill.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 4 });
  const netIcon = new LayoutNodeCtor('net-icon');
  netIcon.applyStyle({ width: 16, height: 16 });
  const netLabel = makeText('net-label', 'Wi-Fi', 12);
  netPill.appendChild(netIcon);
  netPill.appendChild(netLabel);
  rightIsland.appendChild(netPill);

  const cpuPill = new LayoutNodeCtor('cpu-pill');
  cpuPill.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 4 });
  const cpuIcon = new LayoutNodeCtor('cpu-icon');
  cpuIcon.applyStyle({ width: 16, height: 16 });
  const cpuLabel = makeText('cpu-label', '12%', 12);
  cpuPill.appendChild(cpuIcon);
  cpuPill.appendChild(cpuLabel);
  rightIsland.appendChild(cpuPill);

  const batPill = new LayoutNodeCtor('bat-pill');
  batPill.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 4 });
  const batIcon = new LayoutNodeCtor('bat-icon');
  batIcon.applyStyle({ width: 16, height: 16 });
  const batLabel = makeText('bat-label', '94%', 12);
  batPill.appendChild(batIcon);
  batPill.appendChild(batLabel);
  rightIsland.appendChild(batPill);

  const tray = new LayoutNodeCtor('tray');
  tray.applyStyle({ flexDirection: 'row', alignItems: 'center', gap: 4 });
  for (let i = 1; i <= 3; i++) {
    const item = new LayoutNodeCtor(`tray-${i}`);
    item.applyStyle({ width: 18, height: 18 });
    tray.appendChild(item);
  }
  rightIsland.appendChild(tray);

  const notifBell = new LayoutNodeCtor('notif-bell');
  notifBell.applyStyle({ width: 24, height: 24 });
  const powerBtn = new LayoutNodeCtor('power-btn');
  powerBtn.applyStyle({ width: 24, height: 24 });
  rightIsland.appendChild(notifBell);
  rightIsland.appendChild(powerBtn);

  bar.appendChild(leftIsland);
  bar.appendChild(centerIsland);
  bar.appendChild(rightIsland);

  const nodeCount = countLayoutNodes(bar);

  // Warmup
  for (let i = 0; i < 25; i++) {
    appTitle.markDirty();
    bar.computeLayout(1920, 52);
  }

  const PASSES = 1000;
  const collector = new MetricsCollector(`Yoga Layout (${nodeCount}-node 1920x52 bar)`, { unit: 'ms' });
  collector.start();

  for (let i = 0; i < PASSES; i++) {
    // Mutate one leaf & dirty a measured text node so Yoga recomputes the tree every pass.
    wsPills[i % wsPills.length]!.applyStyle({ width: 26 + (i % 8) });
    appTitle.markDirty();
    collector.measure(() => {
      bar.computeLayout(1920, 52);
    });
  }

  const entry = collector.finish({
    throughputLabel: 'passes/s',
    details: { nodeCount, width: 1920, height: 52, passes: PASSES },
    notes: `${PASSES} passes, ${nodeCount} nodes (1920x52)`,
  });

  bar.disposeRecursive();
  return entry;
}

interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

function lerpRgba(a: RGBA, b: RGBA, t: number): RGBA {
  const clamped = Math.min(1, Math.max(0, t));
  return {
    r: a.r + (b.r - a.r) * clamped,
    g: a.g + (b.g - a.g) * clamped,
    b: a.b + (b.b - a.b) * clamped,
    a: a.a + (b.a - a.a) * clamped,
  };
}

function getActiveCount(clock: Record<string, unknown>): number | null {
  if (typeof clock.activeCount === 'number') return clock.activeCount;
  if (typeof clock.size === 'number') return clock.size;
  if (typeof clock.getActiveCount === 'function') {
    return (clock.getActiveCount as () => number)();
  }
  if (typeof clock.hasActive === 'function') {
    return (clock.hasActive as () => boolean)() ? 1 : 0;
  }
  if (typeof clock.isRunning === 'boolean') return clock.isRunning ? 1 : 0;
  return null;
}

function runAnimationBenchmark(
  animMod: Record<string, unknown> | null,
  styleMod: Record<string, unknown> | null,
  err?: string,
): { entry: BenchmarkReportEntry; clock?: Record<string, unknown> } {
  if (!animMod) {
    return {
      entry: new MetricsCollector('Animation Engine (FrameClock + 32 springs)', { unit: 'ms' }).finish({
        status: 'skipped',
        notes: err ? `@react-shell/animation unavailable: ${err}` : '@react-shell/animation unavailable',
      }),
    };
  }

  const FrameClockCtor = animMod.FrameClock as (new () => Record<string, unknown>) | undefined;
  const withSpring = animMod.withSpring as ((...args: unknown[]) => unknown) | undefined;

  if (typeof FrameClockCtor !== 'function' || typeof withSpring !== 'function') {
    return {
      entry: new MetricsCollector('Animation Engine (FrameClock + 32 springs)', { unit: 'ms' }).finish({
        status: 'skipped',
        notes: '@react-shell/animation missing FrameClock or withSpring export',
      }),
    };
  }

  const clock = new FrameClockCtor();
  const tickFn = (clock.tick ?? clock.step ?? clock.advance) as ((dtMs: number) => void) | undefined;
  if (typeof tickFn !== 'function') {
    return {
      entry: new MetricsCollector('Animation Engine (FrameClock + 32 springs)', { unit: 'ms' }).finish({
        status: 'skipped',
        notes: 'FrameClock instance missing tick()/step()/advance() method',
      }),
    };
  }

  const createSharedValue = (animMod.createSharedValue ?? animMod.sharedValue) as
    | ((initial: number, c?: unknown) => { value: number })
    | undefined;
  const interpolateColor = animMod.interpolateColor as
    | ((t: number, from: unknown, to: unknown) => unknown)
    | undefined;
  const parseColor = styleMod?.parseColor as ((input: string) => RGBA | null) | undefined;

  const SPRING_COUNT = 32;
  const TICKS = 1000;
  const DT_MS = 1000 / 120;

  const colorA: RGBA = parseColor?.('#1e1e2e') ?? { r: 0.118, g: 0.118, b: 0.18, a: 1 };
  const colorB: RGBA = parseColor?.('#6366f1') ?? { r: 0.388, g: 0.4, b: 0.945, a: 1 };

  // Attach 32 concurrent springs using whichever registration API @react-shell/animation exposes.
  const handles: Array<{ value: number }> = [];
  if (typeof createSharedValue === 'function') {
    for (let i = 0; i < SPRING_COUNT; i++) {
      const sv = createSharedValue(0, clock);
      sv.value = withSpring(100 + i * 4, { stiffness: 280, damping: 24, mass: 1 }) as number;
      handles.push(sv);
    }
  } else if (typeof clock.add === 'function' || typeof clock.schedule === 'function') {
    const addFn = (clock.add ?? clock.schedule) as (anim: unknown) => void;
    for (let i = 0; i < SPRING_COUNT; i++) {
      addFn.call(clock, withSpring(0, 100 + i * 4, { stiffness: 280, damping: 24, mass: 1 }));
    }
  } else {
    return {
      entry: new MetricsCollector('Animation Engine (FrameClock + 32 springs)', { unit: 'ms' }).finish({
        status: 'skipped',
        notes: 'Unable to bind 32 springs to FrameClock (no createSharedValue or clock.add)',
      }),
    };
  }

  const collector = new MetricsCollector('Animation Engine (120Hz, 32 springs)', { unit: 'ms' });
  collector.start();

  let colorSink = 0;
  for (let i = 0; i < TICKS; i++) {
    collector.measure(() => {
      tickFn.call(clock, DT_MS);
      for (let s = 0; s < SPRING_COUNT; s++) {
        const progress = handles[s] ? handles[s]!.value / (100 + s * 4) : (i + 1) / TICKS;
        if (typeof interpolateColor === 'function') {
          const out = interpolateColor(progress, colorA, colorB) as RGBA | string;
          if (typeof out === 'object' && out !== null) colorSink += out.r;
        } else {
          colorSink += lerpRgba(colorA, colorB, progress).r;
        }
      }
    });
  }

  // Ensure settled state reaches 0 active animations (1000 ticks at 120Hz = 8.33s simulated).
  let activeAfterTicks = getActiveCount(clock);
  if (activeAfterTicks !== null && activeAfterTicks > 0) {
    for (let extra = 0; extra < 600 && activeAfterTicks > 0; extra++) {
      tickFn.call(clock, DT_MS);
      activeAfterTicks = getActiveCount(clock) ?? 0;
    }
  }

  const settledOk = activeAfterTicks === null ? 'n/a' : activeAfterTicks === 0 ? '0 active' : `${activeAfterTicks} active`;
  const entry = collector.finish({
    throughputLabel: 'ticks/s',
    details: {
      ticks: TICKS,
      hz: 120,
      springs: SPRING_COUNT,
      activeAfterSettling: activeAfterTicks,
      colorSink,
    },
    notes: `${TICKS} ticks @ 120Hz, 32 springs + colors, settled: ${settledOk}`,
  });

  if (typeof clock.stop === 'function') {
    (clock.stop as () => void)();
  }

  return { entry, clock };
}

async function runNativeRenderBenchmark(
  nativeMod: Record<string, unknown> | null,
  liveHyprland: boolean,
  err?: string,
): Promise<BenchmarkReportEntry> {
  if (!nativeMod) {
    return new MetricsCollector('Cairo + Pango Render (1920x52)', { unit: 'ms' }).finish({
      status: 'skipped',
      notes: err ? `@react-shell/native unavailable: ${err}` : '@react-shell/native not built yet',
    });
  }

  const hasWayland = Boolean(process.env.WAYLAND_DISPLAY);
  const useLiveWayland = liveHyprland && hasWayland;

  const createOffscreen = (nativeMod.createOffscreenSurface ??
    nativeMod.createCairoSurface ??
    nativeMod.createSurface) as ((opts: Record<string, unknown>) => Record<string, unknown>) | undefined;

  if (typeof createOffscreen !== 'function') {
    return new MetricsCollector('Cairo + Pango Render (1920x52)', { unit: 'ms' }).finish({
      status: 'skipped',
      notes: '@react-shell/native loaded but missing surface factory export',
    });
  }

  const FRAMES = 240;
  let surface: Record<string, unknown> | null = null;
  try {
    surface = createOffscreen({
      width: 1920,
      height: 52,
      live: useLiveWayland,
      layer: 'top',
      anchor: ['top', 'left', 'right'],
    });
  } catch (createErr) {
    return new MetricsCollector('Cairo + Pango Render (1920x52)', { unit: 'ms' }).finish({
      status: 'skipped',
      notes: `Native surface init failed: ${createErr instanceof Error ? createErr.message : String(createErr)}`,
    });
  }

  const renderFrameFn = (surface?.renderFrame ??
    surface?.render ??
    nativeMod.renderFrame ??
    nativeMod.drawFrame) as ((...args: unknown[]) => void) | undefined;

  if (typeof renderFrameFn !== 'function') {
    if (typeof surface?.destroy === 'function') (surface.destroy as () => void)();
    return new MetricsCollector('Cairo + Pango Render (1920x52)', { unit: 'ms' }).finish({
      status: 'skipped',
      notes: '@react-shell/native surface missing renderFrame()/render()',
    });
  }

  const scene = {
    width: 1920,
    height: 52,
    islands: [
      { x: 12, y: 6, width: 420, height: 40, radius: 14, glass: true, workspaces: 6, activeWorkspace: 2 },
      { x: 780, y: 6, width: 360, height: 40, radius: 20, glass: true, label: 'Thu Dec 10  23:08' },
      { x: 1468, y: 6, width: 440, height: 40, radius: 14, glass: true, audioLevel: 0.72 },
    ],
  };

  const collector = new MetricsCollector(
    `Cairo + Pango Render (${useLiveWayland ? 'Wayland' : 'Offscreen'} 1920x52)`,
    { unit: 'ms' },
  );
  collector.start();

  for (let frame = 0; frame < FRAMES; frame++) {
    scene.islands[2]!.audioLevel = 0.25 + ((frame % 60) / 60) * 0.75;
    collector.measure(() => {
      renderFrameFn.call(surface, scene);
    });
  }

  const entry = collector.finish({
    throughputLabel: 'FPS',
    details: { frames: FRAMES, width: 1920, height: 52, mode: useLiveWayland ? 'wayland' : 'offscreen' },
    notes: `${FRAMES} frames (${useLiveWayland ? 'live Hyprland' : 'offscreen Cairo+Pango'})`,
  });

  if (typeof surface?.destroy === 'function') {
    (surface.destroy as () => void)();
  } else if (typeof surface?.dispose === 'function') {
    (surface.dispose as () => void)();
  }

  return entry;
}

async function runIdleOverheadCheck(durationMs = 1500): Promise<BenchmarkReportEntry> {
  // Settle any pending GC from preceding benchmarks before sampling the idle window.
  if (typeof Bun !== 'undefined' && typeof Bun.gc === 'function') {
    Bun.gc(true);
  }
  await Bun.sleep(50);

  const start = readProcessMetrics();
  await Bun.sleep(durationMs);
  const end = readProcessMetrics();

  const elapsedMs = end.timestampMs - start.timestampMs;
  const cpuPercent = computeCpuPercent(start, end);

  return {
    name: 'Idle Overhead Check (settled)',
    status: 'pass',
    unit: 'ms',
    stats: {
      count: 1,
      min: elapsedMs,
      max: elapsedMs,
      mean: elapsedMs,
      p50: elapsedMs,
      p95: elapsedMs,
      p99: elapsedMs,
      totalMs: elapsedMs,
      fps: 0,
    },
    opsPerSec: 0,
    cpuPercent,
    rssMb: end.rssMb,
    rssDeltaMb: end.rssMb - start.rssMb,
    details: {
      windowMs: elapsedMs,
      rssSource: end.source,
    },
    notes: `${(durationMs / 1000).toFixed(1)}s settled idle window (RSS delta ${(end.rssMb - start.rssMb).toFixed(2)} MB)`,
  };
}

export async function runBenchmarks(options: BenchCliOptions): Promise<BenchSuiteReport> {
  const [styleRes, layoutRes, animRes, nativeRes, coreRes] = await Promise.all([
    loadWorkspacePackage('@react-shell/style'),
    loadWorkspacePackage('@react-shell/layout'),
    loadWorkspacePackage('@react-shell/animation'),
    loadWorkspacePackage('@react-shell/native'),
    loadWorkspacePackage('@react-shell/core'),
  ]);

  const availablePackages = {
    style: styleRes.mod !== null,
    layout: layoutRes.mod !== null,
    animation: animRes.mod !== null,
    native: nativeRes.mod !== null,
    core: coreRes.mod !== null,
  };

  const packageNotes: Record<string, string> = {};
  if (styleRes.error) packageNotes.style = styleRes.error;
  if (layoutRes.error) packageNotes.layout = layoutRes.error;
  if (animRes.error) packageNotes.animation = animRes.error;
  if (nativeRes.error) packageNotes.native = nativeRes.error;
  if (coreRes.error) packageNotes.core = coreRes.error;

  const entries: BenchmarkReportEntry[] = [];
  entries.push(...runStyleBenchmarks(styleRes.mod, styleRes.error));
  entries.push(runLayoutBenchmark(layoutRes.mod, layoutRes.error));

  const animResult = runAnimationBenchmark(animRes.mod, styleRes.mod, animRes.error);
  entries.push(animResult.entry);

  entries.push(await runNativeRenderBenchmark(nativeRes.mod, options.liveHyprland, nativeRes.error));
  entries.push(await runIdleOverheadCheck(options.idleDurationMs ?? 1500));

  const runtime = typeof Bun !== 'undefined' ? `Bun ${Bun.version}` : `Node ${process.version}`;
  const markdown = formatPerfMarkdown(entries, {
    title: 'react-shell Performance Benchmark Report',
    metadata: {
      Runtime: runtime,
      Platform: `${process.platform}/${process.arch}`,
      Hyprland: options.liveHyprland && Boolean(process.env.WAYLAND_DISPLAY) ? 'live' : 'offscreen',
      Packages: Object.entries(availablePackages)
        .map(([k, ok]) => `${k}:${ok ? 'ok' : 'unavailable'}`)
        .join(', '),
    },
  });

  const report: BenchSuiteReport = {
    timestamp: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    runtime,
    liveHyprland: options.liveHyprland && Boolean(process.env.WAYLAND_DISPLAY),
    availablePackages,
    packageNotes,
    entries,
    markdown,
  };

  if (options.jsonPath) {
    mkdirSync(dirname(options.jsonPath), { recursive: true });
    writeFileSync(options.jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  return report;
}

if (import.meta.main) {
  const options = parseBenchArgs(Bun.argv.slice(2));
  const report = await runBenchmarks(options);
  console.log(report.markdown);
  if (options.jsonPath) {
    console.log(`\nJSON report written to ${options.jsonPath}`);
  }
}
