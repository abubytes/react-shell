// Typed API over the C library. See ../README.md.
import type { Pointer } from 'bun:ffi';
import { decodeEvent, EVENT_SIZE, type NativeEvent } from './events.ts';
import { libraryPath, symbols } from './ffi.ts';

export { decodeEvent, EVENT_SIZE, keyName, LOCK_STATES, type LockState, type Modifiers, type NativeEvent } from './events.ts';
import { LOCK_STATES, type LockState } from './events.ts';
export { libraryPath, symbols } from './ffi.ts';

type Handle = Pointer | null;

// ---------------------------------------------------------------- C strings

const encoder = new TextEncoder();
const cstrings = new Map<string, Uint8Array>();

/** NUL-terminated UTF-8. Cached, as a shell draws the same strings every frame. */
function cstr(value: string): Uint8Array {
  let bytes = cstrings.get(value);
  if (!bytes) {
    // An embedded NUL would silently cut the string short.
    bytes = encoder.encode(`${value.includes('\0') ? value.replaceAll('\0', '') : value}\0`);
    if (cstrings.size >= 2048) cstrings.clear();
    if (value.length <= 512) cstrings.set(value, bytes);
  }
  return bytes;
}

// ---------------------------------------------------------------- pictures

/** `fill` stretches, `contain` fits it in, `cover` crops. */
export type ImageFit = 'fill' | 'contain' | 'cover';
const FITS: readonly ImageFit[] = ['fill', 'contain', 'cover'];

/** What the C library knows a picture as, or null. */
function imagePath(src: string): string | null {
  if (src.startsWith('/')) return src;
  if (src.startsWith('file://')) {
    try {
      return decodeURIComponent(src.slice(7));
    } catch {
      return null;
    }
  }
  const data = /^data:[^,]*?(;base64)?,/.exec(src);
  if (!data) return null;
  const name = `data:${Bun.hash(src).toString(36)}`;
  // Added again each time: it may have been pushed out of the cache.
  if (symbols.rs_image_size(cstr(name), sizeOut, sizeOut.subarray(1)) !== 0) {
    let bytes: Uint8Array;
    try {
      const rest = src.slice(data[0].length);
      bytes = data[1] ? Uint8Array.from(Buffer.from(rest, 'base64')) : encoder.encode(decodeURIComponent(rest));
    } catch {
      return null;
    }
    if (bytes.length === 0) return null;
    symbols.rs_image_add(cstr(name), bytes, bytes.length);
  }
  return name;
}

const sizeOut = new Int32Array(2);

/**
 * The natural size of a picture, or null if there is none. `src` is an absolute path or a `file:`
 * or `data:` URL, of a PNG, or, with librsvg and gdk-pixbuf installed, an SVG, a JPEG and others.
 */
export function imageSize(src: string): { width: number; height: number } | null {
  const path = imagePath(src);
  if (path === null || symbols.rs_image_size(cstr(path), sizeOut, sizeOut.subarray(1)) !== 0) return null;
  return { width: sizeOut[0]!, height: sizeOut[1]! };
}

// ---------------------------------------------------------------- text

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** One radius for all corners, or [topLeft, topRight, bottomRight, bottomLeft]. */
export type CornerRadii = number | readonly [number, number, number, number];

export interface TextStyle {
  /** Pango family list; default 'IBM Plex Sans, Noto Sans, sans-serif'. */
  family?: string;
  /** Pixels; default 14. */
  size?: number;
  /** 100..900; default 400. */
  weight?: number;
  /** Omitted or 0: font default; <= 4: multiple of `size`; otherwise pixels. */
  lineHeight?: number;
  /** Pixels. */
  letterSpacing?: number;
  /** Wrap width; omitted means no wrapping. */
  maxWidth?: number;
  /** Ellipsize after this many lines (needs `maxWidth`); 0 or omitted means unlimited. */
  maxLines?: number;
}

export interface DrawTextStyle extends TextStyle {
  /** Within `maxWidth`, or around `x` when there is none. */
  align?: 'left' | 'center' | 'right';
  /** Ellipsize to `maxHeight`, or to one line without it. `maxLines` implies this. */
  ellipsize?: boolean;
  maxHeight?: number;
  /** Override REACT_SHELL_TEXT_AA for this text. */
  antialias?: 'gray' | 'subpixel';
}

