import { dispatchShortcut, setCaptureImpl, setSessionLockState, setShortcutImpl } from './screen.ts';
// The Wayland RenderBackend, on top of @react-shell/native.
import * as native from '@react-shell/native';
import type { DrawContext } from '@react-shell/native';
import type { LinearGradient, RGBA } from '@react-shell/style';
import type {
  BackendEvent,
  BackendSurface,
  FontSpec,
  MeasureText,
  OutputInfo,
  PaintLayer,
  PathCommand,
  Radii,
  Rect,
  RenderBackend,
  SurfaceConfig,
  SurfacePaintContext,
  TextLayoutOptions,
} from './types.ts';

function textStyle(font: FontSpec, options: TextLayoutOptions) {
  return {
    family: font.family,
    size: font.size,
    weight: font.weight,
    // The C side reads values up to 4 as multipliers.
    lineHeight: font.lineHeight > 4 ? font.lineHeight : 0,
    letterSpacing: font.letterSpacing,
    maxWidth: options.maxWidth ?? 0,
    maxLines: options.ellipsize ? options.maxLines || 1 : 0,
  };
}

const MEASURE_CACHE = 2000;
const measured = new Map<string, { width: number; height: number; exactWidth?: number; exactShift?: number }>();

export const measureNativeText: MeasureText = (text, font, options) => {
  const style = textStyle(font, options);
  const key = `${style.size}|${style.weight}|${style.lineHeight}|${style.letterSpacing}|${style.maxWidth}|${style.maxLines}|${style.family}|${text}`;
  let size = measured.get(key);
  if (!size) {
    size = native.measureTextExact(text, style);
    if (measured.size >= MEASURE_CACHE) measured.clear();
    measured.set(key, size);
  }
  return { ...size };
};

/** Adapts the native drawing calls to what the painter expects. */
export class NativePaintContext implements SurfacePaintContext {
  constructor(
    private readonly draw: DrawContext,
    /** Device pixels per logical pixel. */
    private readonly pixelScale: () => number = () => 1,
  ) {}

  layer(previous: PaintLayer | null, width: number, height: number): PaintLayer {
    const scale = this.pixelScale();
    if (previous instanceof NativeLayer && previous.matches(width, height, scale)) return previous;
    previous?.destroy();
    return new NativeLayer(width, height, scale);
  }
  drawLayer(layer: PaintLayer, x: number, y: number, alpha: number): void {
    this.draw.offscreen((layer as NativeLayer).surface, x, y, alpha);
  }

  save(): void {
    this.draw.save();
  }
  restore(): void {
    this.draw.restore();
  }
  translate(x: number, y: number): void {
    this.draw.translate(x, y);
  }
  scale(x: number, y: number): void {
    this.draw.scale(x, y);
  }
  rotate(radians: number): void {
    this.draw.rotate(radians);
  }
  pushOpacity(alpha: number): void {
    this.draw.pushOpacity(alpha);
  }
  popOpacity(): void {
    this.draw.popOpacity();
  }
  fillRect(r: Rect, radii: Radii, color: RGBA): void {
    this.draw.roundedRect(r.x, r.y, r.width, r.height, radii, color);
  }
  fillGradient(r: Rect, radii: Radii, gradient: LinearGradient): void {
    this.draw.linearGradient(r.x, r.y, r.width, r.height, radii, gradient.angleDeg, gradient.stops);
  }
  strokeRect(r: Rect, radii: Radii, width: number, color: RGBA): void {
    this.draw.strokeRoundedRect(r.x, r.y, r.width, r.height, radii, width, color);
  }
  drawShadow(r: Rect, radii: Radii, shadow: Parameters<SurfacePaintContext['drawShadow']>[2]): void {
    const { spread } = shadow;
    const radius = Math.max(...radii);
    this.draw.shadow(
      r.x - spread, r.y - spread, r.width + spread * 2, r.height + spread * 2,
      radius > 0 ? Math.max(0, radius + spread) : 0,
      shadow,
    );
  }
  clipRect(r: Rect, radii: Radii): void {
    this.draw.clipRoundedRect(r.x, r.y, r.width, r.height, radii);
  }
  drawText(text: string, x: number, y: number, height: number, font: FontSpec, color: RGBA, options: TextLayoutOptions): void {
    this.draw.text(text, x, y, color, {
      ...textStyle(font, options),
      align: options.align,
      ellipsize: options.ellipsize,
      maxHeight: height,
      ...(options.antialias ? { antialias: options.antialias } : {}),
    });
  }
  drawImage(src: string, r: Rect, radii: Radii, fit: 'contain' | 'cover' | 'fill'): void {
    this.draw.image(src, r.x, r.y, r.width, r.height, radii, fit);
  }
  fillPath(path: PathCommand[], color: RGBA): void {
    this.draw.fillPath(path, color);
  }
  strokePath(path: PathCommand[], width: number, color: RGBA): void {
    this.draw.strokePath(path, width, color);
  }
}

class NativeLayer implements PaintLayer {
  readonly surface: native.OffscreenSurface;
  private readonly context: NativePaintContext;

