# Phase 1 Research (Lane 4): Wayland Layer-Shell Architecture, Frame-Clock Animation Engine, & Linux Desktop Services

**Target Repository:** `/home/duck/code/react-shell`  
**Host Verified:** `duck` (`cheaper-german`, Ubuntu 24.04 LTS, Linux x86_64, Bun 1.4.4, GCC 13.3.0, Wayland 1.24.0)  
**Scope:** `@react-shell/native`, `@react-shell/core` (input/surface host integration), `@react-shell/animation`, `@react-shell/services`, and `@react-shell/web` parity hooks.

---

## 0. Local System Audit (`duck`)

All protocol XMLs, shared libraries, compilers, sockets, and system utilities were empirically verified on `duck` prior to finalizing this specification.

### 0.1 Wayland Protocol XMLs & Native Build Stack

| Artifact / Library | Status on `duck` | Exact Verified Path / Version | Architectural Action |
|---|---|---|---|
| `wayland.xml` | Present | `/usr/local/share/wayland/wayland.xml` (v1.24: `wl_compositor` v6, `wl_shm` v2, `wl_seat` v10, `wl_output` v4); also `/usr/share/wayland/wayland.xml` | Link `libwayland-client` 1.24.0; bind conservative compositor-compatible versions (`wl_compositor` v6, `wl_shm` v1, `wl_seat` v8, `wl_output` v4). |
| `wlr-layer-shell-unstable-v1.xml` | **Not in `/usr/share`**; **present locally** | `/home/duck/projects/hyprland/protocols/wlr-layer-shell-unstable-v1.xml` (`zwlr_layer_shell_v1` v5, `zwlr_layer_surface_v1` v5) | **Vendor into `packages/native/protocols/wlr-layer-shell-unstable-v1.xml`**. Distro `wayland-protocols` omits `wlr-protocols` by design. |
| `xdg-shell.xml` | Present | `/usr/local/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml` & `/usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml` (`xdg_wm_base` v7) | Required by `wayland-scanner` when compiling `wlr-layer-shell` (`get_popup` references `xdg_popup`) and used for fallback dev windows. |
| `fractional-scale-v1.xml` | Present | `/usr/local/share/wayland-protocols/staging/fractional-scale/fractional-scale-v1.xml` & `/usr/share/...` (`wp_fractional_scale_manager_v1` v1) | Generate via `wayland-scanner`; enables crisp `scale / 120.0` fractional HiDPI rendering. |
| `viewporter.xml` | Present | `/usr/local/share/wayland-protocols/stable/viewporter/viewporter.xml` & `/usr/share/...` (`wp_viewporter` v1) | Paired with `fractional-scale-v1` to map physical pixel buffers onto logical surface sizes. |
| `wayland-scanner` | Present | `/usr/local/bin/wayland-scanner` (`1.24.0`) | Generates `*-client-protocol.h` and `*-protocol.c` in `<15 ms`. |
| `wayland-client` / `wayland-cursor` | Present | `1.24.0` (`/usr/local/lib/x86_64-linux-gnu/libwayland-client.so.0`) | Compile `.so` with `-Wl,-rpath,/usr/local/lib/x86_64-linux-gnu` so `bun:ffi` resolves 1.24 symbols without custom `LD_LIBRARY_PATH`. |
| `xkbcommon` | Present | `1.11.0` (`/usr/local/lib/x86_64-linux-gnu/libxkbcommon.so.0`) | Full XKB keymap compilation, modifier state machine, UTF-8 + dead-key compose for launcher text input. |
| `cairo` + `pangocairo` + `pixman-1` | Present | Cairo `1.18.0`, PangoCairo `1.52.1`, Pixman `0.42.2` | `CAIRO_FORMAT_ARGB32` matches `WL_SHM_FORMAT_ARGB8888` byte-for-byte (zero-copy `mmap` rasterization). |

### 0.2 Desktop Service Binaries, Sockets, & Hardware Reality on `duck`

| Subsystem | Verified Binaries / Libraries | Live Runtime State on `duck` | Key Design Implication |
|---|---|---|---|
| **Hyprland IPC** | Compiled binaries at `/home/duck/projects/hyprland/build/Hyprland` & `/home/duck/projects/hyprland/build/hyprctl/hyprctl` (not in `$PATH`) | Headless server session (`$HYPRLAND_INSTANCE_SIGNATURE` unset; `Hyprland` binary supports Aquamarine `AQ_BACKEND=headless`) | Connect directly via Unix domain sockets (`.socket.sock` / `.socket2.sock`) with zero reliance on `hyprctl` in `$PATH`; auto-fallback when signature unset. |
| **Audio** | `/usr/bin/pactl` (16.1, `-f json` supported!), `/usr/bin/wpctl`, `/usr/bin/pw-cli`, `libpulse` 16.1 | **PulseAudio 16.1 active** at `/run/user/1000/pulse/native` (`auto_null` sink, 100%, unmuted); `wpctl status` fails (`Could not connect to PipeWire`) | **Use `pactl subscribe` + `pactl -f json list sinks` as primary backend** (works identically on native PulseAudio *and* `pipewire-pulse`), with `wpctl` secondary and mock tertiary. |
| **Session D-Bus** | `/usr/bin/busctl`, `/usr/bin/gdbus`, `/usr/bin/dbus-send`, `libdbus-1` 1.14.10, `libsystemd` 255 (`sd-bus`), `gio-2.0` 2.80.0 | Active at `DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus` | Direct D-Bus session transport works out-of-the-box right now on `duck`, even in headless SSH/T3 sessions. |
| **MPRIS Media** | Session D-Bus (`org.mpris.MediaPlayer2.*`) | 0 active players currently on session bus | Watch `NameOwnerChanged` dynamically; provide rich interactive demo track fallback when 0 players exist in demo/mock mode. |
| **Notifications** | `/usr/bin/notify-send`; `org.freedesktop.Notifications` registered as `(activatable)` (`xfce4-notifyd`) | Currently **unowned** on session bus | Calling `RequestName("org.freedesktop.Notifications", REPLACE_EXISTING \| ALLOW_REPLACEMENT)` claims the bus name *before* `xfce4-notifyd` activates, making real `notify-send` calls route straight into `react-shell`! |
| **Network** | `/usr/bin/nmcli`, `/sbin/ip`, `/sys/class/net/*` | `nmcli` reports `disconnected` / `eth0: unmanaged`; kernel `eth0` is **UP** (`carrier=1`, default route `46.224.34.227`), plus `tailscale0`, `wg0`, `docker0` | **Never rely solely on `nmcli`**. Pair NetworkManager (Tier 1, Wi-Fi SSID/signal) with kernel route + `/sys/class/net` + `ip monitor` (Tier 2, `systemd-networkd`/netplan/servers). |
| **Battery / Power** | `/sys/class/power_supply` (empty dir), `/usr/bin/upower` | `upower` `DisplayDevice` reports `power supply: no` (`battery-missing-symbolic`) | Expose `{ present: false, isDesktop: true }` cleanly on desktops/servers; simulate realistic battery state when `REACT_SHELL_MOCK=1`. |

---

## 1. Wayland Layer-Shell & Input Architecture

### 1.1 Native Boundary & Zero-CPU Event Loop Integration

`react-shell` runs React 19, `yoga-layout`, `@react-shell/animation`, and `@react-shell/services` inside **Bun 1.4.4**, backed by a single lean C shared library (`packages/native/build/libreact_shell_native.so`) loaded via `bun:ffi` (`dlopen`).

```mermaid
flowchart LR
  subgraph BunMain["Bun Main Thread (JS Event Loop)"]
    React["React 19 Reconciler"] --> Tree["Retained RenderTree + Yoga 3.2"]
    Anim["Frame-Clock Engine"] --> Tree
    Services["Linux Service Stores\n(Sockets / D-Bus / Subprocs)"] --> React
    HitTest["Pointer Hit-Tester &\nFocus / TextInput Controller"] --> React
    FFIBridge["@react-shell/native FFI Client"]
  end

  subgraph BunWorker["Dedicated Wayland Poller Worker"]
    Poll["libc poll(wl_fd, POLLIN, -1)\n+ rearm eventfd"]
  end

  subgraph NativeSO["libreact_shell_native.so (C11)"]
    WL["libwayland-client 1.24\nRegistry / Surfaces / Seat / Outputs"]
    SHM["memfd_create Double/Triple\nSHM Swapchain"]
    Cairo["Cairo 1.18 + PangoCairo 1.52\nARGB32 Paint Engine"]
    XKB["libxkbcommon 1.11\nKeymap + Compose State"]
    Ring["Packed Event Ring Buffer\n(RsEvent[256])"]
  end

  Poll -- "postMessage(revents)" --> FFIBridge
  FFIBridge -- "write(rearm_efd, 1)" --> Poll
  FFIBridge -- "rs_wl_dispatch_and_drain()" --> WL
  WL --> Ring --> HitTest
  WL -- "wl_surface.frame done(ms)" --> Anim
  Tree -- "flat command buffer" --> Cairo --> SHM --> WL
```

#### Empirically Verified Bun 1.4.4 FD Wakeup Architecture (Critical)
During local verification on `duck`, wrapping raw file descriptors (`pipe2` or `socketpair`) in Bun 1.4.4's `new node:net.Socket({ fd })` was found **not** to register readiness callbacks on Bun's uSockets loop (process exits silently without firing `'data'`). Conversely, `setInterval(..., 1)` would burn 3–5% idle CPU.