const measured = new Float64Array(2);
const measuredHeight = new Float64Array(measured.buffer, 8, 1);

/** Size of the text block in whole logical pixels, rounded up. Needs no display. */
export function measureText(text: string, style: TextStyle = {}): { width: number; height: number } {
  const { width, height } = measureTextExact(text, style);
  return { width, height };
}

/** measureText plus `exactWidth`: one line's width as Qt's Text implicitWidth reports it
 * (fractional advance plus the last glyph's overhang), and `exactShift`: how far into
 * that box Qt starts drawing it. */
export function measureTextExact(text: string, style: TextStyle = {}): { width: number; height: number; exactWidth: number; exactShift: number } {
  symbols.rs_measure_text_ex(
    cstr(text), cstr(style.family ?? ''), style.size ?? 14, style.weight ?? 400, style.maxWidth ?? 0,
    style.lineHeight ?? 0, style.maxLines ?? 0, style.letterSpacing ?? 0, measured, measuredHeight,
  );
  const width = Math.ceil(measured[0]!), height = measured[1]!;
  symbols.rs_measure_text_qt(cstr(text), cstr(style.family ?? ''), style.size ?? 14, style.weight ?? 400, style.letterSpacing ?? 0, measured, measuredHeight);
  return { width, height, exactWidth: measured[0]!, exactShift: measured[1]! };
}

/** Frees cached text layouts and shadows. They are bounded; this is only for tests. */
export function clearCaches(): void {
  symbols.rs_clear_caches();
}

// ---------------------------------------------------------------- drawing

export interface GradientStop {
  /** 0..1 */
  offset: number;
  color: Rgba;
}

export type PathOp =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  /** Radians, clockwise from the positive x axis. */
  | { op: 'A'; cx: number; cy: number; r: number; start: number; end: number }
  | { op: 'Z' };

const ALIGN = { left: 0, center: 1, right: 2 } as const;
let scratch = new Float64Array(256);

function packPath(path: readonly PathOp[]): number {
  if (scratch.length < path.length * 7) scratch = new Float64Array(path.length * 14);
  const out = scratch;
  let n = 0;
  for (const p of path) {
    switch (p.op) {
      case 'M':
        out[n++] = 0, out[n++] = p.x, out[n++] = p.y;
        break;
      case 'L':
        out[n++] = 1, out[n++] = p.x, out[n++] = p.y;
        break;
      case 'C':
        out[n++] = 2, out[n++] = p.x1, out[n++] = p.y1, out[n++] = p.x2, out[n++] = p.y2;
        out[n++] = p.x, out[n++] = p.y;
        break;
      case 'A':
        out[n++] = 3, out[n++] = p.cx, out[n++] = p.cy, out[n++] = p.r, out[n++] = p.start, out[n++] = p.end;
        break;
      case 'Z':
        out[n++] = 4;
        break;
    }
  }
  return n;
}

/**
 * Drawing calls for one surface, in logical pixels. They only have an effect
 * between the surface's `beginFrame()` and `endFrame()`. Unbalanced saves and
 * opacity groups are closed by `endFrame()`.
 */
export class DrawContext {
  constructor(
    private readonly display: Handle,
    private readonly id: number,
  ) {}

