// Keeps on-screen surfaces in sync with the React tree: layout, painting, input and animation frames.
import { getFrameClock, setFrameClock, type FrameCallback, type FrameClock } from '@react-shell/animation';
import type { ReactNode } from 'react';
import { addDamage, collectDamage } from './damage.ts';
import { InputDispatcher, inputRegion } from './input.ts';
import { collectSurfaces, computeSurfaceLayout, setImageMeasurer, setTextMeasurer, walkNodes, type ShellNode } from './nodes.ts';
import type { LayoutRect } from './types.ts';

const lastLayout = new WeakMap<ShellNode, string>();
/**
 * Calls `onLayout` on nodes whose surface-local rect changed in this layout pass.
 * Deferred to a microtask: handlers usually set state, which must not happen mid-draw.
 */
function reportLayouts(surface: ShellNode): void {
  const calls: Array<() => void> = [];
  walkNodes(surface, (node) => {
    const handler = node.props.onLayout as ((rect: LayoutRect) => void) | undefined;
    if (typeof handler !== 'function') return;
    const { x, y, width, height } = node.rect; // already surface-absolute
    const { width: exactWidth, height: exactHeight } = node.exactRect;
    const key = `${x},${y},${width},${height},${exactWidth},${exactHeight}`;
    if (lastLayout.get(node) === key) return;
    lastLayout.set(node, key);
    calls.push(() => handler({ x, y, width, height, exactWidth, exactHeight }));
  });
  if (calls.length > 0) queueMicrotask(() => { for (const call of calls) call(); });
}
import { getOutputs, setOutputs } from './outputs.ts';
import { paintSurface, solidColor } from './painter.ts';
import { createShellContainer, runDiscrete, type ShellContainer } from './reconciler.ts';
import type {
  BackendEvent,
  BackendSurface,
  Rect,
  RenderBackend,
  SurfaceAnchorSide,
  SurfaceConfig,
  SurfaceProps,
} from './types.ts';

/** Without frame events (screen off, nothing visible), animations advance at this pace. */
const STALLED_FRAME_MS = 100;
const RETRY_MS = 16;
const FALLBACK_OUTPUT = { width: 1920, height: 1080 };

export interface FrameStats {
  /** Buffers drawn, over all surfaces. */
  frames: number;
  animationTicks: number;
  layouts: number;
  layoutMs: number;
  paintMs: number;
  /** Damage bookkeeping and input regions. */
  otherMs: number;
  /** Frames that redrew only part of the surface. */
  partialFrames: number;
}

const newStats = (): FrameStats => ({
  frames: 0, animationTicks: 0, layouts: 0, layoutMs: 0, paintMs: 0, otherMs: 0, partialFrames: 0,
});

// ---------------------------------------------------------------- surface configuration

function anchorsOf(anchor: SurfaceProps['anchor']): Record<SurfaceAnchorSide, boolean> {
  const has = (side: SurfaceAnchorSide) => (Array.isArray(anchor) ? anchor.includes(side) : Boolean(anchor?.[side]));
  return { top: has('top'), bottom: has('bottom'), left: has('left'), right: has('right') };
}

function marginsOf(margin: SurfaceProps['margin']): Record<SurfaceAnchorSide, number> {
  if (typeof margin === 'number') return { top: margin, right: margin, bottom: margin, left: margin };
  return { top: margin?.top ?? 0, right: margin?.right ?? 0, bottom: margin?.bottom ?? 0, left: margin?.left ?? 0 };
}

/** Pixels, or decided by the compositor (between its anchors) or by the content. */
type Extent = number | 'stretch' | 'content';

/** How the props ask for a surface to be sized. */
export function surfaceExtents(
  node: ShellNode,
  output: { width: number; height: number },
): { width: Extent; height: Extent } {
  const props = node.props as SurfaceProps;
  const { width: styleWidth, height: styleHeight } = node.style;
  const anchor = anchorsOf(props.anchor);
  const zone = props.exclusiveZone ?? 0;

  const resolve = (value: number | '100%' | undefined, style: unknown, stretched: boolean, full: number): Extent => {
    if (typeof value === 'number') return Math.max(1, Math.round(value));
    if (stretched) return 'stretch';
    if (value === '100%') return full;
    if (typeof style === 'number') return Math.max(1, Math.round(style));
    return 'content';
  };
  let width = resolve(props.width, styleWidth, anchor.left && anchor.right, output.width);
  let height = resolve(props.height, styleHeight, anchor.top && anchor.bottom, output.height);
  // A bar that only gives its exclusive zone is that thick, as on the web.
  if (height === 'content' && width === 'stretch' && zone > 0) height = zone;
  if (width === 'content' && height === 'stretch' && zone > 0) width = zone;
  return { width, height };
}

