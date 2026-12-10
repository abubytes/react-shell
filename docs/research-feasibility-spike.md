# Technical feasibility spike (Lane 5)

**Machine:** `duck` (Ubuntu 24.04, Linux 6.8)  
**Spike workspace:** `/tmp/react-shell-spike` (repo untouched except this doc)  
**Date:** 2025-12-10  

## Summary

| Check | Result |
|-------|--------|
| `wlr-layer-shell-unstable-v1.xml` on disk | **Not** under `/usr/share` or `/usr/local/share/wayland-protocols`; **yes** at `/home/duck/projects/hyprland/protocols/wlr-layer-shell-unstable-v1.xml` |
| `wayland-scanner` → layer + xdg client `.h`/`.c` | **OK** (~10 ms wall) |
| `gcc -O3 -shared -fPIC` + pkg-config libs | **OK** (cold ~0.49 s, warm ~0.15–0.18 s) |
| Bun 1.4.4 `bun:ffi` `dlopen` + C call | **OK** |
| `yoga-layout` + `react` + `react-reconciler` | **OK**; 1000 Yoga passes ≈ **3.5 ms** |
| `skia-canvas` on Bun 1.4.4 | **Works only after** `bun pm trust skia-canvas` (blocked postinstall by default); loads in ~123 ms |
| Cairo+Pango via FFI vs Skia | **Prefer Cairo+Pango in native `.so`** for Wayland surfaces; Skia is a separate Node native addon stack |

**Recommendation:** Vendor `wlr-layer-shell-unstable-v1.xml` into `protocols/` (from Hyprland tree or wlroots upstream). Build one shared native library (Wayland + Cairo + Pango + xkbcommon) and call it from Bun via `bun:ffi`. Use Yoga from JS for layout; default UI fonts to **IBM Plex Sans**, **Noto Sans**, or **Ubuntu Sans** (all present on `duck`).

---

## 1. Protocol XML locations

### `wlr-layer-shell-unstable-v1.xml`

| Path | Present |
|------|---------|
| `/usr/share/**` | No |
| `/usr/local/share/**` | No |
| `/home/duck/projects/hyprland/protocols/wlr-layer-shell-unstable-v1.xml` | **Yes** (version 5 interface `zwlr_layer_shell_v1`) |

`wayland-protocols` packages on this machine **do not** ship wlr layer-shell (grep under `/usr/share/wayland-protocols` is empty for layer-shell).

**Clean vendoring options:**

1. Copy from local Hyprland checkout (already used in spike):  
   `cp /home/duck/projects/hyprland/protocols/wlr-layer-shell-unstable-v1.xml protocols/`
2. Upstream wlroots (same file Hyprland vendors):  
   `https://gitlab.freedesktop.org/wlroots/wlroots/-/raw/master/protocol/wlr-layer-shell-unstable-v1.xml`

### `xdg-shell.xml`

- `/usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml`  
- `/usr/local/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml`  

---

## 2. `wayland-scanner`

| Tool | Version |
|------|---------|
| `wayland-scanner` | **1.24.0** (`/usr/local/bin/wayland-scanner`) |

Commands used (in `protocols/`):

```bash
wayland-scanner client-header protocols/wlr-layer-shell-unstable-v1.xml protocols/wlr-layer-shell-unstable-v1-client-protocol.h
wayland-scanner private-code protocols/wlr-layer-shell-unstable-v1.xml protocols/wlr-layer-shell-unstable-v1-protocol.c
wayland-scanner client-header protocols/xdg-shell.xml protocols/xdg-shell-client-protocol.h
wayland-scanner private-code protocols/xdg-shell.xml protocols/xdg-shell-protocol.c
```

**Timing:** wall **~0.01 s** for all four generations.

**Outputs (sizes):** layer client header ~27 KiB; xdg client header ~86 KiB.

---

## 3. Native shared library compile

### `pkg-config` versions

| Package | Version |
|---------|---------|
| `wayland-client` | 1.24.0 |
| `cairo` | 1.18.0 |
| `pangocairo` | 1.52.1 |
| `xkbcommon` | 1.11.0 |

### Compiler