  save(): void {
    symbols.rs_draw_save(this.display, this.id);
  }
  restore(): void {
    symbols.rs_draw_restore(this.display, this.id);
  }
  translate(x: number, y: number): void {
    symbols.rs_draw_translate(this.display, this.id, x, y);
  }
  scale(sx: number, sy = sx): void {
    symbols.rs_draw_scale(this.display, this.id, sx, sy);
  }
  rotate(radians: number): void {
    symbols.rs_draw_rotate(this.display, this.id, radians);
  }
  /** Everything until `popOpacity()` is composited as one group. Also saves the state. */
  pushOpacity(alpha: number): void {
    symbols.rs_draw_push_opacity(this.display, this.id, alpha);
  }
  popOpacity(): void {
    symbols.rs_draw_pop_opacity(this.display, this.id);
  }
  /** Lasts until the enclosing `restore()`. */
  clipRoundedRect(x: number, y: number, w: number, h: number, radii: CornerRadii = 0): void {
    const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
    symbols.rs_draw_clip_rounded_rect(this.display, this.id, x, y, w, h, tl, tr, br, bl);
  }
  /** CSS outer box-shadow of the given box; the area under the box is not painted. */
  shadow(
    x: number, y: number, w: number, h: number, radius: number,
    shadow: { offsetX?: number; offsetY?: number; blur: number; color: Rgba },
  ): void {
    const c = shadow.color;
    symbols.rs_draw_shadow(
      this.display, this.id, x, y, w, h, radius, shadow.offsetX ?? 0, shadow.offsetY ?? 0, shadow.blur,
      c.r, c.g, c.b, c.a,
    );
  }
  /** See `imageSize` for what `src` can be. Draws nothing if there is no such picture. */
  image(src: string, x: number, y: number, w: number, h: number, radii: CornerRadii = 0, fit: ImageFit = 'contain'): boolean {
    const path = imagePath(src);
    if (path === null) return false;
    const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
    return symbols.rs_draw_image(this.display, this.id, cstr(path), x, y, w, h, tl, tr, br, bl, FITS.indexOf(fit)) === 0;
  }
  /** Draws the last frame of an offscreen surface, faded by `alpha`. */
  offscreen(source: OffscreenSurface, x: number, y: number, alpha = 1): void {
    symbols.rs_draw_offscreen(this.display, this.id, source.id, x, y, alpha);
  }
  roundedRect(x: number, y: number, w: number, h: number, radii: CornerRadii, color: Rgba): void {
    const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
    symbols.rs_draw_rounded_rect(
      this.display, this.id, x, y, w, h, tl, tr, br, bl, color.r, color.g, color.b, color.a,
    );
  }
  /** CSS angles: 0 = to top, 90 = to right, 180 = to bottom. */
  linearGradient(
    x: number, y: number, w: number, h: number, radii: CornerRadii, angleDeg: number,
    stops: readonly GradientStop[],
  ): void {
    const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
    const packed = new Float64Array(Math.max(1, stops.length) * 5);
    stops.forEach(({ offset, color }, i) => packed.set([offset, color.r, color.g, color.b, color.a], i * 5));
    symbols.rs_draw_linear_gradient_stops(
      this.display, this.id, x, y, w, h, tl, tr, br, bl, angleDeg, packed, stops.length,
    );
  }
  /** The line lies entirely inside the box, like a CSS border. */
  strokeRoundedRect(
    x: number, y: number, w: number, h: number, radii: CornerRadii, lineWidth: number, color: Rgba,
  ): void {
    const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
    symbols.rs_draw_stroke_rounded_rect(
      this.display, this.id, x, y, w, h, tl, tr, br, bl, lineWidth, color.r, color.g, color.b, color.a,
    );
  }
  circle(cx: number, cy: number, radius: number, color: Rgba): void {
    symbols.rs_draw_circle(this.display, this.id, cx, cy, radius, color.r, color.g, color.b, color.a);
  }
  /** Stroked with round caps; clockwise when `end > start`. */
  arc(
    cx: number, cy: number, radius: number, lineWidth: number, start: number, end: number, color: Rgba,
  ): void {
    symbols.rs_draw_arc(
      this.display, this.id, cx, cy, radius, lineWidth, start, end, color.r, color.g, color.b, color.a,
    );
  }
  fillPath(path: readonly PathOp[], color: Rgba): void {
    const n = packPath(path);
    symbols.rs_draw_path(this.display, this.id, scratch, n, 0, color.r, color.g, color.b, color.a);
  }
  /** Round caps and joins. */
  strokePath(path: readonly PathOp[], lineWidth: number, color: Rgba): void {
    if (!(lineWidth > 0)) return;
    const n = packPath(path);
    symbols.rs_draw_path(this.display, this.id, scratch, n, lineWidth, color.r, color.g, color.b, color.a);
  }
  /** (x, y) is the top left of the text block. */
  text(text: string, x: number, y: number, color: Rgba, style: DrawTextStyle = {}): void {
    symbols.rs_draw_text_aa(
      this.display, this.id, cstr(text), x, y, style.maxWidth ?? 0, style.maxHeight ?? 0,
      cstr(style.family ?? ''), style.size ?? 14, style.weight ?? 400, color.r, color.g, color.b, color.a,
      ALIGN[style.align ?? 'left'], style.ellipsize ? 1 : 0, style.lineHeight ?? 0, style.maxLines ?? 0,
      style.letterSpacing ?? 0, style.antialias === 'gray' ? 1 : style.antialias === 'subpixel' ? 2 : 0,
    );
  }
}