// ---------------------------------------------------------------- one surface

interface SurfaceView {
  node: ShellNode;
  /** Identifies the same surface across hot reloads. */
  key: string;
  native: BackendSurface;
  config: SurfaceConfig;
  width: number;
  height: number;
  configured: boolean;
  /** A frame is on its way to the screen; don't draw until its `frame` event. */
  waiting: boolean;
  /** Areas to redraw. */
  damage: Rect[];
  region: string;
}

export interface KeptSurface {
  key: string;
  native: BackendSurface;
}

/** Properties a layer surface cannot change after creation. */
function identityOf(config: SurfaceConfig): string {
  const { layer, anchor, output, namespace } = config;
  return JSON.stringify([namespace, layer, anchor, output ?? null]);
}

class RuntimeClock implements FrameClock {
  private nextId = 1;
  private callbacks = new Map<number, FrameCallback>();

  constructor(private readonly onRequest: () => void) {}

  get wanted(): boolean {
    return this.callbacks.size > 0;
  }
  requestFrame(callback: FrameCallback): number {
    const id = this.nextId++;
    this.callbacks.set(id, callback);
    this.onRequest();
    return id;
  }
  cancelFrame(id: number): void {
    this.callbacks.delete(id);
  }
  now(): number {
    return performance.now();
  }
  tick(): void {
    const callbacks = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of callbacks) {
      try {
        callback(performance.now());
      } catch (error) {
        console.error('[react-shell] animation callback threw:', error);
      }
    }
  }
}

// ---------------------------------------------------------------- the runtime

export interface RuntimeOptions {
  strictMode?: boolean | undefined;
  /** Surfaces taken over from a previous runtime on the same backend. */
  keep?: KeptSurface[] | undefined;
  onDisconnect?: () => void;
}

export class ShellRuntime {
  readonly input = new InputDispatcher();
  readonly container: ShellContainer;
  private readonly views = new Map<ShellNode, SurfaceView>();
  private readonly clock: RuntimeClock;
  private readonly previousClock: FrameClock;
  private readonly stopListening: () => void;
  private keep: KeptSurface[];
  private stats = newStats();
  private cursor = 'default';
  private stopped = false;
  private statsTimer: ReturnType<typeof setInterval> | undefined;
  private cpuUsed = 0;
  /** With REACT_SHELL_TRACE=<file>, one entry per frame, written on exit. See docs/perf.md. */
  private trace: object[] | null = process.env.REACT_SHELL_TRACE ? [] : null;