  constructor(
    readonly width: number,
    readonly height: number,
    scale: number,
  ) {
    this.surface = new native.OffscreenSurface(width, height, scale);
    this.context = new NativePaintContext(this.surface.draw, () => scale);
  }
  matches(width: number, height: number, scale: number): boolean {
    const { surface } = this;
    return surface.width === width && surface.height === height && surface.scale === scale;
  }
  paint(areas: Rect[] | null, draw: (ctx: SurfacePaintContext) => void): void {
    if (areas) this.surface.beginFrameDamage(areas);
    else this.surface.beginFrame();
    try {
      draw(this.context);
    } finally {
      this.surface.endFrame();
    }
  }
  destroy(): void {
    this.surface.destroy();
  }
}

function toNativeOptions(config: SurfaceConfig) {
  return {
    layer: config.layer,
    anchor: (['top', 'bottom', 'left', 'right'] as const).filter((side) => config.anchor[side]),
    width: config.width,
    height: config.height,
    exclusiveZone: config.exclusiveZone,
    margin: config.margin,
    keyboard: config.keyboardInteractivity === 'on_demand' ? ('on-demand' as const) : config.keyboardInteractivity,
  };
}

class WaylandSurface implements BackendSurface {
  readonly id: number;
  private readonly context: NativePaintContext;

  private renderScale = 0;

  constructor(private readonly surface: native.Surface, renderScale = 0) {
    this.id = surface.id;
    this.context = new NativePaintContext(surface.draw, () => surface.scale);
    this.setRenderScale(renderScale);
  }

  private setRenderScale(scale: number) {
    if (scale === this.renderScale) return;
    this.renderScale = scale;
    this.surface.setRenderScale(scale);
  }

  get size() {
    const { width, height, configured } = this.surface.size;
    return configured ? { width, height } : null;
  }

  update(config: SurfaceConfig): void {
    this.surface.updateConfig(toNativeOptions(config));
    this.setRenderScale(config.renderScale);
  }

  paint(damage: Rect[] | null, draw: (ctx: SurfacePaintContext, damage: Rect[] | null) => void): boolean {
    const started = damage ? this.surface.beginFrameDamage(damage) : this.surface.beginFrame() && 'full';
    if (!started) return false;
    try {
      draw(this.context, started === 'partial' ? damage : null);
    } finally {
      this.surface.endFrame(true);
    }
    return true;
  }

  readonly layers = true;

  fill(color: RGBA): boolean | null {
    return this.surface.fill(color);
  }

  setInputRegion(rects: Rect[]): void {
    this.surface.setInputRects(rects);
  }

  destroy(): void {
    this.surface.destroy();
  }
}

function translate(event: native.NativeEvent): BackendEvent {
  const { surfaceId } = event;
  switch (event.type) {
    case 'configure':
    case 'frame':
    case 'closed':
      return event;
    case 'pointer-enter':
      return { type: 'pointerenter', surfaceId, x: event.x, y: event.y };
    case 'pointer-leave':
      return { type: 'pointerleave', surfaceId };
    case 'pointer-motion':
      return { type: 'pointermove', surfaceId, x: event.x, y: event.y };
    case 'pointer-button':
      return { type: 'pointerbutton', surfaceId, x: event.x, y: event.y, button: event.button, pressed: event.pressed };
    case 'pointer-axis':
      return { type: 'scroll', surfaceId, deltaX: event.deltaX, deltaY: event.deltaY };
    case 'keyboard-enter':
      return { type: 'keyboardenter', surfaceId };
    case 'keyboard-leave':
      return { type: 'keyboardleave', surfaceId };
    case 'key':
      return {
        type: 'key',
        surfaceId,
        pressed: event.pressed,
        repeat: event.repeat,
        key: event.key,
        text: event.text,
        keysym: event.keysym,
        ctrlKey: event.modifiers.ctrl,
        shiftKey: event.modifiers.shift,
        altKey: event.modifiers.alt,
        metaKey: event.modifiers.super,
      };
    case 'outputs-changed':
    case 'lock-state':
    case 'shortcut':
      return { type: 'outputs' };
  }
}

/** Connects to the compositor. Throws if there is none or it lacks layer-shell. */
export function connectWayland(displayName?: string): RenderBackend {
  const display = native.Display.connect(displayName);
  setCaptureImpl((output, options) => display.captureOutput(output, options));
  setShortcutImpl((appId, name, description) => display.registerGlobalShortcut(appId, name, description));
  return {
    createSurface(config) {
      const { output } = config;
      const outputs = display.outputs();
      const name = typeof output === 'number' ? outputs[output]?.name : output;
      return new WaylandSurface(
        display.createSurface({ ...toNativeOptions(config), namespace: config.namespace, output: name }),
        config.renderScale,
      );
    },
    batch: (draw) => display.batch(draw),
    listen(onEvent) {
      return display.watch(
        (event) => {
          if (event.type === 'lock-state') return setSessionLockState(event.state);
          if (event.type === 'shortcut') return dispatchShortcut(event.index, event.pressed);
          onEvent(translate(event));
        },
        () => onEvent({ type: 'disconnected' }),
      );
    },
    measureText: measureNativeText,
    measureImage: native.imageSize,
    outputs: (): OutputInfo[] =>
      display.outputs().map((o, index) => ({
        index,
        name: o.name,
        width: Math.round(o.width / o.scale),
        height: Math.round(o.height / o.scale),
        scale: o.scale,
        refreshHz: o.refresh,
      })),
    setCursor: (cursor) => display.setCursor(cursor),
    destroy: () => {
      setCaptureImpl(null);
      display.disconnect();
    },
  };
}