// ---------------------------------------------------------------- surfaces

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What on-screen and offscreen surfaces have in common. */
abstract class DrawSurface {
  readonly draw: DrawContext;
  protected destroyed = false;

  /** @internal */
  constructor(
    protected readonly handle: Handle,
    readonly id: number,
  ) {
    this.draw = new DrawContext(handle, id);
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  /** Device pixels (logical pixels times `scale`). Includes a frame in progress. */
  savePng(path: string): void {
    if (this.destroyed || symbols.rs_surface_save_png(this.handle, this.id, cstr(path)) !== 0) {
      throw new Error(`could not write ${path}`);
    }
  }

  /** Straight-alpha 0..255 colour of a device pixel of the latest frame. */
  getPixel(x: number, y: number): Rgba {
    if (this.destroyed) return { r: 0, g: 0, b: 0, a: 0 };
    const px = symbols.rs_surface_get_pixel(this.handle, this.id, x, y);
    const a = px >>> 24;
    const straight = (v: number) => (a === 0 ? 0 : Math.min(255, Math.round((v * 255) / a)));
    return { r: straight((px >> 16) & 255), g: straight((px >> 8) & 255), b: straight(px & 255), a };
  }

  abstract destroy(): void;
}

function beginRects(display: Parameters<typeof symbols.rs_surface_begin_frame_rects>[0], id: number, damage: Rect | Rect[]): number {
  const rects = Array.isArray(damage) ? damage : [damage];
  const numbers = Float64Array.from(rects.flatMap(({ x, y, width, height }) => [x, y, width, height]));
  return symbols.rs_surface_begin_frame_rects(display, id, numbers, rects.length);
}

export class OffscreenSurface extends DrawSurface {
  constructor(
    readonly width: number,
    readonly height: number,
    /** Device pixels per unit. */
    readonly scale = 1,
  ) {
    const id = symbols.rs_offscreen_create(width, height);
    if (id === 0) throw new Error(`could not create a ${width}x${height} offscreen surface`);
    super(null, id);
    if (scale !== 1) symbols.rs_offscreen_set_scale(id, scale);
  }