  private syncNeeded = false;
  private flushQueued = false;
  private frameArrived = false;
  private lastTick = 0;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly backend: RenderBackend,
    private readonly options: RuntimeOptions = {},
  ) {
    this.keep = options.keep ?? [];
    setTextMeasurer(backend.measureText);
    setImageMeasurer(backend.measureImage ?? null);
    setOutputs(backend.outputs());

    this.previousClock = getFrameClock();
    this.clock = new RuntimeClock(() => this.queueFlush());
    setFrameClock(this.clock);

    this.container = createShellContainer({
      strictMode: options.strictMode,
      onCommit: () => {
        this.syncNeeded = true;
        this.queueFlush();
      },
      onInvalidate: () => this.queueFlush(),
    });
    this.container.root.onFocus = (node) => this.focus(node);
    this.stopListening = backend.listen((event) => this.handle(event));
    if (process.env.REACT_SHELL_STATS) this.statsTimer = setInterval(() => this.logStats(), 2000);
  }

  private logStats(): void {
    const s = this.takeStats();
    const per = (ms: number) => (s.frames ? (ms / s.frames).toFixed(2) : '-');
    const cpu = process.cpuUsage();
    const used = cpu.user + cpu.system;
    console.error(
      `[react-shell] ${(s.frames / 2).toFixed(1)} fps (${s.partialFrames}/${s.frames} partial), ${s.layouts} layouts, ` +
        `ms/frame: layout ${per(s.layoutMs)}, paint ${per(s.paintMs)}, other ${per(s.otherMs)}; ` +
        `cpu ${((used - this.cpuUsed) / 20_000).toFixed(1)}%, rss ${(process.memoryUsage.rss() / 2 ** 20).toFixed(0)} MiB`,
    );
    this.cpuUsed = used;
  }

  render(element: ReactNode): void {
    this.container.render(element);
    this.flush();
    // Whatever the new tree didn't take over is gone.
    for (const { native } of this.keep) native.destroy();
    this.keep = [];
  }

  /** Counters since the last call. */
  takeStats(): FrameStats {
    const stats = this.stats;
    this.stats = newStats();
    return stats;
  }

  /** Unmounts the tree and lets go of the surfaces without destroying them. */
  release(): KeptSurface[] {
    const kept = [...this.views.values()].map(({ key, native }) => ({ key, native }));
    this.views.clear();
    this.stop();
    return kept;
  }

  destroy(): void {
    if (this.stopped) return;
    for (const { native } of this.release()) native.destroy();
    for (const { native } of this.keep) native.destroy();
    this.backend.destroy();
  }

  private stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopListening();
    clearInterval(this.statsTimer);
    if (this.trace) {
      const { writeFileSync } = require('node:fs') as typeof import('node:fs');
      writeFileSync(process.env.REACT_SHELL_TRACE!, JSON.stringify(this.trace));
    }
    if (this.tickTimer) clearTimeout(this.tickTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.input.reset();
    this.container.unmount();
    if (getFrameClock() === this.clock) setFrameClock(this.previousClock);
  }

  // ------------------------------------------------------------ events

  private viewOf(surfaceId: number): SurfaceView | undefined {
    for (const view of this.views.values()) if (view.native.id === surfaceId) return view;
    return undefined;
  }

  private handle(event: BackendEvent): void {
    if (this.stopped) return;
    if (event.type === 'disconnected') {
      this.options.onDisconnect?.();
      return;
    }
    if (event.type === 'outputs') {
      const next = this.backend.outputs();
      runDiscrete(() => setOutputs(next));
      // Surfaces whose monitor vanished were closed; they may have a place again.
      this.syncNeeded = true;
      this.queueFlush();
      return;
    }

    const view = this.viewOf(event.surfaceId);
    if (!view) return;
    const { node } = view;
    switch (event.type) {
      case 'configure':
        view.configured = true;
        if (event.width !== view.width || event.height !== view.height) {
          view.width = event.width;
          view.height = event.height;
          node.needsLayout = true;
        }
        // Also sent for a new scale, which needs every pixel again.
        node.paintDirty = node.needsPaint = true;
        view.waiting = false;
        break;
      case 'frame':
        view.waiting = false;
        this.frameArrived = true;
        break;
      case 'closed':
        view.native.destroy();
        this.views.delete(node);
        break;
      case 'pointerenter':
      case 'pointermove':
        this.input.pointerMove(node, event.x, event.y);
        break;
      case 'pointerleave':
        this.input.pointerLeave(node);
        break;
      case 'pointerbutton':
        this.input.pointerButton(node, event);
        break;
      case 'scroll':
        this.input.scroll(node, event.deltaX, event.deltaY);
        break;
      case 'key':
        this.input.key(node, event);
        break;
      case 'keyboardenter':
      case 'keyboardleave':
        break;
    }
    this.updateCursor();
    // Handled after the rest of this batch of events.
    this.queueFlush();
  }

  private updateCursor(): void {
    if (this.input.cursor === this.cursor) return;
    this.cursor = this.input.cursor;
    this.backend.setCursor(this.cursor);
  }

  // ------------------------------------------------------------ frames

  /** See `fontsChanged`. */
  fontsChanged(): void {
    if (this.stopped) return;
    for (const view of this.views.values()) {
      walkNodes(view.node, (node) => {
        if (!node.textContent) return;
        node.remeasureText();
        if (node.qtTextDrawn !== undefined) node.qtTextGray = true;
        node.markDirty(false);
      });
    }
    this.queueFlush();
  }

  /** Moves the keyboard focus to a node of this shell, or nowhere. */
  focus(node: ShellNode | null): void {
    if (this.stopped || node?.disposed) return;
    runDiscrete(() => this.input.focus(node));
    this.queueFlush();
  }

  private queueFlush(): void {
    if (this.flushQueued || this.stopped) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  private flush(): void {
    if (this.stopped) return;
    if (this.clock.wanted) this.advanceClock();
    this.frameArrived = false;

    if (this.syncNeeded) {
      this.syncNeeded = false;
      this.syncSurfaces();
    }
    const draw = () => {
      for (const view of this.views.values()) this.draw(view);
    };
    if (this.backend.batch) this.backend.batch(draw);
    else draw();
    this.scheduleTick();
  }

  /**
   * Runs animation callbacks when a frame event arrived, or when animation starts
   * from rest and so there is no frame to wait for.
   */
  private advanceClock(force = false): void {
    const now = performance.now();
    const pending = [...this.views.values()].some((v) => v.waiting);
    const fromRest = !pending && now - this.lastTick > RETRY_MS - 2;
    if (!force && !this.frameArrived && !fromRest) return;
    this.lastTick = now;
    this.stats.animationTicks++;
    this.clock.tick();
  }

  private scheduleTick(): void {
    if (this.tickTimer) clearTimeout(this.tickTimer);
    this.tickTimer = null;
    if (!this.clock.wanted) return;
    const pending = [...this.views.values()].some((v) => v.waiting);
    this.tickTimer = setTimeout(() => {
      this.tickTimer = null;
      this.frameArrived = true;
      this.flush();
    }, pending ? STALLED_FRAME_MS : RETRY_MS);
  }

  /**
   * Layers are for motion: at rest, text that isn't at its natural size or on whole pixels looks
   * better drawn where it is. Returns whether that calls for another frame.
   */
  private settle(surface: ShellNode): boolean {
    if (surface.layers.size === 0 || this.clock.wanted) return false;
    let found = false;
    for (const node of surface.layers) {
      if (node.disposed || !node.layered) continue;
      node.settled = found = true;
      node.markDirty(false);
    }
    surface.layers.clear();
    return found;
  }

  private draw(view: SurfaceView): void {
    const { node } = view;
    if (!view.configured || view.waiting) return;
    if (!node.needsPaint && !node.needsLayout && !this.settle(node)) return;

    let laidOut = false;
    const begun = performance.now();
    if (node.needsLayout) {
      laidOut = true;
      const start = performance.now();
      this.layout(view);
      reportLayouts(node);
      this.stats.layouts++;
      this.stats.layoutMs += performance.now() - start;
    }

    let start = performance.now();
    node.needsPaint = false;
    for (const rect of collectDamage(node, view.native.layers)) addDamage(view.damage, rect);
    const { damage } = view;
    if (damage.length > 0) {
      const region = inputRegion(node);
      const regionKey = JSON.stringify(region);
      if (regionKey !== view.region) {
        view.region = regionKey;
        view.native.setInputRegion(region);
      }
    }
    this.stats.otherMs += performance.now() - start;

    if (damage.length > 0) {
      start = performance.now();
      const whole = damage.some(({ x, y, width, height }) => x <= 0 && y <= 0 && x + width >= view.width && y + height >= view.height);
      let drew = false;
      try {
        const color = view.native.fill && solidColor(node);
        drew = (color && view.native.fill?.(color)) ?? view.native.paint(whole ? null : damage, (ctx, areas) => {
          if (areas) this.stats.partialFrames++;
          paintSurface(ctx, node, areas);
        });
      } catch (error) {
        console.error('[react-shell] painting failed:', error);
        drew = true;
      }
      if (drew) {
        view.damage = [];
        view.waiting = true;
        this.stats.frames++;
        this.stats.paintMs += performance.now() - start;
        if (this.trace) {
          const cpu = process.cpuUsage();
          this.trace.push({
            t: performance.timeOrigin + performance.now(),
            surface: view.config.namespace,
            ms: performance.now() - begun,
            paintMs: performance.now() - start,
            layout: laidOut,
            damage: whole ? 'all' : damage.map(({ x, y, width, height }) => [x, y, width, height]),
            cpuMs: (cpu.user + cpu.system) / 1000,
          });
        }
      } else {
        node.needsPaint = true;
        this.retryTimer ??= setTimeout(() => {
          this.retryTimer = null;
          this.flush();
        }, RETRY_MS);
      }
    }

    if (laidOut) {
      // Things may have moved under a resting pointer.
      this.input.refreshHover();
      this.updateCursor();
    }
  }

  // ------------------------------------------------------------ surfaces

  private outputOf(node: ShellNode): { width: number; height: number } {
    const { output } = node.props as SurfaceProps;
    const outputs = getOutputs();
    return outputs.find((o) => o.name === output || o.index === output) ?? outputs[0] ?? FALLBACK_OUTPUT;
  }

  /** Lays out a surface at the size it has, or, along content-sized axes, the size it wants. */
  private layout(view: SurfaceView): void {
    const { node } = view;
    const extents = surfaceExtents(node, this.outputOf(node));
    const size = computeSurfaceLayout(
      node,
      extents.width === 'content' ? undefined : view.width,
      extents.height === 'content' ? undefined : view.height,
    );
    const width = extents.width === 'content' ? Math.max(1, Math.ceil(size.width)) : view.config.width;
    const height = extents.height === 'content' ? Math.max(1, Math.ceil(size.height)) : view.config.height;
    if (width !== view.config.width || height !== view.config.height) {
      view.config = { ...view.config, width, height };
      view.native.update(view.config);
    }
  }

  private configOf(node: ShellNode, previous: SurfaceConfig | undefined): SurfaceConfig {
    const props = node.props as SurfaceProps;
    const output = this.outputOf(node);
    const extents = surfaceExtents(node, output);
    let contentWidth = previous?.width || 1;
    let contentHeight = previous?.height || 1;
    if (!previous && (extents.width === 'content' || extents.height === 'content')) {
      const margin = marginsOf(props.margin);
      const known = (extent: Extent, full: number) => (extent === 'content' ? undefined : extent === 'stretch' ? full : extent);
      const size = computeSurfaceLayout(
        node,
        known(extents.width, output.width - margin.left - margin.right),
        known(extents.height, output.height - margin.top - margin.bottom),
      );
      node.needsLayout = true;
      contentWidth = Math.max(1, Math.ceil(size.width));
      contentHeight = Math.max(1, Math.ceil(size.height));
    }
    const pixels = (extent: Extent, content: number) => (extent === 'content' ? content : extent === 'stretch' ? 0 : extent);
    return {
      namespace: props.namespace ?? (props.id ? `react-shell-${props.id}` : 'react-shell'),
      layer: props.layer ?? 'top',
      anchor: anchorsOf(props.anchor),
      width: pixels(extents.width, contentWidth),
      height: pixels(extents.height, contentHeight),
      exclusiveZone: Math.round(props.exclusiveZone ?? 0),
      margin: marginsOf(props.margin),
      keyboardInteractivity: props.keyboardInteractivity ?? 'none',
      renderScale: props.renderScale ?? 0,
      output: props.output,
    };
  }

  private hasOutput(output: string | number | undefined): boolean {
    const outputs = getOutputs();
    if (output === undefined) return outputs.length > 0;
    return outputs.some((o) => o.name === output || o.index === output);
  }

  /** Creates, updates and destroys native surfaces to match the tree. */
  private syncSurfaces(): void {
    const wanted = collectSurfaces(this.container.root).filter(
      (node) => node.props.visible !== false && this.hasOutput(node.props.output),
    );
    for (const [node, view] of this.views) {
      if (wanted.includes(node)) continue;
      view.native.destroy();
      this.views.delete(node);
      this.input.surfaceGone(node);
    }

    const seen = new Map<string, number>();
    for (const node of wanted) {
      let view = this.views.get(node);
      const config = this.configOf(node, view?.config);
      const identity = identityOf(config);
      const ordinal = seen.get(identity) ?? 0;
      seen.set(identity, ordinal + 1);
      const key = `${identity}#${ordinal}`;

      if (view && identityOf(view.config) !== identity) {
        view.native.destroy();
        this.views.delete(node);
        this.input.surfaceGone(node);
        view = undefined;
      }
      if (view) {
        view.key = key;
        if (JSON.stringify(config) !== JSON.stringify(view.config)) {
          view.config = config;
          view.native.update(config);
          node.needsLayout = true;
        }
      } else {
        this.createView(node, key, config);
      }
    }
    this.input.sync(this.container.root);
    this.updateCursor();
  }

  private createView(node: ShellNode, key: string, config: SurfaceConfig): void {
    const keptIndex = this.keep.findIndex((k) => k.key === key);
    const kept = keptIndex >= 0 ? this.keep.splice(keptIndex, 1)[0] : undefined;
    let native: BackendSurface;
    try {
      native = kept?.native ?? this.backend.createSurface(config);
      kept?.native.update(config);
    } catch (error) {
      console.error(`[react-shell] cannot create surface "${config.namespace}":`, error);
      return;
    }
    const size = kept ? native.size : null;
    node.needsLayout = node.needsPaint = node.paintDirty = true;
    this.views.set(node, {
      node,
      key,
      native,
      config,
      width: size?.width ?? 0,
      height: size?.height ?? 0,
      configured: size !== null,
      waiting: false,
      damage: [],
      region: '',
    });
  }
}

