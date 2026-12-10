# @react-shell/native

Wayland layer-shell surfaces drawn with Cairo/Pango: one C library
(`csrc/`, built into `build/libreact_shell_native.so`) and typed `bun:ffi` bindings.
Importing the package builds the library when it is missing or older than its sources
(gcc, pkg-config, wayland-scanner and the dev packages of wayland, wayland-protocols,
cairo, pango and xkbcommon).

```ts
import { Display } from '@react-shell/native';

const display = Display.connect();              // throws without a layer-shell compositor
const bar = display.createSurface({
  layer: 'top', anchor: ['top', 'left', 'right'],
  height: 40, exclusiveZone: 40, namespace: 'bar',
});

display.watch((event) => {                      // on Bun's event loop; idle costs no CPU
  if (event.surfaceId !== bar.id) return;
  if (event.type === 'configure' || event.type === 'frame') paint();
  if (event.type === 'closed') bar.destroy();
});

function paint() {
  if (!bar.beginFrame()) return;                // not drawable now
  bar.draw.roundedRect(8, 4, 120, 32, 10, { r: 0.1, g: 0.1, b: 0.2, a: 1 });
  bar.draw.text('hello', 20, 10, { r: 1, g: 1, b: 1, a: 1 }, { size: 14, weight: 600 });
  bar.endFrame(animating);                      // true: a 'frame' event follows
}
```

`examples/smoke.ts` is a complete program.

## Rules

- **Geometry is in logical pixels, colours are 0..1 straight alpha.** HiDPI (including
  fractional) scale is applied internally; only `getPixel` and `savePng` use device pixels.
- **Draw on `configure`, then on `frame`.** `configure` also arrives when the scale changes.
  Frames are the only animation clock: they follow the output's refresh rate and stop while
  the surface is hidden. Call `endFrame(true)` (or `requestFrame()`) only while animating.
- **`beginFrame()` may return false**: not configured, hidden, or the compositor holds all
  three buffers. Stay dirty and try again on the next event.
- **`closed`** means the compositor dropped the surface (its output went away). Destroy it;
  recreate it on `outputs-changed` if wanted.
- Single threaded. `createSurface` and `updateConfig` throw for a size of 0 without both opposite
  anchors, because the compositor would disconnect the client for it.

## API

| | |
|---|---|
| `Display.connect(name?)` | `watch(onEvent, onLost?)`, `outputs()`, `createSurface(options)`, `surface(id)`, `setCursor(name)`, `flush()`, `batch(draw)`, `roundtrip()`, `disconnect()`, `isClosed`, `fd`, `pointer` |
| without `watch` | `poll(timeoutMs)` then `pollEvent()` until null, or `drain(timeoutMs)`. Call `poll` regularly: it also produces key repeats |
| `Surface` | `id`, `draw`, `size`, `scale`, `updateConfig(changes)`, `setVisible(v)`, `setInputRects(rects \| null)`, `beginFrame()`, `beginFrameDamage(rects)`, `fill(color)`, `endFrame(requestFrameCallback?)`, `requestFrame()`, `savePng(path)`, `getPixel(x, y)`, `destroy()` |
| `SurfaceOptions` | `layer`, `anchor`, `width`, `height`, `exclusiveZone`, `margin`, `keyboard` (`none` / `on-demand` / `exclusive`), `namespace`, `output` (name) |
| `DrawContext` (`surface.draw`) | `save`, `restore`, `translate`, `scale`, `rotate`, `pushOpacity`, `popOpacity`, `clipRoundedRect`, `shadow`, `roundedRect`, `linearGradient`, `strokeRoundedRect`, `circle`, `arc`, `fillPath`, `strokePath`, `text`, `image`, `offscreen` |
| `OffscreenSurface(w, h, scale?)` | the same drawing API, no compositor needed |
| `imageSize(src)` | of a PNG; with librsvg and gdk-pixbuf installed, also SVG, JPEG and others. They are loaded when first needed |
| `measureText(text, style)` | whole pixels, rounded up; text drawn with the same style fits it |
| `NativeEvent` | see `src/events.ts`; key events carry a DOM-style `key`, the `keysym`, the evdev `keycode`, `text` and `modifiers` |
| `symbols` | every `rs_*` function of `csrc/react_shell_native.h`, 1:1. Strings are NUL-terminated buffers, not JS strings |

`beginFrameDamage(rect)` is for small animations on big surfaces: it keeps the rest of the
picture and clips drawing to `rect`. Draw the whole scene as usual.

`setInputRects([])` makes a surface click-through, `null` restores it. Popups are just more
surfaces.

`RS_SCALE=1.5` forces a scale, to look at HiDPI rendering on a scale 1 output.