  /** Clears the surface and starts drawing. */
  beginFrame(): void {
    if (this.destroyed || symbols.rs_surface_begin_frame(null, this.id) !== 1) {
      throw new Error('could not start an offscreen frame');
    }
  }
  /** Like `beginFrame()`, but keeps everything outside `damage`. */
  beginFrameDamage(damage: Rect | Rect[]): 'partial' | 'full' {
    const result = beginRects(null, this.id, damage);
    if (this.destroyed || result < 1) throw new Error('could not start an offscreen frame');
    return result === 2 ? 'partial' : 'full';
  }
  endFrame(): void {
    if (!this.destroyed) symbols.rs_surface_end_frame(null, this.id, 0);
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    symbols.rs_offscreen_destroy(this.id);
  }
}

/** 'lock' is an ext-session-lock surface: it covers its output, and while one exists the session is locked. */
export type Layer = 'background' | 'bottom' | 'top' | 'overlay' | 'lock';
export type AnchorEdge = 'top' | 'bottom' | 'left' | 'right';
export type KeyboardMode = 'none' | 'exclusive' | 'on-demand';

export interface SurfaceOptions {
  /** Default 'top'. */
  layer?: Layer;
  anchor?: readonly AnchorEdge[];
  /** 0 (the default) stretches between the anchors, which must include both sides. */
  width?: number;
  height?: number;
  /** Pixels reserved along the anchored edge; -1 ignores the zones of others. Default 0. */
  exclusiveZone?: number;
  margin?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Default 'none'. */
  keyboard?: KeyboardMode;
  /** Layer-shell namespace. Default 'react-shell'. Fixed once created. */
  namespace?: string;
  /** Output name such as 'DP-1'; omitted lets the compositor choose. Fixed once created. */
  output?: string | undefined;
}

const LAYERS: Record<Layer, number> = { background: 0, bottom: 1, top: 2, overlay: 3, lock: 4 };
const EDGES: Record<AnchorEdge, number> = { top: 1, bottom: 2, left: 4, right: 8 };
const KEYBOARD: Record<KeyboardMode, number> = { none: 0, exclusive: 1, 'on-demand': 2 };

function nativeConfig(o: SurfaceOptions) {
  let anchor = 0;
  for (const edge of o.anchor ?? []) anchor |= EDGES[edge];
  const width = Math.round(o.width ?? 0);
  const height = Math.round(o.height ?? 0);
  // A lock surface is sized by the compositor.
  if (o.layer === 'lock') anchor = 15;
  // The compositor would disconnect us for these.
  if (!(width >= 0 && height >= 0)) throw new Error(`invalid surface size ${o.width}x${o.height}`);
  if (width === 0 && (anchor & 12) !== 12) throw new Error('a surface without width must be anchored left and right');
  if (height === 0 && (anchor & 3) !== 3) throw new Error('a surface without height must be anchored top and bottom');
  return {
    layer: LAYERS[o.layer ?? 'top'],
    anchor,
    width,
    height,
    zone: Math.round(o.exclusiveZone ?? 0),
    top: Math.round(o.margin?.top ?? 0),
    right: Math.round(o.margin?.right ?? 0),
    bottom: Math.round(o.margin?.bottom ?? 0),
    left: Math.round(o.margin?.left ?? 0),
    keyboard: KEYBOARD[o.keyboard ?? 'none'],
  };
}

/** A layer-shell surface. Draw after its first 'configure' event. */
export class Surface extends DrawSurface {
  private options: SurfaceOptions;

  /** @internal Use `display.createSurface()`. */
  constructor(
    readonly display: Display,
    handle: Handle,
    options: SurfaceOptions,
  ) {
    const c = nativeConfig(options);
    let output = -1;
    if (options.output !== undefined) {
      output = display.outputs().findIndex((o) => o.name === options.output);
      if (output < 0) throw new Error(`no output named ${options.output}`);
    }
    const id = symbols.rs_surface_create(
      handle, c.layer, c.anchor, c.width, c.height, c.zone, c.top, c.right, c.bottom, c.left, c.keyboard,
      output, cstr(options.namespace ?? 'react-shell'),
    );
    if (id <= 0) throw new Error('could not create a layer surface');
    super(handle, id);
    this.options = { ...options };
  }

  /** The live native handle, or null once the surface or display is gone. */
  private get live(): Handle {
    return this.destroyed || this.display.isClosed ? null : this.handle;
  }

  /** Logical size from the last configure. `configured` means it can be drawn now. */
  get size(): { width: number; height: number; configured: boolean } {
    const out = new Int32Array(3);
    if (this.live) {
      symbols.rs_surface_get_size(this.live, this.id, out, out.subarray(1), out.subarray(2));
    }
    return { width: out[0]!, height: out[1]!, configured: out[2] !== 0 };
  }

  /** Buffer pixels per logical pixel; may be fractional. */
  get scale(): number {
    return this.live ? symbols.rs_surface_get_scale(this.live, this.id) : 1;
  }

  /** Merges into the current options. `namespace` and `output` cannot change. */
  updateConfig(changes: Omit<SurfaceOptions, 'namespace' | 'output'>): void {
    if (!this.live) return;
    const next = { ...this.options, ...changes };
    const before = nativeConfig(this.options);
    const c = nativeConfig(next);
    this.options = next;
    const moved = c.layer !== before.layer || c.anchor !== before.anchor;
    const size = () =>
      symbols.rs_surface_update_config(
        this.live, this.id, c.width, c.height, c.zone, c.top, c.right, c.bottom, c.left, c.keyboard,
      );
    const place = () => symbols.rs_surface_set_layer(this.live, this.id, c.layer, c.anchor);
    // Each step must leave a valid combination of size and anchor.
    const stretched = ((before.anchor & 12) === 12 || c.width > 0) && ((before.anchor & 3) === 3 || c.height > 0);
    if (moved && !stretched) place();
    size();
    if (moved && stretched) place();
  }