// ---------------------------------------------------------------- renderShell

export interface RenderShellOptions {
  /** Wayland display name. Default $WAYLAND_DISPLAY. */
  display?: string;
  strictMode?: boolean;
  /** Exit on SIGINT, SIGTERM and SIGHUP after removing the surfaces. Default true. */
  handleSignals?: boolean;
  /**
   * Hot reloading happens whenever the process runs under `bun --hot`. This only
   * makes a missing `--hot` a warning.
   */
  hotReload?: boolean;
  /** The connection to the compositor was lost. Default: exit with status 1. */
  onDisconnect?: () => void;
  /** For tests. */
  backend?: RenderBackend;
}

export interface ShellHandle {
  /** Replaces the root element, keeping the state of what stays mounted. */
  update(element: ReactNode): void;
  /** Counters since the last call. */
  takeStats(): FrameStats;
  /**
   * Moves the keyboard focus to a scene node (see `@react-shell/core/scene`), or with null to none.
   * That doesn't give its surface the keyboard, which only the compositor can.
   */
  focus(node: ShellNode | null): void;
  /** Unmounts everything and disconnects. */
  destroy(): void;
}

interface GlobalState {
  runtime: ShellRuntime | null;
  onSignal: ((signal: NodeJS.Signals) => void) | null;
}

