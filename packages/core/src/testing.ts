// A RenderBackend without a compositor, for tests.
import type { RGBA } from '@react-shell/style';
import { setTextMeasurer } from './nodes.ts';
import type {
  BackendEvent,
  BackendSurface,
  OutputInfo,
  PaintLayer,
  Rect,
  RenderBackend,
  SurfaceConfig,
  SurfacePaintContext,
} from './types.ts';

export type PaintCall = [op: string, ...args: any[]];

/** Records drawing calls. */
export function recordingContext(calls: PaintCall[] = []): SurfacePaintContext & { calls: PaintCall[] } {
  const ops = [
    'save', 'restore', 'translate', 'scale', 'rotate', 'pushOpacity', 'popOpacity', 'fillRect', 'fillGradient',
    'strokeRect', 'drawShadow', 'clipRect', 'drawText', 'fillPath', 'strokePath', 'drawLayer', 'drawImage',
  ] as const;
  const ctx: any = { calls };
  for (const op of ops) ctx[op] = (...args: any[]) => void calls.push([op, ...args]);
  ctx.layer = (previous: PaintLayer | null, width: number, height: number): PaintLayer => {
    if (previous?.width === width && previous.height === height) return previous;
    return { width, height, paint: (_areas, draw) => draw(recordingContext()), destroy() {} };
  };
  return ctx;
}

export class FakeSurface implements BackendSurface {
  size: { width: number; height: number } | null = null;
  layers = false;
  destroyed = false;
  /** One entry per painted frame. */
  frames: { damage: Rect[] | null; calls: PaintCall[] }[] = [];
  /** Frames shown by `fill`. */
  fills: RGBA[] = [];
  region: Rect[] = [];
  updates: SurfaceConfig[] = [];
  /** Simulates a compositor that holds every buffer. */
  busy = false;
  /** Whether one-color frames come as `fills` instead of `frames`. */
  canFill = false;

  constructor(
    readonly id: number,
    public config: SurfaceConfig,
  ) {}

  update(config: SurfaceConfig): void {
    this.config = config;
    this.updates.push(config);
  }
  paint(damage: Rect[] | null, draw: (ctx: SurfacePaintContext, damage: Rect[] | null) => void): boolean {
    if (this.busy) return false;
    const ctx = recordingContext();
    const area = this.frames.length === 0 ? null : damage;
    draw(ctx, area);
    this.frames.push({ damage: area, calls: ctx.calls });
    return true;
  }
  fill(color: RGBA): boolean | null {
    if (!this.canFill) return null;
    if (!this.busy) this.fills.push(color);
    return !this.busy;
  }
  setInputRegion(rects: Rect[]): void {
    this.region = rects;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

export class FakeBackend implements RenderBackend {
  surfaces: FakeSurface[] = [];
  cursor = 'default';
  destroyed = false;
  outputList: OutputInfo[] = [{ index: 0, name: 'FAKE-1', width: 1000, height: 600, scale: 1, refreshHz: 60 }];
  private onEvent: ((event: BackendEvent) => void) | null = null;

  createSurface(config: SurfaceConfig): FakeSurface {
    const surface = new FakeSurface(this.surfaces.length + 1, config);
    this.surfaces.push(surface);
    return surface;
  }
  listen(onEvent: (event: BackendEvent) => void): () => void {
    this.onEvent = onEvent;
    return () => {
      if (this.onEvent === onEvent) this.onEvent = null;
    };
  }
  /** Each character is half an em wide. */
  measureText: RenderBackend['measureText'] = (text, font) => ({
    width: text.length * font.size * 0.5,
    height: font.lineHeight || font.size * 1.2,
  });
  outputs(): OutputInfo[] {
    return this.outputList;
  }
  setCursor(cursor: string): void {
    this.cursor = cursor;
  }
  destroy(): void {
    this.destroyed = true;
    setTextMeasurer(null);
  }

  get live(): FakeSurface[] {
    return this.surfaces.filter((s) => !s.destroyed);
  }

  /** Delivers an event and lets the runtime react. */
  async send(event: BackendEvent): Promise<void> {
    this.onEvent?.(event);
    await settle();
  }

  /** Gives every unconfigured surface the size it asked for. */
  async configure(): Promise<void> {
    for (const surface of this.live) {
      const { width, height, margin } = surface.config;
      const size = {
        width: width || 1000 - margin.left - margin.right,
        height: height || 600 - margin.top - margin.bottom,
      };
      if (surface.size?.width === size.width && surface.size.height === size.height) continue;
      surface.size = size;
      await this.send({ type: 'configure', surfaceId: surface.id, ...size });
    }
  }

  /** Completes the frame on screen. */
  async vblank(): Promise<void> {
    for (const { id } of this.live) this.onEvent?.({ type: 'frame', surfaceId: id, time: 0 });
    await settle();
  }

  async move(surface: FakeSurface, x: number, y: number): Promise<void> {
    await this.send({ type: 'pointermove', surfaceId: surface.id, x, y });
  }
  async button(surface: FakeSurface, x: number, y: number, pressed: boolean): Promise<void> {
    await this.send({ type: 'pointerbutton', surfaceId: surface.id, x, y, button: 0, pressed });
  }
  async click(surface: FakeSurface, x: number, y: number): Promise<void> {
    await this.move(surface, x, y);
    await this.button(surface, x, y, true);
    await this.button(surface, x, y, false);
  }
  async key(surface: FakeSurface, key: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}): Promise<void> {
    await this.send({
      type: 'key', surfaceId: surface.id, pressed: true, repeat: false, key, keysym: 0,
      text: Array.from(key).length === 1 && !modifiers.ctrlKey ? key : '',
      ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...modifiers,
    });
  }
}

export function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