  /**
   * Draw at `scale` buffer pixels per logical pixel and let the compositor stretch the
   * buffer; 0 restores the compositor's scale. False if the compositor can't stretch.
   */
  setRenderScale(scale: number): boolean {
    return this.live !== null && symbols.rs_surface_set_render_scale(this.live, this.id, scale) === 0;
  }

  /** Hiding unmaps the surface. After showing it, wait for 'configure' and redraw. */
  setVisible(visible: boolean): void {
    if (this.live) symbols.rs_surface_set_visible(this.live, this.id, visible ? 1 : 0);
  }

  /** Areas that take pointer input; the rest is click-through. `null` means all of it. */
  setInputRects(rects: readonly Rect[] | null): void {
    if (!this.live) return;
    if (!rects?.length) {
      symbols.rs_surface_set_input_rects(this.live, this.id, null, rects ? 0 : -1);
      return;
    }
    const packed = new Int32Array(rects.length * 4);
    rects.forEach((r, i) => {
      const x = Math.floor(r.x);
      const y = Math.floor(r.y);
      packed.set([x, y, Math.ceil(r.x + r.width) - x, Math.ceil(r.y + r.height) - y], i * 4);
    });
    symbols.rs_surface_set_input_rects(this.live, this.id, packed, rects.length);
  }

  /**
   * Clears the surface and starts drawing. False means it cannot be drawn right
   * now: not configured yet, hidden, closed, or the compositor still holds every
   * buffer (then try again on the next event).
   */
  beginFrame(): boolean {
    return this.live !== null && symbols.rs_surface_begin_frame(this.live, this.id) === 1;
  }

  /**
   * Like `beginFrame()`, but keeps the previous picture outside `damage` and
   * clips drawing to it. 'full' means there was nothing to keep, so everything
   * must be drawn. Drawing the whole scene is right in both cases.
   */
  beginFrameDamage(damage: Rect | Rect[]): 'partial' | 'full' | false {
    if (!this.live) return false;
    const result = beginRects(this.live, this.id, damage);
    return result === 2 ? 'partial' : result === 1 ? 'full' : false;
  }

  /**
   * Shows a frame of one color, nearly for free at any size, followed by a 'frame' event.
   * False if every buffer is busy; null if the compositor doesn't support it.
   */
  fill({ r, g, b, a }: Rgba): boolean | null {
    if (!this.live) return false;
    const result = symbols.rs_surface_fill(this.live, this.id, r, g, b, a);
    return result === -2 ? null : result === 1;
  }

  /** Shows the frame. With `requestFrameCallback`, a 'frame' event says when to draw the next. */
  endFrame(requestFrameCallback = false): boolean {
    return this.live !== null && symbols.rs_surface_end_frame(this.live, this.id, requestFrameCallback ? 1 : 0) === 0;
  }

  /** Asks for a 'frame' event without drawing. False if the surface is not on screen yet. */
  requestFrame(): boolean {
    return this.live !== null && symbols.rs_surface_request_frame(this.live, this.id) === 0;
  }

  override savePng(path: string): void {
    if (!this.live) throw new Error('the surface is gone');
    super.savePng(path);
  }
  override getPixel(x: number, y: number): Rgba {
    return this.live ? super.getPixel(x, y) : { r: 0, g: 0, b: 0, a: 0 };
  }

  destroy(): void {
    if (this.destroyed) return;
    const live = this.live;
    this.destroyed = true;
    if (live) symbols.rs_surface_destroy(live, this.id);
    this.display.forget(this);
  }
}

// ---------------------------------------------------------------- display

export interface OutputInfo {
  name: string;
  /** Physical pixels, rotation applied. */
  width: number;
  height: number;
  /** Integer scale; fractional scales are rounded up. */
  scale: number;
  /** Hz */
  refresh: number;
}

let captureSerial = 0;

/** A copy of an output's pixels, held in memory until released. */
export class Capture {
  private released = false;
  constructor(
    /** Use as an image `src`. */
    readonly src: string,
    readonly width: number,
    readonly height: number,
  ) {}
  /** Writes the whole picture as a PNG. */
  savePng(path: string): boolean {
    return !this.released && symbols.rs_image_save_png(cstr(this.src), cstr(path)) === 0;
  }
  release(): void {
    if (this.released) return;
    this.released = true;
    symbols.rs_image_remove(cstr(this.src));
  }
}

/** A connection to the Wayland compositor. */
export class Display {
  private handle: Handle;
  private readonly eventBytes = new Uint8Array(EVENT_SIZE);
  private readonly surfaces = new Map<number, Surface>();
  private stopWatching: (() => void) | null = null;