Instead, `@react-shell/native` uses a **Zero-CPU Worker `poll()` + `eventfd` Lockstep Bridge** (verified on `duck` with `<0.3 ms` wakeup overhead and `0.00%` idle CPU):
1. `rs_wl_get_fd(ctx)` returns `wl_display_get_fd(display)`, and `libc.eventfd(0, EFD_CLOEXEC)` creates a blocking `rearmFd`.
2. A lightweight Web `Worker` executes blocking `poll({ fd: wlFd, events: POLLIN }, 1, -1)` via `bun:ffi` (never reading bytes from `wlFd`).
3. When the compositor sends events (input, `configure`, `wl_buffer.release`, or `wl_surface.frame`), `poll()` wakes the worker, which calls `self.postMessage(revents)` (natively waking Bun's main JSC event loop) and immediately blocks on `read(rearmFd, &token, 8)`.
4. On the main thread, `onWaylandReadable()` executes `rs_wl_read_and_dispatch(ctx)`:
   ```c
   // Executed atomically on main thread — zero cross-thread prepare_read deadlock!
   while (wl_display_prepare_read(ctx->display) != 0) {
       wl_display_dispatch_pending(ctx->display);
   }
   struct pollfd pfd = { .fd = wl_display_get_fd(ctx->display), .events = POLLIN };
   if (poll(&pfd, 1, 0) > 0 && (pfd.revents & (POLLIN | POLLERR | POLLHUP))) {
       wl_display_read_events(ctx->display);
   } else {
       wl_display_cancel_read(ctx->display);
   }
   wl_display_dispatch_pending(ctx->display);
   ```
5. All Wayland listener callbacks push fixed-size 32-byte `RsEvent` structs into a contiguous C ring buffer (`ctx->events`), which JS reads directly as a zero-copy `DataView` / `Int32Array` via `toArrayBuffer(ptr, 0, count * 32)` — eliminating per-event C-to-JS callback overhead.
6. After processing events, ticking active surface frame clocks, painting dirty surfaces, and calling `wl_display_flush(ctx->display)`, the main thread writes `1ULL` to `rearmFd`, re-arming `poll(wlFd, -1)`.

Because `wl_display_prepare_read` is never held across asleep intervals, asynchronous main-thread wakeups (Hyprland socket events, D-Bus messages, clock timers) can safely mutate surfaces, request `wl_surface.frame`, and call `wl_display_flush()` at any instant.

---

### 1.2 Exact Wayland Protocol Bindings & Build Pipeline

#### Build Script (`packages/native/scripts/build.ts`)
```bash
PROTO_SYS="$(pkg-config --variable=pkgdatadir wayland-protocols)" # /usr/local/share/wayland-protocols on duck
PROTO_LOCAL="packages/native/protocols"                            # contains vendored wlr-layer-shell-unstable-v1.xml

for xml in \
  "$PROTO_LOCAL/wlr-layer-shell-unstable-v1.xml:wlr-layer-shell-unstable-v1" \
  "$PROTO_SYS/stable/xdg-shell/xdg-shell.xml:xdg-shell" \
  "$PROTO_SYS/stable/viewporter/viewporter.xml:viewporter" \
  "$PROTO_SYS/staging/fractional-scale/fractional-scale-v1.xml:fractional-scale-v1"
do
  src="${xml%%:*}"; name="${xml##*:}"
  wayland-scanner client-header "$src" "packages/native/gen/${name}-client-protocol.h"
  wayland-scanner private-code  "$src" "packages/native/gen/${name}-protocol.c"
done

gcc -O3 -shared -fPIC -Wall -Wextra -std=gnu11 \
  -Ipackages/native/gen \
  $(pkg-config --cflags wayland-client wayland-cursor cairo pangocairo xkbcommon) \
  packages/native/src/*.c packages/native/gen/*-protocol.c \
  -Wl,-rpath,/usr/local/lib/x86_64-linux-gnu \
  $(pkg-config --libs wayland-client wayland-cursor cairo pangocairo xkbcommon) \
  -o packages/native/build/libreact_shell_native.so
```

#### Global Registry Binding Table (`wl_registry`)

| Global Interface | Target Version | Required? | Bound Capabilities & Listeners |
|---|---|---|---|
| `wl_compositor` | `min(ver, 6)` (require `>= 4`) | Yes | `create_surface`, `create_region` (click-through input masks), `wl_surface.damage_buffer` (v4), `set_buffer_scale` (v3). |
| `wl_shm` | `min(ver, 1)` | Yes | `create_pool`; verify `WL_SHM_FORMAT_ARGB8888` (`0`) and `WL_SHM_FORMAT_XRGB8888` (`1`) via `format` event. |
| `wl_seat` | `min(ver, 8)` (require `>= 5`) | Yes | `capabilities` listener dynamically binds/releases `wl_pointer` (v5 `frame`, v8 `axis_value120`) and `wl_keyboard` (v4 `repeat_info`). |
| `wl_output` | `min(ver, 4)` | Yes (0..N) | Tracked in dynamic linked list keyed by `uint32_t global_name` for hotplug (`global_remove`). Listens to `geometry`, `mode`, `scale`, `name` (v4, e.g. `"DP-1"`, `"eDP-1"`), `description` (v4), and commits snapshot atomically on `done`. |
| `zwlr_layer_shell_v1` | `min(ver, 5)` (require `>= 2`) | Primary | `get_layer_surface`, `destroy` (v3); unlocks `zwlr_layer_surface_v1.set_layer` (v2), `keyboard_interactivity.on_demand` (v4), and `set_exclusive_edge` (v5). |
| `wp_viewporter` | `1` | Recommended | `get_viewport(wl_surface)` -> `wp_viewport.set_destination(logical_w, logical_h)` for fractional scaling. |
| `wp_fractional_scale_manager_v1` | `1` | Recommended | `get_fractional_scale(wl_surface)` -> `preferred_scale(scale120)` event (`effective_scale = scale120 / 120.0`). |
| `xdg_wm_base` | `min(ver, 6)` | Fallback / Popups | Replies `pong(serial)` to `ping(serial)`; supports `xdg_popup` menus anchored via `zwlr_layer_surface_v1.get_popup` and standalone `xdg_toplevel` preview mode when running under non-layer-shell compositors (e.g. GNOME Mutter). |

Startup performs **two synchronous roundtrips** (`wl_display_roundtrip`):
1. **Roundtrip 1**: Enumerate and bind all `wl_registry.global` objects (registering `wl_output`, `wl_seat`, `wl_shm` listeners).
2. **Roundtrip 2**: Receive initial `wl_output.{geometry,mode,scale,name,done}`, `wl_seat.capabilities`, and `wl_shm.format` events so React knows every monitor's exact name (`DP-1`, `HDMI-A-1`) and dimensions on its very first render!

---

### 1.3 `zwlr_layer_surface_v1` Lifecycle & Protocol Rules

`wlr-layer-shell-unstable-v1` strictly enforces protocol invariants; violating any of them causes the compositor to disconnect the client immediately:

```mermaid
stateDiagram-v2
  [*] --> Created: wl_compositor.create_surface +\nzwlr_layer_shell_v1.get_layer_surface
  Created --> InitialCommitPending: set_anchor / set_size / set_exclusive_zone /\nset_margin / set_keyboard_interactivity
  InitialCommitPending --> WaitingFirstConfigure: wl_surface.commit()\n(MUST NOT attach buffer!)
  WaitingFirstConfigure --> Configured: event configure(serial, w, h)
  Configured --> Mapped: ack_configure(serial) +\nattach(shm_buffer) + damage_buffer + commit()
  Mapped --> Configured: event configure(new_serial, new_w, new_h)\nor preferred_scale(scale120)
  Mapped --> Mapped: frame callback -> animate/paint ->\nattach + damage_buffer + commit()
  Mapped --> Unmapped: attach(NULL, 0, 0) + commit()\n(releases exclusive keyboard grab!)
  Unmapped --> WaitingFirstConfigure: re-apply state + buffer-less commit()
  Mapped --> Closed: event closed (output unplugged)
  Closed --> [*]: destroy layer_surface -> viewport -> wl_surface
```

#### Critical Protocol Invariants Enforced by `@react-shell/native`
1. **Zero-Dimension Opposite-Anchor Rule (`invalid_size` protection)**:
   - Passing `width = 0` in `zwlr_layer_surface_v1_set_size(ls, width, height)` asks the compositor to stretch width across the output. The protocol **requires** `anchor` to include `ANCHOR_LEFT | ANCHOR_RIGHT` (`4 | 8 = 12`) whenever `width == 0`, and `ANCHOR_TOP | ANCHOR_BOTTOM` (`1 | 2 = 3`) whenever `height == 0`.
   - `rs_surface_configure_props()` validates `(width == 0 && (anchor & 12) != 12)` before issuing the request, substituting a non-zero fallback (`max(1, yogaRootWidth)`) if violated.
2. **Initial Buffer-less Commit (`already_constructed` protection)**:
   - After `get_layer_surface` and double-buffered property setters, C calls `wl_surface_commit(s->wl_surface)` with **no buffer attached** and sets `s->state = RS_SURF_WAIT_CONFIGURE`. Any JS paint call while `state == RS_SURF_WAIT_CONFIGURE` records a dirty flag without attaching a buffer.
3. **`configure` Coalescing & `ack_configure` Ordering**:
   - If multiple `configure(serial, w, h)` events arrive in one dispatch batch, only the **latest** `serial`, `w`, and `h` are retained.
   - If the compositor reports `w == 0` or `h == 0` in `configure`, the client substitutes its own requested logical width/height (or Yoga intrinsic root size).
   - Right before committing the buffer formatted for the configured state, C sends `zwlr_layer_surface_v1_ack_configure(s->layer_surface, s->pending_serial)` and clears `s->has_pending_ack`.
4. **Fractional vs Integer HiDPI Scaling Pipeline**:
   - **When `wp_fractional_scale_v1` + `wp_viewporter` are available** (Hyprland, Sway 1.9+, KDE 6):
     - `scale = scale120 / 120.0` (e.g., `150 / 120 = 1.25`, `180 / 120 = 1.5`).
     - Physical buffer dimensions: `phys_w = (int)lround(logical_w * scale120 / 120.0)`, `phys_h = (int)lround(logical_h * scale120 / 120.0)`.
     - Keep `wl_surface_set_buffer_scale(wl_surface, 1)`.
     - Call `wp_viewport_set_destination(s->viewport, logical_w, logical_h)`.
     - Configure Cairo transform before painting: `cairo_scale(cr, (double)phys_w / logical_w, (double)phys_h / logical_h)` so all Yoga coordinates remain purely in crisp logical CSS pixels!
   - **Fallback (Integer Scale Only)**:
     - `scale = max_output_scale` (`wl_output.scale`, e.g., `1` or `2`), `phys_w = logical_w * scale`, `wl_surface_set_buffer_scale(wl_surface, scale)`.
5. **Click-Through Input Regions (`wl_region`)**:
   - Notification stacks or floating pill bars often occupy a `380×600` bounding box where gaps between cards are transparent (`alpha == 0`).
   - By default, Wayland routes pointer clicks across the *entire* `wl_surface` rectangle. `@react-shell/native` exposes `rs_surface_set_input_rects(surface_id, rects_ptr, count)`:
     - Passing `NULL` (`count = -1`) sets `wl_surface_set_input_region(wl_surface, NULL)` (full surface interactive).
     - Passing `count >= 0` constructs a `wl_region` via `wl_compositor_create_region`, adds each interactive card's logical bounding box (`wl_region_add`), calls `wl_surface_set_input_region`, and immediately destroys the temporary `wl_region` proxy. Transparent gaps become 100% click-through to underlying desktop windows!

---

### 1.4 Double/Triple-Buffered `wl_shm` Pool (`memfd_create` + `mmap`)

#### Exact Native Data Structures
```c
#define RS_MAX_SLOTS 3

typedef struct {
    struct wl_buffer *buffer;
    uint8_t          *pixels;       // Points into pool->map_base + offset
    size_t            offset;
    int32_t           width;        // Physical pixels
    int32_t           height;       // Physical pixels
    int32_t           stride;       // width * 4 (64-byte cache-line aligned if padded)
    bool              busy;         // Set true on wl_surface_attach, false on wl_buffer.release
    bool              retire_on_release;
    uint32_t          age;          // Frames elapsed since this slot was last painted (0 = virgin)
    cairo_surface_t  *cairo_surf;
    cairo_t          *cr;
} RsBufferSlot;

typedef struct {
    int               memfd;        // memfd_create("react-shell-shm", MFD_CLOEXEC | MFD_ALLOW_SEALING)
    uint8_t          *map_base;     // mmap(NULL, capacity, PROT_READ | PROT_WRITE, MAP_SHARED, memfd, 0)
    size_t            capacity;
    struct wl_shm_pool *wl_pool;
    int               allocated_slots; // Starts at 2 (double-buffered); promotes lazily to 3
    RsBufferSlot      slots[RS_MAX_SLOTS];
} RsShmSwapchain;
```

#### Allocation, Promotion, Damage, & Resize Rules
1. **Anonymous Shared Memory Creation**:
   - `int fd = memfd_create("react-shell-shm", MFD_CLOEXEC | MFD_ALLOW_SEALING);`
   - Stride: `stride = ((phys_w * 4) + 63) & ~63;` (64-byte alignment maximizes Pixman AVX2 SIMD throughput inside Cairo!).
   - Initial pool size allocates **2 slots** (`capacity = 2 * stride * phys_h`), sets `ftruncate(fd, capacity)`, applies `fcntl(fd, F_ADD_SEALS, F_SEAL_SHRINK)` (compositors require `F_SEAL_SHRINK` safety against `SIGBUS`), `mmap`s `MAP_SHARED`, and instantiates `wl_shm_create_pool(shm, fd, capacity)`.
2. **Lazy 2 -> 3 Slot Promotion (Triple-Buffering on Demand)**:
   - On `acquire_free_slot(swapchain)`: scans `0 .. allocated_slots - 1` for `!slot->busy`.
   - If slots `0` and `1` are both still held by the compositor (`busy == true`) when a `wl_surface.frame` callback arrives (common on 120Hz Hyprland direct-compositing transitions) and `allocated_slots == 2`:
     - Expands `ftruncate(memfd, 3 * slot_bytes)`, calls `wl_shm_pool_resize(wl_pool, new_cap)`, remaps via `mremap(map_base, old_cap, new_cap, MREMAP_MAYMOVE)` (updating `slots[0..1].pixels` and recreating lightweight `cairo_image_surface_create_for_data` headers if base moved), creates `slots[2]`, and increments `allocated_slots = 3`.
   - For static/60Hz surfaces (like a clock bar), memory usage stays strictly at 2 buffers (`1920 × 44 × 4 × 2 ≈ 675 KiB`!).
3. **Buffer Age & Partial Damage (`wl_surface_damage_buffer`)**:
   - Every committed frame increments `age` on all valid slots and sets `committed_slot->age = 1`.
   - Each surface tracks `damage_history[3]` (bounding union of physical dirty rects for the last 2 frames).
   - When acquiring a slot:
     - If `slot->age == 0` (newly allocated/resized): `effective_damage = full_surface_rect`.
     - If `slot->age == 1` (reused immediately): `effective_damage = current_dirty_rect`.
     - If `slot->age == 2` (standard ping-pong double buffer): `effective_damage = union(current_dirty_rect, damage_history[1])`.
     - If `slot->age == 3` (triple buffer): `effective_damage = union(current_dirty_rect, damage_history[1], damage_history[2])`.
   - Cairo sets `cairo_rectangle(cr, eff.x, eff.y, eff.w, eff.h); cairo_clip(cr);`, clears the clipped region with `CAIRO_OPERATOR_CLEAR`, repaints intersecting render nodes, and commits:
     ```c
     wl_surface_attach(s->wl_surface, slot->buffer, 0, 0);
     wl_surface_damage_buffer(s->wl_surface, eff.x, eff.y, eff.w, eff.h);
     slot->busy = true;
     if (s->needs_next_frame_cb && !s->frame_cb) {
         s->frame_cb = wl_surface_frame(s->wl_surface);
         wl_callback_add_listener(s->frame_cb, &rs_frame_listener, s);
     }
     wl_surface_commit(s->wl_surface);
     ```
4. **Safe Live Resize**:
   - When `configure` changes dimensions (e.g. notification stack grows from `110px` to `220px` height), free slots in the old swapchain are destroyed immediately; any `busy` slot sets `retire_on_release = true` so its `wl_buffer.release` callback calls `wl_buffer_destroy` and `munmap`/`close` once the last busy slot releases. A fresh swapchain is created immediately without stalling a single frame.

---

### 1.5 Multi-Surface Manager in a Single Wayland Connection

`SurfaceManager` (`@react-shell/core`) multiplexes an arbitrary number of declarative `<LayerSurface>` roots over **one** `wl_display`, **one** `wl_seat`, and **one** Bun event loop.

#### Declarative Surface JSX API & Canonical Desktop Shell Topology
```tsx
export function DesktopShell() {
  const [launcherOpen, setLauncherOpen] = useState(false);
  const { notifications } = useNotifications();
  const outputs = useWaylandOutputs(); // Reactive multi-monitor hotplug list!

  return (
    <>
      {/* 1. Per-Monitor Top Status Bar */}
      {outputs.map((output) => (
        <LayerSurface
          key={output.name}
          namespace="react-shell-bar"
          output={output.name}
          layer="top"
          anchor={["top", "left", "right"]}
          height={44}
          exclusiveZone={44}
          keyboardInteractivity="none"
        >
          <TopBar output={output} onOpenLauncher={() => setLauncherOpen(true)} />
        </LayerSurface>
      ))}

      {/* 2. Modal Application Launcher Overlay */}
      <LayerSurface
        namespace="react-shell-launcher"
        visible={launcherOpen}
        layer="overlay"
        anchor={["top", "bottom", "left", "right"]}
        exclusiveZone={-1}
        keyboardInteractivity={launcherOpen ? "exclusive" : "none"}
        onEscape={() => setLauncherOpen(false)}
      >
        <LauncherModal open={launcherOpen} onClose={() => setLauncherOpen(false)} />
      </LayerSurface>

      {/* 3. Top-Right Notification Toast Stack */}
      <LayerSurface
        namespace="react-shell-notifications"
        visible={notifications.length > 0}
        layer="overlay"
        anchor={["top", "right"]}
        width={384}
        height={Math.min(720, notifications.length * 108 + 24)}
        exclusiveZone={0} // Automatically positioned below the 44px exclusive top bar!
        margin={{ top: 12, right: 12, bottom: 0, left: 0 }}
        keyboardInteractivity="none"
        inputRegion="auto-cards" // Click-through gaps between toast cards
      >
        <NotificationStack items={notifications} />
      </LayerSurface>
    </>
  );
}
```

#### Concrete Protocol Bitmasks for Canonical Surfaces

| Surface Role | `layer` Enum | `anchor` Bitmask (`T=1, B=2, L=4, R=8`) | `set_size(w, h)` | `exclusive_zone` | `keyboard_interactivity` | Visibility Strategy |
|---|---|---|---|---|---|---|
| **Top Bar** | `TOP` (`2`) | `1 \| 4 \| 8 = 13` | `(0, 44)` | `44` | `NONE` (`0`) | Persistent per `wl_output`; destroyed cleanly on `wl_registry.global_remove` or `layer_surface.closed`. |
| **Launcher** | `OVERLAY` (`3`) | `1 \| 2 \| 4 \| 8 = 15` (full-screen dim backdrop) or `0` (centered `(640, 420)`) | `(0, 0)` or `(640, 420)` | `-1` (covers bar) or `0` | `EXCLUSIVE` (`1`) while open; `NONE` (`0`) during exit fade | Keep `wl_surface` alive; on close animation complete, set `keyboard_interactivity(0)` and `wl_surface_attach(NULL, 0, 0) + commit()` to unmap instantaneously on next open! |
| **Notifications** | `OVERLAY` (`3`) | `1 \| 8 = 9` | `(384, H_stack)` | `0` (respects bar's `44px` zone) | `NONE` (`0`) (`ON_DEMAND` `2` only if inline-reply input focused) | Unmapped (`attach(NULL)`) when stack is empty (`0` compositor overhead); mapped on first notification arrival. |

---

### 1.6 Pointer Hit-Testing & Keyboard / Text Input (`xkbcommon`)

#### Pointer Protocol Grouping & Hit-Testing Against Yoga + Animated Transforms
Wayland sends pointer updates as discrete sub-events (`enter`, `leave`, `motion`, `button`, `axis`, `axis_source`, `axis_value120`) terminated by `wl_pointer.frame()` (v5+). The C layer accumulates sub-events into a `PendingPointerFrame` and emits an atomic `RS_EVENT_POINTER_FRAME` into the ring buffer upon `wl_pointer.frame()`.

Each `wl_surface` has its user-data pointer (`wl_surface_set_user_data`) set to its `RsSurface*` (`uint32_t surface_id`), so `wl_pointer.enter(serial, wl_surface, sx, sy)` immediately identifies the active `SurfaceRoot` in $O(1)$ time and records `enter_serial` for `wl_pointer_set_cursor()`.

##### Transform-Aware Hit-Test Algorithm (`@react-shell/core/src/input/hitTest.ts`)
Because `@react-shell/animation` mutates `translateX`, `translateY`, `scaleX`, `scaleY`, and `rotate` directly on `RenderNode.animatedProps` without mutating Yoga layout boxes, hit-testing inverts each node's active visual transform:

```ts
export function hitTestNode(
  node: RenderNode,
  parentX: number,
  parentY: number,
): RenderNode | null {
  if (node.style.display === "none" || node.effectiveOpacity <= 0.001) return null;
  if (node.props.pointerEvents === "none") return null;

  // 1. Convert parent-relative coordinates into node-local space (accounting for scroll + animation)
  const layout = node.layout; // Computed by Yoga: { left, top, width, height }
  let localX = parentX - layout.left - node.animTranslateX;
  let localY = parentY - layout.top - node.animTranslateY;

  // Invert scale/rotation around node center (transformOrigin: 50% 50%)
  if (node.animScaleX !== 1 || node.animScaleY !== 1 || node.animRotateRad !== 0) {
    const cx = layout.width * 0.5;
    const cy = layout.height * 0.5;
    let dx = localX - cx;
    let dy = localY - cy;
    if (node.animRotateRad !== 0) {
      const cos = Math.cos(-node.animRotateRad);
      const sin = Math.sin(-node.animRotateRad);
      const rx = dx * cos - dy * sin;
      dy = dx * sin + dy * cos;
      dx = rx;
    }
    localX = cx + dx / (node.animScaleX || 1e-6);
    localY = cy + dy / (node.animScaleY || 1e-6);
  }

  const insideSelf =
    localX >= 0 &&
    localX <= layout.width &&
    localY >= 0 &&
    localY <= layout.height &&
    isInsideRoundedRect(localX, localY, layout.width, layout.height, node.effectiveBorderRadius);

  // Respect overflow: 'hidden' / 'scroll' clip boundary before descending into children
  if ((node.style.overflow === "hidden" || node.style.overflow === "scroll") && !insideSelf) {
    return null;
  }

  // 2. Test children in reverse paint order (highest zIndex / last sibling first)
  if (node.props.pointerEvents !== "box-only" && node.paintOrderedChildren.length > 0) {
    const childQueryX = localX + node.scrollLeft;
    const childQueryY = localY + node.scrollTop;
    for (let i = node.paintOrderedChildren.length - 1; i >= 0; i--) {
      const hit = hitTestNode(node.paintOrderedChildren[i], childQueryX, childQueryY);
      if (hit) return hit;
    }
  }

  if (node.props.pointerEvents === "box-none") return null;
  return insideSelf ? node : null;
}
```

##### Pointer Event Dispatch State Machine
- **Hover (`enter` / `leave` / `motion`)**: Computes ancestor chain `path = [root, ..., hitTarget]`, diffs against `prevHoverPath` around their Lowest Common Ancestor (LCA):
  - Fires `onPointerLeave` / `onHoverEnd` from `prevTarget` up to (excluding) LCA (non-bubbling).
  - Fires `onPointerEnter` / `onHoverStart` from child-of-LCA down to `hitTarget` (non-bubbling).
  - Updates Wayland hardware cursor via `rs_set_cursor(ctx, resolvedCursorShape)` (`"default"` -> `left_ptr`, `"pointer"` -> `hand2`, `"text"` -> `xterm`) whenever the deepest cursor style changes!
- **Press & Click (`BTN_LEFT = 0x110`, `BTN_RIGHT = 0x111`, `BTN_MIDDLE = 0x112`)**:
  - `WL_POINTER_BUTTON_STATE_PRESSED`: sets `pointerCapture.set(button, hitTarget)`, bubbles `onPointerDown` + triggers `onPressIn` (and focuses `<TextInput>` if focusable).
  - `WL_POINTER_BUTTON_STATE_RELEASED`: bubbles `onPointerUp` + `onPressOut` on captured node; if `hitTarget` is still equal to or a descendant of `capturedNode`, bubbles `onClick` / `onPress` (or `onContextMenu` for `BTN_RIGHT`).
- **Scroll (`wl_pointer.axis` + `axis_value120`)**:
  - Bubbles `WheelEvent { deltaX, deltaY, discreteSteps }` from `hitTarget` upward until a `<ScrollView>` consumes it (clamping `scrollTop` to `[0, contentHeight - viewportHeight]` and marking paint dirty).

#### Keyboard Pipeline (`xkbcommon` + Key Repeat + Launcher `<TextInput>`)
1. **`wl_keyboard.keymap(format, fd, size)`**:
   - `char *map = mmap(NULL, size, PROT_READ, MAP_PRIVATE, fd, 0);` (Note: Wayland v7+ passes read-only sealed FDs requiring `MAP_PRIVATE`).
   - Compiles `xkb_keymap_new_from_string(xkb_ctx, map, XKB_KEYMAP_FORMAT_TEXT_V1, XKB_KEYMAP_COMPILE_NO_FLAGS)`, immediately `munmap(map, size)` + `close(fd)`, creates `xkb_state_new(keymap)`, and initializes `xkb_compose_table_new_from_locale(xkb_ctx, getenv("LC_ALL") ?: "en_US.UTF-8", ...)` for dead-key composition.
2. **`wl_keyboard.modifiers(serial, depressed, latched, locked, group)`**:
   - Calls `xkb_state_update_mask(xkb_state, depressed, latched, locked, 0, 0, group)` and caches bitflags: `MOD_SHIFT (1)`, `MOD_CTRL (2)`, `MOD_ALT (4)`, `MOD_SUPER (8)`.
3. **`wl_keyboard.key(serial, time, evdev_key, state)`**:
   - XKB keycode is `xkb_keycode_t kc = evdev_key + 8;`.
   - `xkb_keysym_t sym = xkb_state_key_get_one_sym(xkb_state, kc);`
   - Feeds `sym` through `xkb_compose_state_feed` on `PRESSED`; extracts UTF-8 via `xkb_compose_state_get_utf8` (if composed) or `xkb_state_key_get_utf8(xkb_state, kc, utf8_buf, 16)` (filtering control bytes `< 0x20` and `0x7F`).
   - Emits `RS_EVENT_KEY` (`surface_id`, `keysym`, `modifiers`, `pressed`, `utf8[16]`).
4. **Client-Side Key Repeat (`wl_keyboard.repeat_info(rate, delay)`)**:
   - Wayland compositors **do not** send repeated `key` events; clients run their own repeat timer using `delay` (typically `250–400 ms`) and `rate` (`25–35 keys/sec`, or disabled if `rate == 0`).
   - When `xkb_keymap_key_repeats(keymap, kc)` is true on `PRESSED`, JS schedules a `setTimeout(..., delay)` chaining into `setInterval(..., 1000 / rate)` that re-dispatches the `KeyEvent { repeat: true }`. The timer is cleared immediately on matching key `RELEASED`, any new repeatable key `PRESSED`, or `wl_keyboard.leave`!
5. **Launcher Focus & `<TextInput>` Controller**:
   - When `LayerSurface` enters `keyboardInteractivity="exclusive"` and receives `wl_keyboard.enter`, `FocusManager` auto-focuses the surface's `autoFocus` `<TextInput>`.
   - `<TextInput>` handles UTF-8 grapheme insertion (`Intl.Segmenter`), cursor caret blinking (530ms timer, paused during typing), `Backspace`, `Ctrl+Backspace` / `Ctrl+W` (previous word delete), `Ctrl+U` (clear query), `Delete`, `ArrowLeft` / `ArrowRight` (+ `Ctrl` word jump + `Shift` selection), `Home` / `End`, `Ctrl+A`, while delegating `ArrowUp`, `ArrowDown`, `Tab`, `Enter`, and `Escape` to the Launcher result list!

---

## 2. Frame-Clock Animation Engine (`@react-shell/animation`)

### 2.1 Public API Design (Reanimated + Framer Motion Ergonomics)

`@react-shell/animation` provides two composable layers over one unified retained-tree driver core:
1. **Low-level Zero-Overhead Primitives** (`useSharedValue`, `withSpring`, `withTiming`, `useAnimatedStyle`, `<Animated.View>`).
2. **High-level Declarative Components** (`<MotionView>`, `<MotionText>`, `<AnimatePresence>`) compiled directly down to `SharedValue`s without React re-renders.

```ts
// Core Primitives
export interface SharedValue<T = number> {
  value: T;                     // Reading returns current value; assigning T | AnimationDescriptor starts/snaps
  readonly velocity: number;    // Instantaneous velocity (units/sec) preserved across interruptions!
  addListener(fn: (v: T) => void): () => void;
}

export interface SpringConfig {
  stiffness?: number;           // Default: 320 (snappy desktop UI)
  damping?: number;             // Default: 28
  mass?: number;                // Default: 1
  velocity?: number;            // Overrides inherited SharedValue.velocity if explicitly provided
  overshootClamping?: boolean;  // Default: false
  restDisplacementThreshold?: number; // Default: 0.25 (px) or 0.001 (unitless opacity/scale)
  restSpeedThreshold?: number;        // Default: 1.5 (units/sec)
}

export interface TimingConfig {
  duration?: number;            // ms, Default: 200
  easing?: (t: number) => number; // Default: Easing.bezier(0.22, 1, 0.36, 1) (quintic out)
}

export function useSharedValue<T extends AnimatableValue>(initial: T): SharedValue<T>;
export function withSpring<T extends number | string>(target: T, config?: SpringConfig, onComplete?: (finished: boolean) => void): T;
export function withTiming<T extends number | string>(target: T, config?: TimingConfig, onComplete?: (finished: boolean) => void): T;
export function withDelay<T>(delayMs: number, animation: T): T;
export function withSequence<T>(...animations: T[]): T;
export function withRepeat<T>(animation: T, numberOfReps?: number, reverse?: boolean): T;
export function cancelAnimation<T>(sharedValue: SharedValue<T>): void;

export function useAnimatedStyle(
  updater: () => AnimatedViewStyle,
  deps?: DependencyList,
): AnimatedStyleHandle;

// Declarative Motion Component & Enter/Exit Orchestrator
export interface MotionProps extends ViewProps {
  initial?: AnimatedViewStyle | false;
  animate?: AnimatedViewStyle;
  exit?: AnimatedViewStyle;
  whileHover?: AnimatedViewStyle;
  whilePress?: AnimatedViewStyle;
  transition?: TransitionSpec; // { type: 'spring', stiffness: 380, damping: 30 } | { type: 'timing', duration: 180 }
}
```

#### Concrete Usage in Desktop Shell Widgets
```tsx
// 1. Zero-reconcile Workspace Active Pill Indicator (SharedValue + RK4 Spring)
function WorkspaceIndicator({ activeX, activeWidth }: { activeX: number; activeWidth: number }) {
  const x = useSharedValue(activeX);
  const w = useSharedValue(activeWidth);

  useEffect(() => {
    x.value = withSpring(activeX, { stiffness: 420, damping: 32 });
    w.value = withSpring(activeWidth, { stiffness: 420, damping: 32 });
  }, [activeX, activeWidth]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
    width: w.value,
  }));

  return <Animated.View style={[styles.pillBackdrop, indicatorStyle]} />;
}

// 2. Notification Toast Enter/Exit with <AnimatePresence> + <MotionView>
function NotificationStack({ items }: { items: ShellNotification[] }) {
  return (
    <AnimatePresence mode="popLayout">
      {items.map((item) => (
        <MotionView
          key={item.id}
          initial={{ opacity: 0, translateX: 64, scale: 0.94 }}
          animate={{ opacity: 1, translateX: 0, scale: 1 }}
          exit={{ opacity: 0, translateX: 80, scale: 0.92 }}
          whileHover={{ scale: 1.015 }}
          transition={{ type: "spring", stiffness: 360, damping: 28 }}
          style={styles.toastCard}
        >
          <ToastContent item={item} />
        </MotionView>
      ))}
    </AnimatePresence>
  );
}
```

---

### 2.2 VSync Execution Model: Bypassing React Reconciliation

The single biggest failure mode of JS UI shells is calling `setState()` at 60–120Hz, forcing React Fiber tree traversal, object allocation, GC pauses, and full Yoga relayout on every frame.

`@react-shell/animation` **completely decouples frame-clock ticks from React**:

```mermaid
sequenceDiagram
  participant React as React 19 Fiber
  participant SV as SharedValue / Driver
  participant Sched as Surface FrameScheduler
  participant Node as Retained RenderNode
  participant Yoga as Yoga 3.2 (Optional)
  participant Cairo as Cairo+Pango / wl_surface

  Note over React,Node: 1. State event occurs ONCE (e.g. Workspace 1 -> 3)
  React->>SV: x.value = withSpring(104, { stiffness: 420, damping: 32 })
  SV->>Sched: registerDriver(driver) -> armFrameCallback(surfaceId)
  Sched->>Cairo: wl_surface_frame(wl_surface) + commit

  loop Every Hardware VSync (8.33ms @ 120Hz / 16.67ms @ 60Hz) — ZERO React Calls!
    Cairo-->>Sched: wl_callback.done(timestamp_ms)
    Sched->>SV: driver.step(dt) -> updates _value & _velocity (RK4)
    SV->>Node: run bound StyleComputer() -> mutates node.animatedProps
    alt Paint-Only Mutation (translateX/Y, scale, opacity, bg, radius)
      Node->>Cairo: Union(prevBounds, nextBounds) -> damage_buffer + repaint (<90 µs)
    else Layout-Affecting Mutation (width, height, padding, margin)
      Node->>Yoga: yogaNode.setWidth(...) -> root.calculateLayout() (~3.5 µs)
      Yoga->>Cairo: damage_buffer + repaint
    end
    alt activeDrivers.size > 0
      Sched->>Cairo: Request next wl_surface_frame() + wl_surface_commit()
    else All animations settled!
      Sched->>Cairo: Final resting wl_surface_commit() (NO wl_surface_frame!)
      Note over Sched,Cairo: Process enters kernel poll(-1) sleep -> 0.00% CPU!
    end
  end
```

#### Automatic Dependency Tracking & Fast-Path Property Classification
1. **Dependency Subscription Without Proxies**:
   - Before invoking a `useAnimatedStyle` `updater()` closure on mount (or when `deps` change), `FrameScheduler` sets a global `currentTrackingStyleComputer = computer`.
   - Every `SharedValue.value` getter checks `if (currentTrackingStyleComputer) this.computers.add(currentTrackingStyleComputer);`.
   - When `SharedValue` advances during `FrameScheduler.tick()`, it marks only its subscribed `StyleComputer`s dirty — $O(K)$ where $K$ is the exact count of actively animating nodes (typically 1–5 nodes!).
2. **Two-Tier Mutation Pipeline on `RenderNode`**:
   - **Tier A — Paint/Transform Only (Zero React, Zero Yoga)**:
     - Properties: `translateX`, `translateY`, `scale`, `scaleX`, `scaleY`, `rotate`, `opacity`, `backgroundColor`, `borderColor`, `borderRadius`, `color`, `shadowOpacity`.
     - Action: Updates `RenderNode` fields in-place, records `dirtyDamageRect = union(node.prevScreenRect, node.computeScreenRect())` on the owning `SurfaceRoot`, and schedules Cairo rasterization.
   - **Tier B — Layout Geometry (Zero React, Direct Yoga Pass)**:
     - Properties: `width`, `height`, `minHeight`, `maxHeight`, `margin*`, `padding*`, `gap`, `flexGrow`.
     - Action: Calls `node.yogaNode.setWidth(val)` directly in C++/WASM Yoga without touching React props, marks `surface.layoutDirty = true`, runs `surface.yogaRoot.calculateLayout(w, h, LTR)` (`~0.0035 ms` verified on `duck`!), and paints!
3. **Web Parity (`@react-shell/web`)**:
   - The exact same `FrameScheduler` abstracts its clock source behind `ClockBackend`:
     - **Wayland Backend**: Per-surface `wl_surface.frame` callback (`timestamp_ms` from compositor hardware page-flip clock — supports mixed 60Hz + 144Hz multi-monitor setups natively!). If a surface is occluded (compositor withholds `wl_surface.frame`), animations pause rasterization automatically and catch up cleanly via elapsed timestamp when uncovered.
     - **Web Backend**: `window.requestAnimationFrame(ts => scheduler.tick(ts))`, writing Tier A/B mutations directly to DOM `element.style.transform` / `element.style.opacity` (bypassing `react-dom` reconciliation identically!).
4. **`<AnimatePresence>` Lifecycle Hook into Reconciler**:
   - `<AnimatePresence>` tracks child keys across renders. When a child key disappears, `<AnimatePresence>` keeps a frozen React clone mounted in an exiting slot (or intercepts `removeChild` via `ExitRegistry` context on the `RenderNode`), triggers `MotionView`'s `exit` targets on its `SharedValue`s, and unmounts the node only inside the `Promise.all(exitDrivers).then(...)` completion callback (with `cancelAnimation` instant resurrection if the same key re-enters mid-exit!).

#### Performance & CPU Budget (120Hz Target)

| Phase per 120Hz Frame (`8,333 µs` budget) | Idle (`0` active drivers) | Paint-Only Spring (`3` nodes) | Layout + Paint Spring (`3` nodes) |
|---|---|---|---|
| Wayland FD dispatch + ring buffer drain | `0 µs` (asleep in `poll`) | `~12 µs` | `~12 µs` |
| RK4 spring step + `StyleComputer` eval | `0 µs` | `~4 µs` | `~5 µs` |
| Yoga layout pass (`yoga-layout` 3.2) | `0 µs` | **`0 µs` (skipped)** | `~4 µs` |
| Cairo + Pango partial-damage raster + `commit` | `0 µs` | `~65 µs` | `~110 µs` |
| **Total Main-Thread Time / Frame** | **`0 µs`** | **`~81 µs`** | **`~131 µs`** |
| **Single-Core CPU Utilization @ 120fps** | **`0.00%`** | **`~0.97%`** | **`~1.57%`** |

---

### 2.3 Physics & Timing Curve Mathematics

#### RK4 Damped Harmonic Oscillator Spring (Velocity-Continuous)
A spring with mass $m$, stiffness $k$, and viscous damping $c$ pulled toward target $x^*$ obeys:
$$a(x, v) = \frac{d^2 x}{dt^2} = -\frac{k}{m}(x - x^*) - \frac{c}{m}v$$

Why **4th-Order Runge-Kutta (RK4)** over basic Euler? At 60Hz (`dt = 16.67ms`) with snappy desktop UI stiffness (`k = 500..700, m = 1, c = 35`), semi-implicit Euler exhibits noticeable phase/damping error across 60Hz vs 120Hz monitors, whereas RK4 has $O(\Delta t^5)$ local truncation error (frame-rate independent trajectories across 60Hz, 120Hz, and 144Hz!) at a cost of just 12 floating-point multiplies:

```ts
export function stepSpringRK4(
  state: { x: number; v: number },
  target: number,
  cfg: Required<SpringConfig>,
  rawDtSec: number,
): boolean /* settled */ {
  // Clamp dt to 64ms max so sleep/resume or debugger pauses never explode velocity
  let remaining = Math.min(Math.max(rawDtSec, 0.0001), 0.064);
  const invMass = 1.0 / cfg.mass;
  const k = cfg.stiffness * invMass;
  const c = cfg.damping * invMass;

  // Sub-step if dt > 16.7ms (guarantees unconditional stability even up to k = 2000)
  const MAX_STEP = 1 / 60;
  let x = state.x;
  let v = state.v;

  while (remaining > 1e-7) {
    const h = Math.min(remaining, MAX_STEP);
    remaining -= h;
    const prevX = x;

    const a1 = -k * (x - target) - c * v;
    const v1 = v;

    const x2 = x + 0.5 * h * v1;
    const v2 = v + 0.5 * h * a1;
    const a2 = -k * (x2 - target) - c * v2;

    const x3 = x + 0.5 * h * v2;
    const v3 = v + 0.5 * h * a2;
    const a3 = -k * (x3 - target) - c * v3;

    const x4 = x + h * v3;
    const v4 = v + h * a3;
    const a4 = -k * (x4 - target) - c * v4;

    x += (h / 6.0) * (v1 + 2.0 * v2 + 2.0 * v3 + v4);
    v += (h / 6.0) * (a1 + 2.0 * a2 + 2.0 * a3 + a4);

    if (cfg.overshootClamping) {
      if ((prevX < target && x > target) || (prevX > target && x < target)) {
        x = target;
        v = 0;
        break;
      }
    }
  }

  if (
    Math.abs(x - target) <= cfg.restDisplacementThreshold &&
    Math.abs(v) <= cfg.restSpeedThreshold
  ) {
    state.x = target;
    state.v = 0;
    return true;
  }

  state.x = x;
  state.v = v;
  return false;
}
```

- **Velocity Continuity on Interruption**: When `sv.value = withSpring(newTarget)` executes while `sv` is already moving (even if previously driven by `withTiming` — where instantaneous finite-difference velocity `v = (x_now - x_prev) / dt` is tracked on `SharedValue._velocity`!), the new `SpringDriver` initializes `{ x: sv._value, v: cfg.velocity ?? sv._velocity }`. Rapidly hovering across 5 dock/workspace items curves smoothly without a single velocity discontinuity.

#### Cubic-Bezier Timing Solver & OKLab Color Interpolation
- **`Easing.bezier(x1, y1, x2, y2)`**: Precomputes an 11-entry uniform spline table on creation (`0.0, 0.1, ..., 1.0`), interpolates an initial parameter guess $u_0$ for progress $p \in [0, 1]$, then refines $B_x(u) = p$ with **4 Newton-Raphson iterations** ($u_{n+1} = u_n - (B_x(u_n) - p) / B'_x(u_n)$), falling back to 8-step bisection when $|B'_x(u)| < 10^{-6}$, and evaluates $B_y(u)$. Accuracy: $< 10^{-7}$ in `<40 ns`.
- **Color Interpolation (`withSpring("#38bdf8")` / `interpolateColor`)**: Parses hex/rgb/rgba/hsl strings once at animation start into **linear premultiplied OKLab `(L, a, b, alpha)`** 4-vectors, runs 4 scalar spring/timing channels in parallel, and packs back to `0xAARRGGBB` / CSS `rgba(...)` on each frame — eliminating muddy dark midpoints when cross-fading vibrant accent colors.

---

## 3. Linux Desktop Services as React Hooks (`@react-shell/services`)

### 3.1 Unified Reactive Store Architecture (`Zero-Polling`)

Every desktop service in `@react-shell/services` implements a shared `ExternalServiceStore<T>` contract consumed by React 19's `useSyncExternalStore`:

```ts
export interface ServiceStore<TSnapshot, TActions = Record<string, never>> {
  getSnapshot(): TSnapshot;
  subscribe(listener: () => void): () => void; // Reference-counted lazy start/stop!
  readonly actions: TActions;
  dispose(): void;
}
```

1. **Multiplexed Singleton Connections**: Whether 1 or 12 components call `useHyprlandWorkspaces()`, exactly **one** Unix socket connection exists.
2. **Lazy Ref-Counted Lifecycle**: Connection opens when subscriber count transitions `0 -> 1`, and tears down cleanly (with a 500ms grace timer for React StrictMode remounts) when count transitions `1 -> 0`.
3. **Fault-Tolerant Supervision**: Socket/daemon disconnects trigger exponential-backoff reconnection (`100ms -> 250ms -> 500ms -> 2000ms` cap) without throwing uncaught exceptions or unmounting the shell.
4. **Structural Sharing**: Snapshots only allocate a new object reference (and notify React) when relevant fields actually change by value.

---

### 3.2 `useHyprlandWorkspaces()` & `useHyprlandActiveWindow()`

Connects directly to Hyprland's IPC Unix domain sockets using `node:net.createConnection({ path })` — **zero `hyprctl` subprocesses, zero polling**.

#### Socket Path Resolution
Hyprland `>= 0.40` places sockets under `$XDG_RUNTIME_DIR/hypr`, while older releases used `/tmp/hypr`:
1. `${process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.() ?? 1000}`}/hypr/${HIS}/.socket.sock` (and `.socket2.sock`)
2. Fallback: `/tmp/hypr/${HIS}/.socket.sock` (and `.socket2.sock`), where `HIS = process.env.HYPRLAND_INSTANCE_SIGNATURE`.

#### Protocol Wire Format & Synchronization Pipeline
- **Control Socket (`.socket.sock`, Request/Response)**:
  - Each request opens a fast local stream connection, writes the command string (no trailing newline required), reads all chunks until `EOF`, and parses JSON:
    - Initial hydration batch (`Promise.all`): `"j/monitors"`, `"j/workspaces"`, `"j/activeworkspace"`, `"j/activewindow"`.
    - Dispatch commands: `"dispatch workspace 3"`, `"dispatch workspace r+1"`, `"dispatch movetoworkspace 4"`, `"dispatch togglespecialworkspace"`.
- **Event Socket (`.socket2.sock`, Persistent Push Stream)**:
  - Streams UTF-8 lines formatted strictly as `EVENT_NAME>>PAYLOAD\n`.
  - **Chunk Framing**: TCP/Unix stream `data` events frequently split mid-line or bundle 4–6 events together during rapid workspace switching. A line-accumulator (`buffer += decoder.decode(chunk, { stream: true })`, splitting on `\n`) parses every complete line and batches synchronous state updates via `queueMicrotask(flushSnapshot)` so bursts of `(workspacev2 + focusedmonv2 + activewindowv2)` produce **one** React render!

#### Handled `.socket2.sock` Events
| Event Signature | Action in `HyprlandServiceStore` |
|---|---|
| `workspacev2>>ID,NAME` (fallback `workspace>>NAME`) | Sets `activeWorkspaceId = Number(ID)` on the currently focused monitor (`O(1)` incremental update — zero re-query!). |
| `focusedmonv2>>MON_NAME,WS_ID` (`focusedmon>>MON,WS_NAME`) | Updates `focusedMonitor = MON_NAME` and that monitor's `activeWorkspaceId`; clears `urgent` flag on target workspace. |
| `createworkspacev2>>ID,NAME` | Inserts workspace `{ id, name, monitor: focusedMonitor, windows: 0, urgent: false }` sorted ascending by `id` (filtering negative special workspace IDs unless `includeSpecial: true`). |
| `destroyworkspacev2>>ID,NAME` | Removes workspace `ID` from snapshot. |
| `moveworkspacev2>>ID,NAME,MON_NAME` | Reassigns workspace `ID`'s `monitor` field across multi-monitor bars. |
| `renameworkspace>>ID,NEW_NAME` | Updates workspace `name` in-place. |
| `activewindow>>CLASS,TITLE` & `activewindowv2>>0xADDR` | Updates `useHyprlandActiveWindow()` snapshot `{ address, appClass, title }` immediately (`CLASS` may contain no commas; note `CLASS,TITLE` splits only on the *first* comma `idx = payload.indexOf(",")` because window titles routinely contain commas!). |
| `openwindow>>ADDR,WS_NAME,CLASS,TITLE` / `closewindow>>ADDR` | Maintains an internal `windowToWorkspace: Map<string, string>` map to increment/decrement `workspace.windows` count in real time without polling `j/workspaces`! |
| `urgent>>ADDR` | Looks up `ADDR` in `windowToWorkspace` (refreshing via `j/clients` once if unknown) and sets `workspace.urgent = true` until focused. |

#### Hook Signatures
```ts
export interface HyprlandWorkspace {
  id: number;
  name: string;
  monitor: string;
  windows: number;
  isActive: boolean;       // Active on its owning monitor
  isFocused: boolean;      // Active on the currently focused monitor
  isUrgent: boolean;
}

export function useHyprlandWorkspaces(options?: {
  monitor?: string;        // Filter/highlight for a specific monitor's TopBar!
  persistentIds?: number[]; // e.g. [1, 2, 3, 4, 5] so empty workspaces still render pills
}): {
  workspaces: HyprlandWorkspace[];
  activeWorkspaceId: number;
  focusedMonitor: string;
  isMock: boolean;
  switchWorkspace: (idOrTarget: number | string) => Promise<void>;
};

export function useHyprlandActiveWindow(): {
  address: string | null;
  appClass: string;
  title: string;
  isMock: boolean;
};
```

---

### 3.3 `useAudio()` / `useVolume()`

Directly informed by our audit on `duck` (where PulseAudio 16.1 is running, `pactl -f json` succeeds cleanly, and `wpctl` fails with `"Could not connect to PipeWire"`), `AudioServiceStore` uses a **3-tier auto-probing backend**:

1. **Tier 1 (Primary — `pactl` JSON + `pactl subscribe`)**: Works identically on **both** PipeWire (`pipewire-pulse`) and native PulseAudio (including `duck`!).
   - **Initial & Refresh Query**: Runs `pactl get-default-sink` and `pactl -f json list sinks`. Computes average percentage across channels from `sink.volume[ch].value` (`Math.round((avgValue / 65536) * 100)`), reads `sink.mute`, `sink.description` (e.g. `"Dummy Output"` or `"Built-in Audio Analog Stereo"`), and `sink.active_port` (headphones vs speakers icon).
   - **Zero-Polling Event Stream**: Spawns a single long-lived `Bun.spawn(["pactl", "subscribe"], { stdout: "pipe" })`.
     - Filters stdout lines strictly for `on sink #` or `on server` (`/'(new|change|remove)' on (sink|server)/`), ignoring high-frequency `sink-input` client stream events.
     - Coalesces rapid bursts (e.g. smooth touchpad scroll volume changes) using a `16 ms` leading+trailing throttle before running `pactl -f json list sinks`.
   - **Control Actions**:
     - `setVolume(pct)`: `pactl set-sink-volume @DEFAULT_SINK@ ${clamp(Math.round(pct), 0, 150)}%` (with **optimistic UI state update** so slider/OSD responds in `<1 ms` before `pactl subscribe` confirms!).
     - `adjustVolume(deltaPct)`: `+5%` / `-5%` clamped to `maxVolume` (`100` default, configurable `150`).
     - `toggleMute()` / `setMuted(bool)`: `pactl set-sink-mute @DEFAULT_SINK@ toggle`.
     - `setDefaultSink(sinkName)`: `pactl set-default-sink ${sinkName}`.
2. **Tier 2 (Pure PipeWire without Pulse Bridge — `wpctl`)**:
   - Used only if `pactl info` fails while `wpctl get-volume @DEFAULT_AUDIO_SINK@` succeeds (parses `Volume: 0.75 [MUTED]`, controls via `wpctl set-volume -l 1.5 @DEFAULT_AUDIO_SINK@ 75%` and `wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle`, monitored via `pw-mon` / `wpctl`).
3. **Tier 3 (Mock Audio Fallback)**: Interactive in-memory audio store (`volume: 72, muted: false, sinkDescription: "Built-in Audio Stereo"`).

---

### 3.4 Shared Session D-Bus Transport (`DbusSessionBus`)

`useMpris()`, `useNotifications()`, `useBattery()` (UPower), and `useNetwork()` (NetworkManager) all communicate over D-Bus. Rather than spawning brittle CLI processes or adding broken Node native addons under Bun, `@react-shell/services` includes a **unified `DbusSessionBus` client** connecting directly via `node:net.createConnection` to `DBUS_SESSION_BUS_ADDRESS` (`unix:path=/run/user/1000/bus`, verified active on `duck`) — or system bus `unix:path=/run/dbus/system_bus_socket` for UPower/NetworkManager:
- Implements standard SASL `EXTERNAL <hex-uid>\r\n` + `NEGOTIATE_UNIX_FD` handshake (`~45 lines` of TS) and Little-Endian D-Bus binary message marshaling/unmarshaling (`y, b, n, q, i, u, x, t, d, s, o, g, a, (, {`, `v`).
- Zero external npm dependencies, zero child processes, `0.00%` idle CPU, full support for **both** subscribing to signals (`AddMatch`), calling methods, **and exporting server objects (`RequestName` + `/org/freedesktop/Notifications` method replies)**!

---

### 3.5 `useMpris()` (Media Player Integration)

Connects to `org.mpris.MediaPlayer2.*` on the session D-Bus at object path `/org/mpris/MediaPlayer2`.

1. **Dynamic Discovery & Active Player Arbitration**:
   - Calls `org.freedesktop.DBus.ListNames()` at startup to find all bus names prefixed with `org.mpris.MediaPlayer2.` (e.g., `spotify`, `firefox.instance_1_42`, `mpv`, `vlc`).
   - Subscribes to `NameOwnerChanged` matching `arg0namespace='org.mpris.MediaPlayer2'` so opening/closing Spotify or browser video tabs updates the shell instantaneously.
   - **Arbitration Priority**: Selects `Playing` player over `Paused` over `Stopped` (preserving the most recently playing player when paused). Exposes `players: MprisPlayerSummary[]` + `selectPlayer(busName)` for multi-player cycling.
2. **Event-Driven Metadata & Position Tracking**:
   - Initial query: `org.freedesktop.DBus.Properties.GetAll("org.mpris.MediaPlayer2.Player")`.
   - Subscribes to `PropertiesChanged` (`Metadata`, `PlaybackStatus`, `Rate`, `Shuffle`, `LoopStatus`, `Volume`, `CanGoNext`, `CanGoPrevious`) and `org.mpris.MediaPlayer2.Player.Seeked(int64 positionUs)`.
   - **Zero-Poll Position Extrapolation**: MPRIS intentionally omits `PropertiesChanged` ticks for `Position`. Instead, the store records `{ basePositionMs, anchorMonotonicMs: performance.now(), status, rate }`.
     - `useMpris()` itself **does not** re-render every second (keeping bar components completely quiet!).
     - A companion sub-hook `useMprisPosition(intervalMs = 1000)` (only active while `status === 'Playing'` and a progress bar is visible!) computes `clamp(basePositionMs + (performance.now() - anchorMonotonicMs) * rate, 0, lengthMs)`.
3. **Album Art Pipeline**:
   - `mpris:artUrl`: `file:///...` paths pass straight to Cairo (`cairo_image_surface_create_from_png` / GdkPixbuf/stb loader) or Web `<img>`; `https://...` URLs are fetched asynchronously via `fetch()` and cached by SHA-256 hash in `${XDG_CACHE_HOME ?? ~/.cache}/react-shell/album-art/` so repeated track views hit local disk in `<1 ms`.
4. **Controls**: `playPause()`, `play()`, `pause()`, `next()`, `previous()`, `seekByMs(deltaMs)`, `setPositionMs(posMs)` invoking `org.mpris.MediaPlayer2.Player.*`.

---

### 3.6 `useNotifications()` (`org.freedesktop.Notifications` Daemon + Local IPC)

Implements the complete **Desktop Notifications Specification v1.2** directly inside `react-shell`, verified against `duck`'s session bus where `org.freedesktop.Notifications` is currently unowned and activatable.

#### Dual-Mode Bus Acquisition
1. **Primary Mode (Native Notification Daemon)**:
   - Calls `org.freedesktop.DBus.RequestName("org.freedesktop.Notifications", 0x1 | 0x2 | 0x4)` (`ALLOW_REPLACEMENT | REPLACE_EXISTING | DO_NOT_QUEUE`).
   - On `duck`, because `xfce4-notifyd` is only D-Bus-activatable and not running, `dbus-daemon` immediately grants `PRIMARY_OWNER (1)` to `react-shell` **without launching `xfce4-notifyd`**!
   - Running `notify-send "Build Succeeded" "248 tests passed in 0.42s" -u normal -i dialog-information -A "open=View Report"` in any terminal on `duck` routes directly into `useNotifications()`!
2. **Coexistence Fallback Mode (When an unreplaceable daemon like SwayNC/Dunst already owns the bus)**:
   - If `RequestName` returns `EXISTS (3)`, `useNotifications()` logs a gentle info notice, skips failing, registers a D-Bus match monitor where permitted, and keeps its **Local Unix IPC Socket** (`$XDG_RUNTIME_DIR/react-shell/notifications.sock`) + programmatic `notify()` / `injectTestNotification()` API active so in-shell and CLI test notifications (`bun scripts/notify.ts ...`) always work!

#### Exported D-Bus Interface (`/org/freedesktop/Notifications`, `org.freedesktop.Notifications`)
- **`GetCapabilities() -> as`**: Returns `["actions", "body", "body-markup", "icon-static", "persistence", "synchronous", "x-canonical-private-synchronous"]`.
- **`GetServerInformation() -> (ssss)`**: Returns `("react-shell", "react-shell", "0.1.0", "1.2")`.
- **`Notify(app_name, replaces_id, app_icon, summary, body, actions, hints, expire_timeout) -> u`**:
  - **Synchronous / Replace Coalescing**: Assigns monotonic `uint32 id` (or reuses `replaces_id` if `> 0`, OR reuses existing active toast ID if `hints["x-canonical-private-synchronous"]` / `hints["synchronous"]` string tag matches — essential for spam-free volume/brightness OSD notifications!).
  - **Urgency & Timeout Semantics**:
    - Extracts `urgency` from `hints["urgency"]` (`0 = 'low'`, `1 = 'normal'`, `2 = 'critical'`; default `'normal'`).
    - Timeout policy:
      - `expire_timeout == 0`: persistent (never auto-dismisses).
      - `expire_timeout > 0`: uses `expire_timeout` ms.
      - `expire_timeout == -1` (server default): `'low' -> 3500 ms`, `'normal' -> 5500 ms`, **`'critical' -> 0` (never auto-dismisses until user clicks/closes)**.
    - Hover-pause: `pauseTimer(id)` / `resumeTimer(id)` freezes the auto-dismiss countdown while the user hovers over a toast card!
  - **Actions**: Parses flat `[key0, label0, key1, label1, ...]` array into `{ key, label }[]`; clicking an action button emits `ActionInvoked(id, key)` D-Bus signal to the caller (so `notify-send --wait -A ...` resolves!) and auto-dismisses unless `hints["resident"] === true`.
- **`CloseNotification(id) -> ()`**: Removes notification and emits `NotificationClosed(id, 3 /* closed by CloseNotification call */)`. User dismiss emits reason `2`; timeout expiry emits reason `1`.

---

### 3.7 `useBattery()`, `useNetwork()`, & `useClock()`

#### `useBattery()`
- **Discovery & State**:
  1. Checks `/sys/class/power_supply/` for `BAT*` entries (plus `AC*` / `ADP*` / `ucsi*` mains adapters).
  2. When present (laptops): reads `capacity` (`0..100`), `status` (`Charging`, `Discharging`, `Not charging`, `Full`), and computes `timeRemainingSec` from `energy_now / power_now` (or `charge_now / current_now`). Subscribes to **system D-Bus `org.freedesktop.UPower.Device` `PropertiesChanged`** on `/org/freedesktop/UPower/devices/DisplayDevice` for instant AC plug/unplug events (with a low-frequency 60-second sysfs fallback refresh if `upowerd` is sleeping).
  3. When absent (verified on `duck`, where `/sys/class/power_supply` is empty and `DisplayDevice` has `IsPresent = false`): returns `{ present: false, isDesktop: true, percentage: null, status: "not-present", acConnected: true, timeRemainingSec: null }` so desktop top bars cleanly hide the battery pill (or display AC/mock state if `REACT_SHELL_MOCK=1`).

#### `useNetwork()`
Directly engineered around our `duck` finding where `nmcli` reports `disconnected` / `unmanaged` even though `eth0` has active 1Gbps default-route connectivity:
- **Tier 1 — NetworkManager (System D-Bus `org.freedesktop.NetworkManager` / `nmcli monitor`)**:
  - Used when NetworkManager's `State >= 50` (`CONNECTED_LOCAL` / `CONNECTED_GLOBAL`). Extracts active connection type (`wifi` vs `ethernet` vs `vpn`), Wi-Fi `Ssid`, `Strength` (`0..100`), `Frequency`, and IPv4 address.
- **Tier 2 — Kernel Default Route + Sysfs + `ip monitor` (Universal Linux Fallback)**:
  - Runs whenever NetworkManager is absent or reports `disconnected`/`unmanaged` (covers `systemd-networkd`, `netplan` servers like `duck`, `dhcpcd`, standalone `iwd`, Tailscale/WireGuard).
  - Resolves default-route interface via `ip -j route show default` (on `duck` -> `dev: "eth0"`, `prefsrc: "46.224.34.227"`).
  - Inspects `/sys/class/net/<dev>/operstate` (`"up"`), `/sys/class/net/<dev>/carrier` (`"1"`), checks `/sys/class/net/<dev>/wireless` directory existence to distinguish Wi-Fi vs Ethernet (reading link quality `link / 70 * 100` from `/proc/net/wireless` if Wi-Fi), and checks `/sys/class/net/tailscale0` / `wg*` for active VPN badge!
  - Keeps state live with zero polling via `Bun.spawn(["ip", "monitor", "route", "link", "addr"])` (throttled `150 ms`).

#### `useClock(options?: { precision?: 'minute' | 'second'; locale?: string; hour12?: boolean })`
- **Boundary-Aligned Zero-Drift Timer**:
  - Defaults to `precision: 'minute'` (`0.0167` wakeups/sec!). Calculates exact delay to the next wall-clock boundary:
    ```ts
    const now = Date.now();
    const period = precision === "second" ? 1_000 : 60_000;
    const delay = period - (now % period) + 4; // +4ms guard prevents early pre-boundary wakeups
    timer = setTimeout(tick, delay);
    ```
  - Automatically re-aligns across system suspend/resume jumps and formats `timeText` (`"23:04"`), `secondsText` (`"39"`), `dateText` (`"Thu, Dec 10"`), and `isoDate` via memoized `Intl.DateTimeFormat`.

---

### 3.8 Graceful Headless & Demo Fallback Mode (`REACT_SHELL_MOCK`)

To guarantee that headless automated verification on `duck`, CI screenshot tests, and `@react-shell/web` browser previews look rich, interactive, and alive out-of-the-box, `@react-shell/services` supports a two-mode fallback policy controlled by `process.env.REACT_SHELL_MOCK` (or `<ShellServicesProvider mode="...">`):

| Mode | Behavior | When Active |
|---|---|---|
| **`auto` (Default on Wayland)** | **Granular Per-Service Fallback**: Uses real Linux sockets/daemons wherever available, and seamlessly substitutes rich mock stores *only* for missing hardware/daemons. (Example on `duck` headless session: **Real** PulseAudio `auto_null` + **Real** `eth0` network + **Real** `org.freedesktop.Notifications` D-Bus server + **Real** Clock, paired seamlessly with **Mock** Hyprland workspaces + **Mock** MPRIS player + `present: false` Desktop power!). | Default in `bun run demo` (`entry.wayland.tsx`) when `REACT_SHELL_MOCK` is unset. |
| **`1` / `true` / `demo` (Forced Rich Demo)** | **Deterministic Interactive Simulation**: Every hook binds to a cohesive, interactive in-memory desktop simulation (`isMock: true`) — zero system side effects, deterministic initial state for screenshot assertions, and full UI interactivity! | Automatically enabled in `@react-shell/web` (`demo:web`), unit/perf tests, or when `REACT_SHELL_MOCK=1`. |

#### Interactive Mock Capabilities (`REACT_SHELL_MOCK=1` & Web Preview)
Every mock store supports full two-way actions so clicking anything in the Web preview or headless demo genuinely animates and responds:
- **Mock Hyprland**: Pre-populated with Workspaces `1..5` across `"DP-1"` (`1: Terminal (2 wins)`, `2: Code — react-shell (3 wins, active)`, `3: Browser (1 win)`, `4: Design (0 wins)`, `5: Music (1 win, urgent: false)`). Calling `switchWorkspace(id)` updates `activeWorkspaceId` and rotates `useHyprlandActiveWindow()` across realistic app classes/titles (`kitty`, `Code`, `Firefox`, `Spotify`) — driving the RK4 spring workspace pill!
- **Mock Audio**: Initialized at `74%`, unmuted, `"Family 17h HD Audio • Headphones"`; scroll-wheel or slider `setVolume()` / `toggleMute()` updates percentage, mute state, and optionally fires a synchronous volume OSD notification.
- **Mock MPRIS**: Cycles a 3-track curated synthwave/electronic playlist (`"Midnight City — M83"`, `"Veridis Quo — Daft Punk"`, `"Resonance — HOME"`) with embedded procedural SVG/canvas gradient cover art URLs (`data:image/svg+xml;...` — works offline with zero network dependency!), real elapsed-time progression when `Playing`, and working `playPause()`, `next()`, `previous()`, and `setPositionMs()`.
- **Mock Notifications**: Pre-seeds 2 realistic notifications (`"Hyprland Config Reloaded"`, `"CI Pipeline #418 Passed"`) and exposes `injectNotification(partial)` + global `window.__REACT_SHELL_NOTIFY__(...)` (on Web) / `SIGUSR1` demo burst trigger (on Wayland) to test enter/exit spring physics on demand.
- **Mock Battery & Network**: `84%` (`Discharging`, `3h 42m remaining`) and Wi-Fi `" Studio-5G"` (`signal: 92%`, `connected: true`), with programmatic `window.__REACT_SHELL_MOCK__` toggles for testing low-battery (`12%` critical red) and offline states.

---

## 4. Package Boundary & Implementation Checklist

| Package | Owned Responsibilities from This Specification |
|---|---|
| `packages/native` | Vendored `protocols/wlr-layer-shell-unstable-v1.xml`; `wayland-scanner` build script; `libreact_shell_native.so` (Wayland registry, `zwlr_layer_surface_v1` lifecycle, fractional-scale + viewporter, `memfd_create` 2/3-slot SHM swapchain, Cairo+Pango rasterizer, `xkbcommon` keymap/compose, `RsEvent` ring buffer); Bun `Worker` `poll()` + `eventfd` zero-CPU FD bridge. |
| `packages/core` | `SurfaceManager` (`<LayerSurface>` multi-surface reconciler root/portal host), transform-aware `hitTestNode()`, pointer hover/capture/click/scroll state machine, `wl_region` click-through sync, `FocusManager`, key-repeat timer, and `<TextInput>` controller. |
| `packages/animation` | `SharedValue`, `FrameScheduler` (`wl_surface.frame` & `requestAnimationFrame` backends), RK4 velocity-continuous spring solver, Newton-Raphson cubic-bezier solver, OKLab color interpolator, `useAnimatedStyle` Tier-A (paint-only) / Tier-B (Yoga-only) fast-path mutator, `<Animated.*>`, `<MotionView>`, `<AnimatePresence>`. |
| `packages/services` | `ExternalServiceStore` + `DbusSessionBus`; `useHyprlandWorkspaces`, `useHyprlandActiveWindow`, `useAudio`/`useVolume`, `useMpris`/`useMprisPosition`, `useNotifications` (`org.freedesktop.Notifications` server + IPC), `useBattery`, `useNetwork` (NM + kernel netlink/sysfs), `useClock`, and `REACT_SHELL_MOCK` interactive simulator. |