// On globalThis, so that it survives `bun --hot` re-evaluating this module.
const GLOBAL_KEY = Symbol.for('@react-shell/core');
const globals = ((globalThis as any)[GLOBAL_KEY] ??= { runtime: null, onSignal: null }) as GlobalState;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

function installSignalHandlers(): void {
  if (globals.onSignal) return;
  globals.onSignal = (signal) => {
    globals.runtime?.destroy();
    globals.runtime = null;
    // The app's own handlers, if any, decide how to exit.
    if (process.listenerCount(signal) <= 1) process.exit(0);
  };
  for (const signal of SIGNALS) process.on(signal, globals.onSignal);
}

function removeSignalHandlers(): void {
  if (!globals.onSignal) return;
  for (const signal of SIGNALS) process.off(signal, globals.onSignal);
  globals.onSignal = null;
}

/**
 * Renders a shell to Wayland layer-shell surfaces. There is one shell per
 * process: a second call (as when `bun --hot` reloads) replaces the tree but
 * keeps the surfaces both have, so nothing flickers.
 */
/**
 * The set of fonts changed (e.g. an app font registered after start): text is measured
 * again. As in Qt Quick, whose Text items lay out again then, text already drawn is
 * drawn gray from now on under REACT_SHELL_TEXT_AA=qt (see the painter).
 */