  private constructor(handle: Pointer) {
    this.handle = handle;
  }

  /** `name` defaults to $WAYLAND_DISPLAY. Throws if there is no usable compositor. */
  static connect(name?: string): Display {
    const handle = symbols.rs_display_connect(name ? cstr(name) : null) as Handle;
    if (!handle) {
      throw new Error(
        `cannot connect to a wlr-layer-shell compositor (WAYLAND_DISPLAY=${name ?? process.env.WAYLAND_DISPLAY ?? ''})`,
      );
    }
    return new Display(handle);
  }

  get isClosed(): boolean {
    return this.handle === null;
  }

  /** The raw `rs_display_t *`, for calling `symbols` directly. */
  get pointer(): Handle {
    return this.handle;
  }

  /** The connection's fd; -1 once closed. Never read from it. */
  get fd(): number {
    return this.handle ? symbols.rs_display_get_fd(this.handle) : -1;
  }

  /**
   * Dispatches what has arrived, waiting up to `timeoutMs` (-1: forever) for
   * something to. Returns the number of events queued for `pollEvent()`, or -1
   * once the connection is lost. Most programs want `watch()` instead.
   */
  poll(timeoutMs = 0): number {
    return this.handle ? symbols.rs_display_poll(this.handle, timeoutMs) : -1;
  }

  /** Sends buffered requests. `endFrame()` and the surface methods already do. */
  flush(): boolean {
    return this.handle !== null && symbols.rs_display_flush(this.handle) === 0;
  }

  /** Sends what `draw` does all at once, so that the frames of several surfaces appear together. */
  batch(draw: () => void): void {
    const { handle } = this;
    if (!handle) return draw();
    symbols.rs_display_hold(handle, 1);
    try {
      draw();
    } finally {
      if (this.handle) symbols.rs_display_hold(handle, 0);
    }
  }

  /**
   * Registers a Hyprland global shortcut `appId:id` (bind it with `global, appId:id`).
   * Returns the index carried by its 'shortcut' events, or -1 without the protocol.
   */
  registerGlobalShortcut(appId: string, id: string, description = ''): number {
    if (!this.handle) return -1;
    return symbols.rs_global_shortcut_register(this.handle, cstr(appId), cstr(id), cstr(description));
  }

  /** Where the session lock stands; lock surfaces (layer 'lock') take and release it. */
  get lockState(): LockState {
    return this.handle ? (LOCK_STATES[symbols.rs_session_lock_state(this.handle)] ?? 'none') : 'none';
  }

  /**
   * Copies an output as it is now (wlr-screencopy) into a picture usable as an image `src`
   * (`capture.src`), until `capture.release()`. Null if the compositor refused or can't.
   * Blocks for the copy, a few milliseconds.
   */
  captureOutput(output: string, options: { cursor?: boolean; timeoutMs?: number } = {}): Capture | null {
    if (!this.handle) return null;
    const index = this.outputs().findIndex((o) => o.name === output);
    if (index < 0) return null;
    const src = `/rs-capture/${output}/${++captureSerial}`;
    const size = new Int32Array(2);
    const ok = symbols.rs_capture_output(
      this.handle, index, options.cursor ? 1 : 0, cstr(src), options.timeoutMs ?? 2000, size, size.subarray(1),
    );
    return ok === 0 ? new Capture(src, size[0]!, size[1]!) : null;
  }

  /** Waits until the compositor has handled everything sent so far. */
  roundtrip(): boolean {
    return this.handle !== null && symbols.rs_display_roundtrip(this.handle) >= 0;
  }

  /** Takes the next queued event; null when there is none. */
  pollEvent(): NativeEvent | null {
    while (this.handle && symbols.rs_poll_event(this.handle, this.eventBytes)) {
      const event = decodeEvent(this.eventBytes);
      if (event) return event;
    }
    return null;
  }