- **gcc** (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0

### Flags (exact)

```bash
gcc -O3 -shared -fPIC \
  $(pkg-config --cflags wayland-client cairo pangocairo xkbcommon) \
  -o libspike.so spike_lib.c \
  $(pkg-config --libs wayland-client cairo pangocairo xkbcommon)
```

Expanded **CFLAGS** (representative):

`-I/usr/local/include -I/usr/include/cairo -I/usr/include/libpng16 -I/usr/include/freetype2 -I/usr/include/pixman-1 -I/usr/include/pango-1.0 -I/usr/include/glib-2.0 -I/usr/lib/x86_64-linux-gnu/glib-2.0/include -I/usr/include/harfbuzz … -pthread`

Expanded **LIBS**:

`-L/usr/local/lib/x86_64-linux-gnu -lwayland-client -lm -lpangocairo-1.0 -lpango-1.0 -lgobject-2.0 -lglib-2.0 -lharfbuzz -lcairo -lxkbcommon`

### Compile time (`/usr/bin/time`, user CPU)

| Run | Seconds |
|-----|---------|
| Cold | **0.49** |
| Warm 2 | **0.18** |
| Warm 3 | **0.15** |

Artifact: `libspike.so` ~15 KiB; `ldd` resolves `libcairo`, `libpango`, `libxkbcommon`, `libwayland-client`, etc.

Spike sources: `/tmp/react-shell-spike/native/spike_lib.c`.

---

## 4. Bun 1.4.4

| | |
|--|--|
| **Bun** | **1.4.4** (`/home/duck/.bun/bin/bun`) |

### 4a. `bun:ffi`

Test: `/tmp/react-shell-spike/ffi_test.ts` — `dlopen` `libspike.so`, call `spike_pangocairo_version()` and `spike_layout_area(320, 240)`.

```
FFI spike_pangocairo_version: 11800100
FFI spike_layout_area(320,240): 76800
```

Wall time (process): **~0.03 s** after warm filesystem cache.

**Gotcha:** Use `suffix` from `bun:ffi` for the platform `.so` name.

### 4b. Yoga + React stack

`bun install` in spike: **~0.80 s** wall (87 packages).

| Package | Resolved |
|---------|----------|
| `react` | 19.3.1 |
| `react-reconciler` | 0.31.0 |
| `yoga-layout` | 3.2.1 |

**Sample flex layout** (800×600 column, row with flex-grow child A + 200px child B):

```json
{"left":0,"top":0,"width":600,"height":100}
```

**Benchmark:** 1000× `root.calculateLayout(800, 600, LTR)` → **3.522 ms** total (**~0.0035 ms/pass**).

`react-reconciler` smoke: import + minimal `HostConfig` + `createContainer` — **OK** (`/tmp/react-shell-spike/reconciler_smoke.ts`).

### 4c. `skia-canvas` vs Cairo+Pango FFI

| | `skia-canvas@2.0.2` | Cairo+Pango in native `.so` + FFI |
|--|---------------------|-------------------------------------|
| Default `bun install` | **Fails** — lifecycle script blocked; module missing native bits (`Cannot find module '../v8'`) | N/A (build `.so` with gcc) |
| After `bun pm trust skia-canvas` + reinstall | **OK** — import ~**122.8 ms**, 100×100 canvas draw OK | **OK** — same pkg-config stack as future wl_surface CPU buffer |
| Architecture fit | Second raster stack (Neon/node-pre-gyp), Canvas2D API | Single C layer matching Wayland buffer + Pango text |

**Conclusion:** For react-shell, **Cairo+Pango via FFI is the cleaner path** (one native renderer tied to Wayland). Keep `skia-canvas` optional only if we want Canvas2D in JS; expect `trustedDependencies` / `bun pm trust` in every fresh clone.

---

## 5. Fonts on `duck` (for crisp UI)

First 50 families from `fc-list : family | sort -u | head -50` include **DejaVu Sans**, **IBM Plex Sans** (many weights), **Consolas**, **FreeSans**, etc.

**Good defaults already installed:**

| Use | Family |
|-----|--------|
| UI sans | **IBM Plex Sans**, **Noto Sans**, **Ubuntu Sans**, **Roboto**, **DejaVu Sans** |
| Monospace | **Ubuntu Mono**, **DejaVu Sans Mono**, **Consolas** |
| Emoji | **Noto Color Emoji**, **Apple Color Emoji** |

**Not seen:** Inter, JetBrains Mono, Cantarell (not in a targeted `fc-list` grep). Prefer Plex/Noto/Ubuntu unless we bundle fonts.

---

## Gotchas checklist

1. **Layer-shell XML** is not in distro `wayland-protocols`; vendor from Hyprland or wlroots.
2. **`wayland-client` 1.24** lives under `/usr/local` on this box — ensure `PKG_CONFIG_PATH` / `LD_LIBRARY_PATH` in dev scripts if CI differs.
3. **Bun blocks `skia-canvas` postinstall** until trusted.
4. **`react-reconciler@0.31`** pairs with React 19; pin and test host config APIs when implementing custom renderer.
5. **Yoga 3.x** uses `Yoga.Node.createDefault()` and `calculateLayout` — API matches spike.

---

## Spike artifacts

All under `/tmp/react-shell-spike`:

- `protocols/` — XML + generated `*-client-protocol.h` / `*-protocol.c`
- `native/spike_lib.c`, `native/libspike.so`
- `ffi_test.ts`, `yoga_bench.ts`, `reconciler_smoke.ts`, `skia_test.ts`
- `package.json`, `bun.lock`

To reproduce:

```bash
# protocols + native build (from repo root once protocols/ is vendored)
cd /tmp/react-shell-spike && bun install && bun ffi_test.ts && bun yoga_bench.ts
```