export function fontsChanged(): void {
  globals.runtime?.fontsChanged();
}

export function renderShell(element: ReactNode, options: RenderShellOptions = {}): ShellHandle {
  const previous = globals.runtime;
  let keep: KeptSurface[] | undefined;
  let backend = options.backend;
  if (previous) {
    keep = previous.release();
    backend ??= previous.backend;
    if (backend !== previous.backend) {
      for (const { native } of keep) native.destroy();
      previous.backend.destroy();
      keep = undefined;
    }
  } else if (options.hotReload && !process.execArgv.includes('--hot')) {
    console.warn('[react-shell] hot reload needs `bun --hot`');
  }

  if (!backend) {
    // Loaded on use: importing the components alone must not need the C library.
    const { connectWayland } = require('./wayland.ts') as typeof import('./wayland.ts');
    backend = connectWayland(options.display);
  }

  const runtime = new ShellRuntime(backend, {
    keep,
    strictMode: options.strictMode,
    onDisconnect:
      options.onDisconnect ??
      (() => {
        console.error('[react-shell] lost the connection to the compositor');
        process.exit(1);
      }),
  });
  globals.runtime = runtime;
  if (options.handleSignals ?? true) installSignalHandlers();
  else removeSignalHandlers();
  runtime.render(element);

  return {
    update: (next) => runtime.render(next),
    takeStats: () => runtime.takeStats(),
    focus: (node) => runtime.focus(node),
    destroy() {
      runtime.destroy();
      if (globals.runtime !== runtime) return;
      globals.runtime = null;
      removeSignalHandlers();
    },
  };
}