  /** `poll(timeoutMs)`, then every queued event. */
  drain(timeoutMs = 0): NativeEvent[] {
    this.poll(timeoutMs);
    const events: NativeEvent[] = [];
    for (let event = this.pollEvent(); event; event = this.pollEvent()) events.push(event);
    return events;
  }

  /**
   * Delivers events on Bun's event loop as they arrive, with no polling: idle
   * costs no CPU. Keeps the process alive until the returned function or
   * `disconnect()` is called. `onLost` runs if the compositor goes away.
   */
  watch(onEvent: (event: NativeEvent) => void, onLost?: () => void): () => void {
    if (!this.handle) throw new Error('the display is closed');
    this.stopWatching?.();

    const shared = new SharedArrayBuffer(8);
    const state = new Int32Array(shared);
    const wakeFd = symbols.rs_wake_create();
    const worker = new Worker(new URL('./fd-watcher.worker.ts', import.meta.url).href);
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resume = () => {
      Atomics.store(state, 0, 0);
      Atomics.notify(state, 0);
    };

    const stop = () => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      if (this.stopWatching === stop) this.stopWatching = null;
      Atomics.store(state, 1, 1);
      symbols.rs_wake_signal(wakeFd);
      resume();
      (worker as unknown as { unref(): void }).unref();
    };
    const pump = () => {
      if (!active || !this.handle) return;
      clearTimeout(timer);
      const alive = this.poll(0) >= 0;
      for (let event = this.pollEvent(); event && active; event = this.pollEvent()) {
        try {
          onEvent(event);
        } catch (error) {
          console.error('[react-shell] event handler threw:', error);
        }
      }
      if (!active || !this.handle) return;
      if (!alive) {
        stop();
        onLost?.();
        return;
      }
      const next = symbols.rs_display_next_timeout(this.handle); // key repeat
      if (next >= 0) timer = setTimeout(pump, next);
    };

    worker.onmessage = ({ data }: MessageEvent<number>) => {
      if (data === 0) {
        symbols.rs_wake_close(wakeFd);
        worker.terminate();
        return;
      }
      pump();
      if (active) resume();
    };
    worker.onerror = (event) => console.error('[react-shell] display watcher failed:', event.message);
    worker.postMessage({ library: libraryPath, fd: this.fd, wakeFd, shared });
    this.stopWatching = stop;
    setTimeout(pump, 0); // events that were queued before the watch began
    return stop;
  }

  outputs(): OutputInfo[] {
    if (!this.handle) return [];
    const size = new Int32Array(3);
    const name = new Uint8Array(64);
    const outputs: OutputInfo[] = [];
    const count = symbols.rs_display_get_output_count(this.handle);
    for (let i = 0; i < count; i++) {
      symbols.rs_display_get_output_size(this.handle, i, size, size.subarray(1), size.subarray(2));
      symbols.rs_display_get_output_name(this.handle, i, name, name.length);
      outputs.push({
        name: new TextDecoder().decode(name.subarray(0, name.indexOf(0))),
        width: size[0]!,
        height: size[1]!,
        scale: size[2]!,
        refresh: symbols.rs_display_get_output_refresh(this.handle, i) / 1000,
      });
    }
    return outputs;
  }

  /** CSS-style cursor name: 'default', 'pointer', 'text', 'grab', 'none', ... */
  setCursor(name: string): void {
    if (!this.handle) return;
    symbols.rs_display_set_cursor(this.handle, cstr(name));
    this.flush();
  }

  createSurface(options: SurfaceOptions): Surface {
    if (!this.handle) throw new Error('the display is closed');
    const surface = new Surface(this, this.handle, options);
    this.surfaces.set(surface.id, surface);
    return surface;
  }

  /** The surface an event's `surfaceId` refers to. */
  surface(id: number): Surface | undefined {
    return this.surfaces.get(id);
  }

  /** @internal */
  forget(surface: Surface): void {
    this.surfaces.delete(surface.id);
  }

  /** Closes the connection; this also destroys its surfaces. */
  disconnect(): void {
    if (!this.handle) return;
    this.stopWatching?.();
    for (const surface of [...this.surfaces.values()]) surface.destroy();
    symbols.rs_display_disconnect(this.handle);
    this.handle = null;
  }
}
