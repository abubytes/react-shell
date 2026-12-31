#define _GNU_SOURCE
#include "images.h"
#include "react_shell_native.h"

#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <poll.h>
#include <stddef.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

#include <cairo.h>
#include <pango/pangocairo.h>
#include <wayland-client.h>
#include <wayland-cursor.h>
#include <xkbcommon/xkbcommon-compose.h>
#include <xkbcommon/xkbcommon.h>

/* The protocol names an argument `namespace`; harmless in C. */
#include "fractional-scale-v1-client-protocol.h"
#include "viewporter-client-protocol.h"
#include "ext-session-lock-v1-client-protocol.h"
#include "wlr-screencopy-unstable-v1-client-protocol.h"
#include "hyprland-global-shortcuts-v1-client-protocol.h"
#include "wlr-layer-shell-unstable-v1-client-protocol.h"

#define UNUSED __attribute__((unused))
#define MAX_BUFFERS 3
#define MAX_STACK 128
#define MAX_DAMAGE 8
#define MAX_DIM 16384
#define MAX_EVENTS 65536
#define X11_LOCALES "/usr/share/X11/locale"
#define PI 3.14159265358979323846

_Static_assert(sizeof(rs_event_t) == 72, "rs_event_t layout is shared with TypeScript");
_Static_assert(offsetof(rs_event_t, code) == 68, "rs_event_t layout is shared with TypeScript");

/* ======================================================================== */
/* Types                                                                    */
/* ======================================================================== */

typedef struct rs_surface rs_surface;

/* Device pixels, half open. */
typedef struct {
  int x0, y0, x1, y1;
} rs_rect;

typedef struct rs_buffer {
  rs_surface *surface;
  struct wl_buffer *wl; /* NULL for offscreen */
  cairo_surface_t *image;
  void *data; /* mmap; NULL for offscreen */
  size_t size;
  int w, h; /* device pixels */
  bool busy;
  rs_rect stale; /* out of date relative to surface->last */
  struct rs_buffer *next;
} rs_buffer;

typedef struct {
  struct wl_output *wl;
  uint32_t global;
  int32_t w, h, scale, refresh, transform;
  char name[64];
  rs_display_t *display;
} rs_output;

typedef struct {
  int width, height, zone, mt, mr, mb, ml, kb;
} rs_config;

struct rs_surface {
  int32_t id;
  rs_display_t *display; /* NULL for offscreen */
  struct wl_surface *wl;
  struct zwlr_layer_surface_v1 *layer;
  struct ext_session_lock_surface_v1 *lock_surface; /* instead of `layer` on RS_LAYER_LOCK */
  struct wl_callback *frame_cb;
  rs_config cfg;
  uint32_t anchor;
  int w, h; /* logical size of the last configure */
  double scale;      /* buffer pixels per logical pixel */
  double forced_scale; /* rs_surface_set_render_scale; 0 = the compositor's */
  double fractional_scale; /* last preferred_scale from wp_fractional_scale_v1 */
  int applied_scale; /* wl_surface buffer scale; stays 1 when there is a viewport */
  int dest_w, dest_h;
  struct wp_viewport *viewport; /* set together with fractional, or not at all */
  struct wp_fractional_scale_v1 *fractional;
  bool preferred_scale; /* compositor told us the scale explicitly */
  uint32_t entered;     /* bitmask of outputs */
  bool configured, hidden, closed;
  bool mapped; /* a buffer is attached */
  bool solid;  /* the current frame is one color, from rs_surface_fill */

  rs_buffer *buffers;
  rs_buffer *last; /* most recently finished frame */
  rs_buffer *cur;  /* frame being drawn */
  rs_rect damage[MAX_DAMAGE]; /* of the frame being drawn */
  int damage_count;
  cairo_t *cr;
  double stack[MAX_STACK]; /* <0: plain save, otherwise opacity of a group/marker */
  int depth, overflow;

  rs_surface *next;
};

struct rs_display {
  struct wl_display *wl;
  struct wl_registry *registry;
  struct wl_compositor *compositor;
  struct wl_shm *shm;
  struct zwlr_layer_shell_v1 *shell;
  struct wp_viewporter *viewporter;
  struct wp_fractional_scale_manager_v1 *fractional;
  struct ext_session_lock_manager_v1 *lock_manager;
  struct ext_session_lock_v1 *lock;
  int lock_state; /* RS_LOCK_* */
  struct zwlr_screencopy_manager_v1 *screencopy;
  uint32_t screencopy_version;
  struct hyprland_global_shortcuts_manager_v1 *shortcuts;
  struct hyprland_global_shortcut_v1 **shortcut_list;
  int shortcut_count;
  uint32_t compositor_version, shell_version, seat_version, seat_global;
  bool held; /* requests wait, to be sent together */
  rs_output outputs[RS_MAX_OUTPUTS];

  struct wl_seat *seat;
  struct wl_pointer *pointer;
  struct wl_keyboard *keyboard;
  rs_surface *pointer_focus, *kb_focus;
  double px, py;
  uint32_t pointer_serial;
  double axis_x, axis_y;
  bool axis_pending;
  uint32_t axis_time;
  int axis_source;

  struct wl_cursor_theme *cursor_theme;
  struct wl_surface *cursor_surface;
  int cursor_scale;
  char cursor_name[64];

  struct xkb_context *xkb;
  struct xkb_keymap *keymap;
  struct xkb_state *xkb_state;
  struct xkb_compose_table *compose_table;
  struct xkb_compose_state *compose;
  int repeat_rate, repeat_delay;
  uint32_t repeat_key; /* xkb keycode, 0 = none */
  int64_t repeat_next;
  rs_event_t repeat_event;

  rs_event_t *ring;
  size_t ring_cap, ring_head, ring_count;
  bool dead;
};

static rs_surface *g_surfaces;
static int32_t g_next_id = 1;

static int64_t now_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

RS_API int rs_event_size(void) { return (int)sizeof(rs_event_t); }

/* ======================================================================== */
/* Event ring                                                               */
/* ======================================================================== */

static void push_event(rs_display_t *d, const rs_event_t *ev) {
  if (d->ring_count == d->ring_cap) {
    size_t cap = d->ring_cap ? d->ring_cap * 2 : 256;
    rs_event_t *ring = cap <= MAX_EVENTS ? malloc(cap * sizeof *ring) : NULL;
    if (ring) {
      for (size_t i = 0; i < d->ring_count; i++)
        ring[i] = d->ring[(d->ring_head + i) % d->ring_cap];
      free(d->ring);
      d->ring = ring;
      d->ring_cap = cap;
      d->ring_head = 0;
    } else if (d->ring_cap) { /* nobody is reading: drop the oldest */
      d->ring_head = (d->ring_head + 1) % d->ring_cap;
      d->ring_count--;
    } else {
      return;
    }
  }
  if (ev->type == RS_EVENT_POINTER_MOTION && d->ring_count) {
    rs_event_t *last = &d->ring[(d->ring_head + d->ring_count - 1) % d->ring_cap];
    if (last->type == RS_EVENT_POINTER_MOTION && last->surface_id == ev->surface_id) {
      *last = *ev;
      return;
    }
  }
  d->ring[(d->ring_head + d->ring_count++) % d->ring_cap] = *ev;
}

static void push_simple(rs_display_t *d, int type, int32_t sid, int a, int b, double x, double y,
                        uint32_t time) {
  rs_event_t ev = {.type = type, .surface_id = sid, .a = a, .b = b, .x = x, .y = y, .time_ms = time};
  push_event(d, &ev);
}

static void drop_events(rs_display_t *d, int32_t sid) {
  for (size_t i = 0; i < d->ring_count; i++) {
    rs_event_t *ev = &d->ring[(d->ring_head + i) % d->ring_cap];
    if (ev->surface_id == sid) ev->type = 0;
  }
}

RS_API int rs_poll_event(rs_display_t *d, rs_event_t *out) {
  if (!d || !out) return 0;
  while (d->ring_count) {
    rs_event_t *ev = &d->ring[d->ring_head];
    d->ring_head = (d->ring_head + 1) % d->ring_cap;
    d->ring_count--;
    if (!ev->type) continue; /* its surface was destroyed */
    *out = *ev;
    return 1;
  }
  return 0;
}

/* ======================================================================== */
/* Surface lookup, buffers                                                  */
/* ======================================================================== */

static rs_surface *find_surface(rs_display_t *d, int32_t sid) {
  for (rs_surface *s = g_surfaces; s; s = s->next)
    if (s->id == sid) return sid < 0 || s->display == d ? s : NULL;
  return NULL;
}

static rs_surface *surface_of(struct wl_surface *wl) {
  return wl ? wl_surface_get_user_data(wl) : NULL;
}

static void buffer_destroy(rs_buffer *b) {
  rs_surface *s = b->surface;
  for (rs_buffer **p = &s->buffers; *p; p = &(*p)->next)
    if (*p == b) {
      *p = b->next;
      break;
    }
  if (s->last == b) s->last = NULL;
  if (b->wl) wl_buffer_destroy(b->wl);
  if (b->image) {
    cairo_surface_finish(b->image);
    cairo_surface_destroy(b->image);
  }
  if (b->data) munmap(b->data, b->size);
  free(b);
}

static int device_px(const rs_surface *s, int logical) {
  return (int)lround(logical * s->scale);
}

/* A surface of one color needs one pixel, which the compositor stretches. */
static int buffer_width(const rs_surface *s) { return s->solid ? 1 : device_px(s, s->w); }
static int buffer_height(const rs_surface *s) { return s->solid ? 1 : device_px(s, s->h); }

static bool buffer_fits(const rs_surface *s, const rs_buffer *b) {
  return b->w == buffer_width(s) && b->h == buffer_height(s);
}

static void on_buffer_release(void *data, struct wl_buffer *wl UNUSED) {
  rs_buffer *b = data;
  b->busy = false;
  if (b != b->surface->cur && !buffer_fits(b->surface, b)) buffer_destroy(b);
}
static const struct wl_buffer_listener buffer_listener = {.release = on_buffer_release};

static rs_buffer *buffer_create(rs_surface *s) {
  int w = buffer_width(s), h = buffer_height(s);
  if (w <= 0 || h <= 0 || w > MAX_DIM || h > MAX_DIM) return NULL;
  rs_buffer *b = calloc(1, sizeof *b);
  if (!b) return NULL;
  b->surface = s;
  b->w = w;
  b->h = h;
  b->stale = (rs_rect){0, 0, w, h};

  if (!s->display) {
    b->image = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, w, h);
  } else {
    int stride = cairo_format_stride_for_width(CAIRO_FORMAT_ARGB32, w);
    size_t size = (size_t)stride * (size_t)h;
    int fd = memfd_create("react-shell", MFD_CLOEXEC | MFD_ALLOW_SEALING);
    if (fd < 0) goto fail;
    if (ftruncate(fd, (off_t)size) < 0) {
      close(fd);
      goto fail;
    }
    fcntl(fd, F_ADD_SEALS, F_SEAL_SHRINK | F_SEAL_SEAL);
    void *map = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (map == MAP_FAILED) {
      close(fd);
      goto fail;
    }
    b->data = map;
    b->size = size;
    struct wl_shm_pool *pool = wl_shm_create_pool(s->display->shm, fd, (int32_t)size);
    b->wl = wl_shm_pool_create_buffer(pool, 0, w, h, stride, WL_SHM_FORMAT_ARGB8888);
    wl_shm_pool_destroy(pool);
    close(fd);
    wl_buffer_add_listener(b->wl, &buffer_listener, b);
    b->image = cairo_image_surface_create_for_data(map, CAIRO_FORMAT_ARGB32, w, h, stride);
  }
  if (cairo_surface_status(b->image) != CAIRO_STATUS_SUCCESS) goto fail;
  b->next = s->buffers;
  s->buffers = b;
  return b;
fail:
  buffer_destroy(b);
  return NULL;
}

/* A buffer the compositor isn't reading, or NULL (*exhausted set when all are busy). */
static rs_buffer *buffer_acquire(rs_surface *s, bool *exhausted) {
  rs_buffer *found = NULL;
  int live = 0;
  for (rs_buffer *b = s->buffers, *next; b; b = next) {
    next = b->next;
    if (buffer_fits(s, b)) {
      live++;
      /* Prefer reusing anything but the frame save_png would read. */
      if (!b->busy && (!found || found == s->last)) found = b;
    } else if (!b->busy) {
      buffer_destroy(b);
    }
  }
  if (found) return found;
  *exhausted = live >= MAX_BUFFERS;
  return *exhausted ? NULL : buffer_create(s);
}

/* Ends drawing. A frame that was never finished leaves garbage in its buffer. */
static void abort_frame(rs_surface *s) {
  if (s->cur) {
    s->cur->stale = (rs_rect){0, 0, s->cur->w, s->cur->h};
    if (s->last == s->cur) s->last = NULL;
  }
  if (s->cr) cairo_destroy(s->cr);
  s->cr = NULL;
  s->cur = NULL;
  s->depth = s->overflow = 0;
}

static void cancel_frame_callback(rs_surface *s) {
  if (s->frame_cb) wl_callback_destroy(s->frame_cb);
  s->frame_cb = NULL;
}

/* ======================================================================== */
/* Outputs and scale                                                        */
/* ======================================================================== */

static void set_scale(rs_surface *s, double scale) {
  if (!(scale > 0) || scale > 16 || scale == s->scale) return;
  s->scale = scale;
  if (s->configured) push_simple(s->display, RS_EVENT_CONFIGURE, s->id, s->w, s->h, 0, 0, 0);
}

static void surface_update_scale(rs_surface *s) {
  if (s->preferred_scale || !s->entered) return;
  int scale = 1;
  for (int i = 0; i < RS_MAX_OUTPUTS; i++)
    if ((s->entered & (1u << i)) && s->display->outputs[i].scale > scale)
      scale = s->display->outputs[i].scale;
  if (s->viewport || s->display->compositor_version >= 3) set_scale(s, scale);
}

static void on_output_geometry(void *data, struct wl_output *o UNUSED, int32_t x UNUSED,
                               int32_t y UNUSED, int32_t pw UNUSED, int32_t ph UNUSED,
                               int32_t sp UNUSED, const char *make UNUSED, const char *model UNUSED,
                               int32_t transform) {
  ((rs_output *)data)->transform = transform;
}
static void on_output_mode(void *data, struct wl_output *wl UNUSED, uint32_t flags, int32_t w,
                           int32_t h, int32_t refresh) {
  rs_output *o = data;
  if (!(flags & WL_OUTPUT_MODE_CURRENT)) return;
  o->w = w;
  o->h = h;
  o->refresh = refresh;
}
static void on_output_done(void *data, struct wl_output *wl UNUSED) {
  rs_output *o = data;
  for (rs_surface *s = g_surfaces; s; s = s->next)
    if (s->display == o->display) surface_update_scale(s);
  push_simple(o->display, RS_EVENT_OUTPUTS_CHANGED, 0, 0, 0, 0, 0, 0);
}
static void on_output_scale(void *data, struct wl_output *wl UNUSED, int32_t scale) {
  ((rs_output *)data)->scale = scale > 0 ? scale : 1;
}
static void on_output_name(void *data, struct wl_output *wl UNUSED, const char *name) {
  rs_output *o = data;
  snprintf(o->name, sizeof o->name, "%s", name);
}
static void on_output_description(void *data UNUSED, struct wl_output *wl UNUSED,
                                  const char *desc UNUSED) {}
static const struct wl_output_listener output_listener = {
    .geometry = on_output_geometry,
    .mode = on_output_mode,
    .done = on_output_done,
    .scale = on_output_scale,
    .name = on_output_name,
    .description = on_output_description,
};

static void output_destroy(rs_output *o) {
  if (!o->wl) return;
  if (wl_output_get_version(o->wl) >= WL_OUTPUT_RELEASE_SINCE_VERSION)
    wl_output_release(o->wl);
  else
    wl_output_destroy(o->wl);
  memset(o, 0, sizeof *o);
}

static rs_output *output_at(rs_display_t *d, int idx) {
  for (int i = 0; d && idx >= 0 && i < RS_MAX_OUTPUTS; i++)
    if (d->outputs[i].wl && idx-- == 0) return &d->outputs[i];
  return NULL;
}

/* ======================================================================== */
/* Cursor                                                                   */
/* ======================================================================== */

static struct wl_cursor *find_cursor(struct wl_cursor_theme *theme, const char *name) {
  static const char *alias[][2] = {
      {"default", "left_ptr"}, {"pointer", "hand2"},        {"text", "xterm"},
      {"grab", "openhand"},    {"grabbing", "closedhand"},  {"move", "fleur"},
      {"not-allowed", "crossed_circle"}, {"ew-resize", "sb_h_double_arrow"},
      {"ns-resize", "sb_v_double_arrow"},
  };
  struct wl_cursor *c = wl_cursor_theme_get_cursor(theme, name);
  for (size_t i = 0; !c && i < sizeof alias / sizeof *alias; i++)
    if (!strcmp(alias[i][0], name)) c = wl_cursor_theme_get_cursor(theme, alias[i][1]);
  if (!c) c = wl_cursor_theme_get_cursor(theme, "left_ptr");
  if (!c) c = wl_cursor_theme_get_cursor(theme, "default");
  return c;
}

static void apply_cursor(rs_display_t *d) {
  if (!d->pointer || !d->pointer_focus) return;
  if (!strcmp(d->cursor_name, "none")) {
    wl_pointer_set_cursor(d->pointer, d->pointer_serial, NULL, 0, 0);
    return;
  }
  int scale = d->compositor_version >= 3 ? (int)ceil(d->pointer_focus->scale) : 1;
  if (!d->cursor_theme || d->cursor_scale != scale) {
    const char *env = getenv("XCURSOR_SIZE");
    int size = env ? atoi(env) : 0;
    if (size <= 0 || size > 512) size = 24;
    if (d->cursor_theme) wl_cursor_theme_destroy(d->cursor_theme);
    d->cursor_theme = wl_cursor_theme_load(getenv("XCURSOR_THEME"), size * scale, d->shm);
    d->cursor_scale = scale;
  }
  struct wl_cursor *c = d->cursor_theme ? find_cursor(d->cursor_theme, d->cursor_name) : NULL;
  if (!c || !c->image_count) return;
  struct wl_cursor_image *img = c->images[0];
  struct wl_buffer *buf = wl_cursor_image_get_buffer(img);
  if (!buf) return;
  if (!d->cursor_surface) d->cursor_surface = wl_compositor_create_surface(d->compositor);
  /* Buffer size must be a multiple of the scale; a theme may lack our size. */
  if (img->width % (unsigned)scale || img->height % (unsigned)scale) scale = 1;
  if (d->compositor_version >= 3) wl_surface_set_buffer_scale(d->cursor_surface, scale);
  wl_surface_attach(d->cursor_surface, buf, 0, 0);
  wl_surface_damage(d->cursor_surface, 0, 0, INT32_MAX, INT32_MAX);
  wl_surface_commit(d->cursor_surface);
  wl_pointer_set_cursor(d->pointer, d->pointer_serial, d->cursor_surface,
                        (int32_t)img->hotspot_x / scale, (int32_t)img->hotspot_y / scale);
}

RS_API int rs_display_set_cursor(rs_display_t *d, const char *name) {
  if (!d || d->dead) return -1;
  if (!name || !*name) name = "default";
  if (strcmp(d->cursor_name, name)) {
    snprintf(d->cursor_name, sizeof d->cursor_name, "%s", name);
    apply_cursor(d);
  }
  return 0;
}

/* ======================================================================== */
/* Pointer                                                                  */
/* ======================================================================== */

static void flush_axis(rs_display_t *d) {
  if (d->axis_pending && d->pointer_focus)
    push_simple(d, RS_EVENT_POINTER_AXIS, d->pointer_focus->id, d->axis_source, 0, d->axis_x,
                d->axis_y, d->axis_time);
  d->axis_pending = false;
  d->axis_x = d->axis_y = 0;
}

static void on_pointer_enter(void *data, struct wl_pointer *p UNUSED, uint32_t serial,
                             struct wl_surface *wl, wl_fixed_t x, wl_fixed_t y) {
  rs_display_t *d = data;
  d->pointer_serial = serial;
  d->pointer_focus = surface_of(wl);
  d->px = wl_fixed_to_double(x);
  d->py = wl_fixed_to_double(y);
  if (!d->pointer_focus) return;
  apply_cursor(d);
  push_simple(d, RS_EVENT_POINTER_ENTER, d->pointer_focus->id, 0, 0, d->px, d->py, 0);
}
static void on_pointer_leave(void *data, struct wl_pointer *p UNUSED, uint32_t serial UNUSED,
                             struct wl_surface *wl UNUSED) {
  rs_display_t *d = data;
  flush_axis(d);
  if (d->pointer_focus)
    push_simple(d, RS_EVENT_POINTER_LEAVE, d->pointer_focus->id, 0, 0, d->px, d->py, 0);
  d->pointer_focus = NULL;
}
static void on_pointer_motion(void *data, struct wl_pointer *p UNUSED, uint32_t time, wl_fixed_t x,
                              wl_fixed_t y) {
  rs_display_t *d = data;
  d->px = wl_fixed_to_double(x);
  d->py = wl_fixed_to_double(y);
  if (d->pointer_focus)
    push_simple(d, RS_EVENT_POINTER_MOTION, d->pointer_focus->id, 0, 0, d->px, d->py, time);
}
static void on_pointer_button(void *data, struct wl_pointer *p UNUSED, uint32_t serial UNUSED,
                              uint32_t time, uint32_t button, uint32_t state) {
  rs_display_t *d = data;
  if (d->pointer_focus)
    push_simple(d, RS_EVENT_POINTER_BUTTON, d->pointer_focus->id, (int)button,
                state == WL_POINTER_BUTTON_STATE_PRESSED, d->px, d->py, time);
}
static void on_pointer_axis(void *data, struct wl_pointer *p UNUSED, uint32_t time, uint32_t axis,
                            wl_fixed_t value) {
  rs_display_t *d = data;
  if (axis == WL_POINTER_AXIS_HORIZONTAL_SCROLL)
    d->axis_x += wl_fixed_to_double(value);
  else
    d->axis_y += wl_fixed_to_double(value);
  d->axis_time = time;
  d->axis_pending = true;
  if (d->seat_version < WL_POINTER_FRAME_SINCE_VERSION) flush_axis(d);
}
static void on_pointer_frame(void *data, struct wl_pointer *p UNUSED) { flush_axis(data); }
static void on_pointer_axis_source(void *data, struct wl_pointer *p UNUSED, uint32_t source) {
  ((rs_display_t *)data)->axis_source = (int)source;
}
static void on_pointer_axis_stop(void *data UNUSED, struct wl_pointer *p UNUSED,
                                 uint32_t time UNUSED, uint32_t axis UNUSED) {}
static void on_pointer_axis_discrete(void *data UNUSED, struct wl_pointer *p UNUSED,
                                     uint32_t axis UNUSED, int32_t discrete UNUSED) {}
/* The seat is bound at v7 at most, so the v8+ events can never arrive. */
static const struct wl_pointer_listener pointer_listener = {
    .enter = on_pointer_enter,
    .leave = on_pointer_leave,
    .motion = on_pointer_motion,
    .button = on_pointer_button,
    .axis = on_pointer_axis,
    .frame = on_pointer_frame,
    .axis_source = on_pointer_axis_source,
    .axis_stop = on_pointer_axis_stop,
    .axis_discrete = on_pointer_axis_discrete,
};

/* ======================================================================== */
/* Keyboard                                                                 */
/* ======================================================================== */

static void on_kb_keymap(void *data, struct wl_keyboard *k UNUSED, uint32_t format, int32_t fd,
                         uint32_t size) {
  rs_display_t *d = data;
  if (format == WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1 && d->xkb && size > 0) {
    char *map = mmap(NULL, size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (map != MAP_FAILED) {
      struct xkb_keymap *km = xkb_keymap_new_from_buffer(
          d->xkb, map, strnlen(map, size), XKB_KEYMAP_FORMAT_TEXT_V1, XKB_KEYMAP_COMPILE_NO_FLAGS);
      munmap(map, size);
      struct xkb_state *st = km ? xkb_state_new(km) : NULL;
      if (st) {
        xkb_state_unref(d->xkb_state);
        xkb_keymap_unref(d->keymap);
        d->xkb_state = st;
        d->keymap = km;
        d->repeat_key = 0;
      } else {
        xkb_keymap_unref(km);
      }
    }
  }
  close(fd);
}
static void on_kb_enter(void *data, struct wl_keyboard *k UNUSED, uint32_t serial UNUSED,
                        struct wl_surface *wl, struct wl_array *keys UNUSED) {
  rs_display_t *d = data;
  d->kb_focus = surface_of(wl);
  if (d->compose) xkb_compose_state_reset(d->compose);
  if (d->kb_focus) push_simple(d, RS_EVENT_KEYBOARD_ENTER, d->kb_focus->id, 0, 0, 0, 0, 0);
}
static void on_kb_leave(void *data, struct wl_keyboard *k UNUSED, uint32_t serial UNUSED,
                        struct wl_surface *wl UNUSED) {
  rs_display_t *d = data;
  d->repeat_key = 0;
  if (d->kb_focus) push_simple(d, RS_EVENT_KEYBOARD_LEAVE, d->kb_focus->id, 0, 0, 0, 0, 0);
  d->kb_focus = NULL;
}

static int active_mods(struct xkb_state *st) {
  static const struct {
    const char *name;
    int bit;
  } mods[] = {{XKB_MOD_NAME_SHIFT, RS_MOD_SHIFT},
              {XKB_MOD_NAME_CTRL, RS_MOD_CTRL},
              {XKB_MOD_NAME_ALT, RS_MOD_ALT},
              {XKB_MOD_NAME_LOGO, RS_MOD_SUPER},
              {XKB_MOD_NAME_CAPS, RS_MOD_CAPS}};
  int out = 0;
  for (size_t i = 0; i < sizeof mods / sizeof *mods; i++)
    if (xkb_state_mod_name_is_active(st, mods[i].name, XKB_STATE_MODS_EFFECTIVE) > 0)
      out |= mods[i].bit;
  return out;
}

static void key_text(rs_display_t *d, xkb_keycode_t code, xkb_keysym_t sym, char *out, size_t cap) {
  int n;
  if (d->compose && xkb_compose_state_feed(d->compose, sym) == XKB_COMPOSE_FEED_ACCEPTED) {
    switch (xkb_compose_state_get_status(d->compose)) {
    case XKB_COMPOSE_COMPOSED:
      n = xkb_compose_state_get_utf8(d->compose, out, cap);
      xkb_compose_state_reset(d->compose);
      goto check;
    case XKB_COMPOSE_CANCELLED: xkb_compose_state_reset(d->compose); /* fallthrough */
    case XKB_COMPOSE_COMPOSING: out[0] = 0; return;
    case XKB_COMPOSE_NOTHING: break;
    }
  }
  n = xkb_state_key_get_utf8(d->xkb_state, code, out, cap);
check:
  /* Control characters (Return, Ctrl+A...) are keys, not text; nor is truncated UTF-8. */
  if (n <= 0 || (size_t)n >= cap || (unsigned char)out[0] < 0x20 || out[0] == 0x7f) out[0] = 0;
}

static void on_kb_key(void *data, struct wl_keyboard *k UNUSED, uint32_t serial UNUSED,
                      uint32_t time, uint32_t key, uint32_t state) {
  rs_display_t *d = data;
  if (!d->xkb_state) return;
  xkb_keycode_t code = key + 8;
  bool pressed = state == WL_KEYBOARD_KEY_STATE_PRESSED;
  if (!pressed && d->repeat_key == code) d->repeat_key = 0;
  if (!d->kb_focus) return;

  rs_event_t ev = {.type = RS_EVENT_KEY, .surface_id = d->kb_focus->id, .b = pressed, .time_ms = time,
                   .code = (int32_t)key};
  xkb_keysym_t sym = xkb_state_key_get_one_sym(d->xkb_state, code);
  ev.a = (int32_t)sym;
  ev.x = active_mods(d->xkb_state);
  if (pressed) key_text(d, code, sym, ev.text, sizeof ev.text);
  push_event(d, &ev);

  if (pressed && d->repeat_rate > 0 && xkb_keymap_key_repeats(d->keymap, code)) {
    d->repeat_key = code;
    d->repeat_next = now_ms() + d->repeat_delay;
    d->repeat_event = ev;
    d->repeat_event.y = 1;
  }
}
static void on_kb_modifiers(void *data, struct wl_keyboard *k UNUSED, uint32_t serial UNUSED,
                            uint32_t depressed, uint32_t latched, uint32_t locked, uint32_t group) {
  rs_display_t *d = data;
  if (d->xkb_state) xkb_state_update_mask(d->xkb_state, depressed, latched, locked, 0, 0, group);
}
static void on_kb_repeat_info(void *data, struct wl_keyboard *k UNUSED, int32_t rate,
                              int32_t delay) {
  rs_display_t *d = data;
  d->repeat_rate = rate;
  d->repeat_delay = delay;
  if (rate <= 0) d->repeat_key = 0;
}
static const struct wl_keyboard_listener keyboard_listener = {
    .keymap = on_kb_keymap,
    .enter = on_kb_enter,
    .leave = on_kb_leave,
    .key = on_kb_key,
    .modifiers = on_kb_modifiers,
    .repeat_info = on_kb_repeat_info,
};

static void run_key_repeat(rs_display_t *d) {
  if (!d->repeat_key) return;
  int64_t now = now_ms();
  if (now < d->repeat_next) return;
  /* At most one per poll: a stalled client must not receive a burst. */
  d->repeat_event.time_ms = (uint32_t)now;
  push_event(d, &d->repeat_event);
  d->repeat_next += 1000 / d->repeat_rate;
  if (d->repeat_next < now) d->repeat_next = now + 1000 / d->repeat_rate;
}

/* ======================================================================== */
/* Seat, registry                                                           */
/* ======================================================================== */

static void pointer_destroy(rs_display_t *d) {
  if (!d->pointer) return;
  if (d->seat_version >= WL_POINTER_RELEASE_SINCE_VERSION)
    wl_pointer_release(d->pointer);
  else
    wl_pointer_destroy(d->pointer);
  d->pointer = NULL;
  d->pointer_focus = NULL;
}
static void keyboard_destroy(rs_display_t *d) {
  if (!d->keyboard) return;
  if (d->seat_version >= WL_KEYBOARD_RELEASE_SINCE_VERSION)
    wl_keyboard_release(d->keyboard);
  else
    wl_keyboard_destroy(d->keyboard);
  d->keyboard = NULL;
  d->kb_focus = NULL;
  d->repeat_key = 0;
}
static void seat_destroy(rs_display_t *d) {
  pointer_destroy(d);
  keyboard_destroy(d);
  if (d->seat) {
    if (d->seat_version >= WL_SEAT_RELEASE_SINCE_VERSION)
      wl_seat_release(d->seat);
    else
      wl_seat_destroy(d->seat);
  }
  d->seat = NULL;
}

static void on_seat_capabilities(void *data, struct wl_seat *seat, uint32_t caps) {
  rs_display_t *d = data;
  if (!(caps & WL_SEAT_CAPABILITY_POINTER)) {
    pointer_destroy(d);
  } else if (!d->pointer) {
    d->pointer = wl_seat_get_pointer(seat);
    wl_pointer_add_listener(d->pointer, &pointer_listener, d);
  }
  if (!(caps & WL_SEAT_CAPABILITY_KEYBOARD)) {
    keyboard_destroy(d);
  } else if (!d->keyboard) {
    d->keyboard = wl_seat_get_keyboard(seat);
    wl_keyboard_add_listener(d->keyboard, &keyboard_listener, d);
  }
}
static void on_seat_name(void *data UNUSED, struct wl_seat *seat UNUSED, const char *name UNUSED) {}
static const struct wl_seat_listener seat_listener = {
    .capabilities = on_seat_capabilities,
    .name = on_seat_name,
};

static uint32_t umin(uint32_t a, uint32_t b) { return a < b ? a : b; }

static void on_global(void *data, struct wl_registry *reg, uint32_t name, const char *iface,
                      uint32_t version) {
  rs_display_t *d = data;
  if (!strcmp(iface, wl_compositor_interface.name) && !d->compositor) {
    d->compositor_version = umin(version, 6);
    d->compositor = wl_registry_bind(reg, name, &wl_compositor_interface, d->compositor_version);
  } else if (!strcmp(iface, wl_shm_interface.name) && !d->shm) {
    d->shm = wl_registry_bind(reg, name, &wl_shm_interface, 1);
  } else if (!strcmp(iface, wl_seat_interface.name) && !d->seat) {
    d->seat_version = umin(version, 7);
    d->seat_global = name;
    d->seat = wl_registry_bind(reg, name, &wl_seat_interface, d->seat_version);
    wl_seat_add_listener(d->seat, &seat_listener, d);
  } else if (!strcmp(iface, zwlr_layer_shell_v1_interface.name) && !d->shell) {
    d->shell_version = umin(version, 4);
    d->shell = wl_registry_bind(reg, name, &zwlr_layer_shell_v1_interface, d->shell_version);
  } else if (!strcmp(iface, wp_viewporter_interface.name) && !d->viewporter) {
    d->viewporter = wl_registry_bind(reg, name, &wp_viewporter_interface, 1);
  } else if (!strcmp(iface, wp_fractional_scale_manager_v1_interface.name) && !d->fractional) {
    d->fractional = wl_registry_bind(reg, name, &wp_fractional_scale_manager_v1_interface, 1);
  } else if (!strcmp(iface, ext_session_lock_manager_v1_interface.name) && !d->lock_manager) {
    d->lock_manager = wl_registry_bind(reg, name, &ext_session_lock_manager_v1_interface, 1);
  } else if (!strcmp(iface, zwlr_screencopy_manager_v1_interface.name) && !d->screencopy) {
    d->screencopy_version = umin(version, 3);
    d->screencopy =
        wl_registry_bind(reg, name, &zwlr_screencopy_manager_v1_interface, d->screencopy_version);
  } else if (!strcmp(iface, hyprland_global_shortcuts_manager_v1_interface.name) && !d->shortcuts) {
    d->shortcuts = wl_registry_bind(reg, name, &hyprland_global_shortcuts_manager_v1_interface, 1);
  } else if (!strcmp(iface, wl_output_interface.name)) {
    for (int i = 0; i < RS_MAX_OUTPUTS; i++) {
      rs_output *o = &d->outputs[i];
      if (o->wl) continue;
      o->wl = wl_registry_bind(reg, name, &wl_output_interface, umin(version, 4));
      o->global = name;
      o->scale = 1;
      o->display = d;
      wl_output_add_listener(o->wl, &output_listener, o);
      break;
    }
  }
}
static void on_global_remove(void *data, struct wl_registry *reg UNUSED, uint32_t name) {
  rs_display_t *d = data;
  if (d->seat && name == d->seat_global) {
    seat_destroy(d);
    return;
  }
  for (int i = 0; i < RS_MAX_OUTPUTS; i++) {
    if (!d->outputs[i].wl || d->outputs[i].global != name) continue;
    output_destroy(&d->outputs[i]);
    for (rs_surface *s = g_surfaces; s; s = s->next)
      if (s->display == d) {
        s->entered &= ~(1u << i);
        surface_update_scale(s);
      }
    push_simple(d, RS_EVENT_OUTPUTS_CHANGED, 0, 0, 0, 0, 0, 0);
  }
}
static const struct wl_registry_listener registry_listener = {.global = on_global,
                                                              .global_remove = on_global_remove};

/* ======================================================================== */
/* Display                                                                  */
/* ======================================================================== */

static void surface_free(rs_surface *s);
static void session_lock_settle(rs_display_t *d);

RS_API void rs_display_disconnect(rs_display_t *d) {
  if (!d) return;
  for (rs_surface *s = g_surfaces, *next; s; s = next) {
    next = s->next;
    if (s->display == d) surface_free(s);
  }
  if (d->cursor_surface) wl_surface_destroy(d->cursor_surface);
  if (d->cursor_theme) wl_cursor_theme_destroy(d->cursor_theme);
  seat_destroy(d);
  for (int i = 0; i < RS_MAX_OUTPUTS; i++) output_destroy(&d->outputs[i]);
  xkb_compose_state_unref(d->compose);
  xkb_compose_table_unref(d->compose_table);
  xkb_state_unref(d->xkb_state);
  xkb_keymap_unref(d->keymap);
  xkb_context_unref(d->xkb);
  if (d->shell) {
    if (d->shell_version >= ZWLR_LAYER_SHELL_V1_DESTROY_SINCE_VERSION)
      zwlr_layer_shell_v1_destroy(d->shell);
    else
      wl_proxy_destroy((struct wl_proxy *)d->shell);
  }
  if (d->lock) {
    /* Never unlock on the way out: a lock client that goes away leaves the session locked. */
    if (d->lock_state != RS_LOCK_LOCKED) ext_session_lock_v1_destroy(d->lock);
    d->lock = NULL;
  }
  if (d->lock_manager) ext_session_lock_manager_v1_destroy(d->lock_manager);
  if (d->screencopy) zwlr_screencopy_manager_v1_destroy(d->screencopy);
  for (int i = 0; i < d->shortcut_count; i++)
    if (d->shortcut_list[i]) hyprland_global_shortcut_v1_destroy(d->shortcut_list[i]);
  free(d->shortcut_list);
  if (d->shortcuts) hyprland_global_shortcuts_manager_v1_destroy(d->shortcuts);
  if (d->viewporter) wp_viewporter_destroy(d->viewporter);
  if (d->fractional) wp_fractional_scale_manager_v1_destroy(d->fractional);
  if (d->shm) wl_shm_destroy(d->shm);
  if (d->compositor) wl_compositor_destroy(d->compositor);
  if (d->registry) wl_registry_destroy(d->registry);
  wl_display_flush(d->wl);
  wl_display_disconnect(d->wl);
  free(d->ring);
  free(d);
}

RS_API rs_display_t *rs_display_connect(const char *name) {
  rs_display_t *d = calloc(1, sizeof *d);
  if (!d) return NULL;
  d->wl = wl_display_connect(name && *name ? name : NULL);
  if (!d->wl) {
    free(d);
    return NULL;
  }
  strcpy(d->cursor_name, "default");
  d->repeat_rate = 25;
  d->repeat_delay = 600;
  d->xkb = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  if (d->xkb) {
    const char *locale = getenv("LC_ALL");
    if (!locale || !*locale) locale = getenv("LC_CTYPE");
    if (!locale || !*locale) locale = getenv("LANG");
    if (!locale || !*locale) locale = "C";
    /* A self-built xkbcommon looks for Compose files in its own prefix only. */
    if (!access(X11_LOCALES "/locale.dir", R_OK)) setenv("XLOCALEDIR", X11_LOCALES, 0);
    xkb_context_set_log_level(d->xkb, XKB_LOG_LEVEL_CRITICAL); /* dead keys are optional */
    d->compose_table =
        xkb_compose_table_new_from_locale(d->xkb, locale, XKB_COMPOSE_COMPILE_NO_FLAGS);
    xkb_context_set_log_level(d->xkb, XKB_LOG_LEVEL_ERROR);
    if (d->compose_table)
      d->compose = xkb_compose_state_new(d->compose_table, XKB_COMPOSE_STATE_NO_FLAGS);
  }
  d->registry = wl_display_get_registry(d->wl);
  wl_registry_add_listener(d->registry, &registry_listener, d);
  /* 1st: globals. 2nd: output modes, seat capabilities. 3rd: keymap. */
  for (int i = 0; i < 3; i++)
    if (wl_display_roundtrip(d->wl) < 0) goto fail;
  if (!d->compositor || !d->shm || !d->shell) {
    fprintf(stderr, "react-shell: compositor lacks %s\n",
            !d->shell ? "zwlr_layer_shell_v1" : "wl_compositor/wl_shm");
    goto fail;
  }
  return d;
fail:
  rs_display_disconnect(d);
  return NULL;
}

static int display_lost(rs_display_t *d) {
  if (!d->dead) {
    d->dead = true;
    int err = wl_display_get_error(d->wl);
    if (err == EPROTO) {
      const struct wl_interface *iface = NULL;
      uint32_t id = 0, code = wl_display_get_protocol_error(d->wl, &iface, &id);
      fprintf(stderr, "react-shell: Wayland protocol error %u on %s@%u\n", code,
              iface ? iface->name : "?", id);
    }
  }
  return -1;
}

RS_API int rs_display_get_fd(rs_display_t *d) { return d ? wl_display_get_fd(d->wl) : -1; }

RS_API int rs_display_roundtrip(rs_display_t *d) {
  if (!d || d->dead) return -1;
  int n = wl_display_roundtrip(d->wl);
  return n < 0 ? display_lost(d) : n;
}

RS_API int rs_display_flush(rs_display_t *d) {
  if (!d || d->dead) return -1;
  if (d->held) return 0;
  int n = wl_display_flush(d->wl);
  /* EAGAIN: socket full, poll() finishes it. EPIPE: poll() reads the reason. */
  return n < 0 && errno != EAGAIN && errno != EPIPE ? display_lost(d) : 0;
}

RS_API void rs_display_hold(rs_display_t *d, int hold) {
  if (!d) return;
  d->held = hold != 0;
  if (!hold) rs_display_flush(d);
}

RS_API int rs_display_poll(rs_display_t *d, int timeout_ms) {
  if (!d || d->dead) return -1;
  while (wl_display_prepare_read(d->wl) != 0)
    if (wl_display_dispatch_pending(d->wl) < 0) return display_lost(d);

  /* From here every path must read_events() or cancel_read(). */
  struct pollfd pfd = {.fd = wl_display_get_fd(d->wl), .events = POLLIN};
  if (wl_display_flush(d->wl) < 0) {
    if (errno == EAGAIN) {
      pfd.events |= POLLOUT;
    } else if (errno != EPIPE) {
      wl_display_cancel_read(d->wl);
      return display_lost(d);
    }
  }
  if (d->ring_count) timeout_ms = 0; /* don't sleep on undelivered events */
  if (d->repeat_key) {
    int64_t left = d->repeat_next - now_ms();
    if (left < 0) left = 0;
    if (timeout_ms < 0 || left < timeout_ms) timeout_ms = (int)left;
  }

  int n = poll(&pfd, 1, timeout_ms);
  if (n > 0 && (pfd.revents & (POLLIN | POLLHUP | POLLERR))) {
    if (wl_display_read_events(d->wl) < 0) return display_lost(d);
  } else {
    wl_display_cancel_read(d->wl);
    if (n < 0 && errno != EINTR) return display_lost(d);
  }
  if (n > 0 && (pfd.revents & POLLOUT)) wl_display_flush(d->wl);
  if (wl_display_dispatch_pending(d->wl) < 0) return display_lost(d);
  run_key_repeat(d);
  session_lock_settle(d);
  return (int)d->ring_count;
}

RS_API int rs_display_next_timeout(rs_display_t *d) {
  if (!d || d->dead || !d->repeat_key) return -1;
  int64_t left = d->repeat_next - now_ms();
  return left > 0 ? (int)left : 0;
}

RS_API int rs_wake_create(void) { return eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK); }
RS_API void rs_wake_signal(int fd) {
  uint64_t one = 1;
  ssize_t n UNUSED = write(fd, &one, sizeof one);
}
RS_API void rs_wake_close(int fd) { close(fd); }
RS_API int rs_fd_wait(int fd, int wake_fd) {
  struct pollfd p[2] = {{.fd = wake_fd, .events = POLLIN}, {.fd = fd, .events = POLLIN}};
  while (poll(p, 2, -1) < 0)
    if (errno != EINTR) return -1;
  return p[0].revents ? 0 : 1;
}

RS_API int rs_display_get_output_count(rs_display_t *d) {
  int n = 0;
  while (output_at(d, n)) n++;
  return n;
}
RS_API int rs_display_get_output_size(rs_display_t *d, int idx, int *w, int *h, int *scale) {
  rs_output *o = output_at(d, idx);
  if (!o) return -1;
  bool rotated = o->transform & 1; /* 90, 270 and their flipped variants are odd */
  if (w) *w = rotated ? o->h : o->w;
  if (h) *h = rotated ? o->w : o->h;
  if (scale) *scale = o->scale;
  return 0;
}
RS_API int rs_display_get_output_refresh(rs_display_t *d, int idx) {
  rs_output *o = output_at(d, idx);
  return o ? o->refresh : -1;
}
RS_API int rs_display_get_output_name(rs_display_t *d, int idx, char *out, int cap) {
  rs_output *o = output_at(d, idx);
  if (!o || !out || cap <= 0) return -1;
  snprintf(out, (size_t)cap, "%s", o->name);
  return 0;
}

/* ======================================================================== */
/* Layer surfaces                                                           */
/* ======================================================================== */

static void on_layer_configure(void *data, struct zwlr_layer_surface_v1 *layer, uint32_t serial,
                               uint32_t w, uint32_t h) {
  rs_surface *s = data;
  /* A configure that was in flight when we unmapped; show() asks for a fresh one. */
  if (s->hidden) return;
  zwlr_layer_surface_v1_ack_configure(layer, serial);
  if (!w) w = (uint32_t)s->cfg.width;
  if (!h) h = (uint32_t)s->cfg.height;
  s->w = w < 1 ? 1 : w > MAX_DIM ? MAX_DIM : (int)w;
  s->h = h < 1 ? 1 : h > MAX_DIM ? MAX_DIM : (int)h;
  s->configured = true;
  push_simple(s->display, RS_EVENT_CONFIGURE, s->id, s->w, s->h, 0, 0, 0);
}
static void on_layer_closed(void *data, struct zwlr_layer_surface_v1 *layer UNUSED) {
  rs_surface *s = data;
  s->closed = true;
  push_simple(s->display, RS_EVENT_CLOSED, s->id, 0, 0, 0, 0, 0);
}
static const struct zwlr_layer_surface_v1_listener layer_listener = {
    .configure = on_layer_configure, .closed = on_layer_closed};

static void surface_output(rs_surface *s, struct wl_output *wl, bool entered) {
  for (int i = 0; i < RS_MAX_OUTPUTS; i++)
    if (wl && s->display->outputs[i].wl == wl)
      s->entered = entered ? s->entered | 1u << i : s->entered & ~(1u << i);
  surface_update_scale(s);
}
static void on_surface_enter(void *data, struct wl_surface *wl UNUSED, struct wl_output *o) {
  surface_output(data, o, true);
}
static void on_surface_leave(void *data, struct wl_surface *wl UNUSED, struct wl_output *o) {
  surface_output(data, o, false);
}
static void on_surface_scale(void *data, struct wl_surface *wl UNUSED, int32_t scale) {
  rs_surface *s = data;
  if (s->fractional) return; /* that protocol is more precise */
  s->preferred_scale = true;
  set_scale(s, scale);
}
static void on_fractional_scale(void *data, struct wp_fractional_scale_v1 *f UNUSED,
                                uint32_t scale120) {
  rs_surface *s = data;
  s->fractional_scale = scale120 / 120.0;
  if (s->forced_scale > 0) return;
  if (s->preferred_scale && getenv("RS_SCALE")) return;
  s->preferred_scale = true;
  set_scale(s, scale120 / 120.0);
}
static const struct wp_fractional_scale_v1_listener fractional_listener = {
    .preferred_scale = on_fractional_scale};
static void on_surface_transform(void *data UNUSED, struct wl_surface *wl UNUSED,
                                 uint32_t t UNUSED) {}
static const struct wl_surface_listener surface_listener = {
    .enter = on_surface_enter,
    .leave = on_surface_leave,
    .preferred_buffer_scale = on_surface_scale,
    .preferred_buffer_transform = on_surface_transform,
};

/* ---- session lock -------------------------------------------------------- */

static void on_lock_surface_configure(void *data, struct ext_session_lock_surface_v1 *ls,
                                      uint32_t serial, uint32_t w, uint32_t h) {
  rs_surface *s = data;
  ext_session_lock_surface_v1_ack_configure(ls, serial);
  s->w = w < 1 ? 1 : w > MAX_DIM ? MAX_DIM : (int)w;
  s->h = h < 1 ? 1 : h > MAX_DIM ? MAX_DIM : (int)h;
  s->configured = true;
  push_simple(s->display, RS_EVENT_CONFIGURE, s->id, s->w, s->h, 0, 0, 0);
}
static const struct ext_session_lock_surface_v1_listener lock_surface_listener = {
    .configure = on_lock_surface_configure};

static void on_lock_locked(void *data, struct ext_session_lock_v1 *l UNUSED) {
  rs_display_t *d = data;
  d->lock_state = RS_LOCK_LOCKED;
  push_simple(d, RS_EVENT_LOCK_STATE, 0, RS_LOCK_LOCKED, 0, 0, 0, 0);
}
static void on_lock_finished(void *data, struct ext_session_lock_v1 *l UNUSED) {
  rs_display_t *d = data;
  /* Refused, or taken away. The object is dead either way; lock surfaces show nothing. */
  if (d->lock) ext_session_lock_v1_destroy(d->lock);
  d->lock = NULL;
  d->lock_state = RS_LOCK_FINISHED;
  for (rs_surface *s = g_surfaces; s; s = s->next)
    if (s->display == d && s->lock_surface && !s->closed) {
      s->closed = true;
      push_simple(d, RS_EVENT_CLOSED, s->id, 0, 0, 0, 0, 0);
    }
  push_simple(d, RS_EVENT_LOCK_STATE, 0, RS_LOCK_FINISHED, 0, 0, 0, 0);
}
static const struct ext_session_lock_v1_listener lock_listener = {.locked = on_lock_locked,
                                                                  .finished = on_lock_finished};

RS_API int rs_session_lock(rs_display_t *d) {
  if (!d || d->dead) return -1;
  if (!d->lock_manager) return -2;
  if (d->lock) return 0;
  d->lock = ext_session_lock_manager_v1_lock(d->lock_manager);
  ext_session_lock_v1_add_listener(d->lock, &lock_listener, d);
  d->lock_state = RS_LOCK_PENDING;
  rs_display_flush(d);
  return 0;
}

RS_API int rs_session_unlock(rs_display_t *d) {
  if (!d || d->dead) return -1;
  if (!d->lock) return 0;
  if (d->lock_state == RS_LOCK_LOCKED)
    ext_session_lock_v1_unlock_and_destroy(d->lock);
  else
    ext_session_lock_v1_destroy(d->lock);
  d->lock = NULL;
  d->lock_state = RS_LOCK_NONE;
  /* The surfaces are no longer used; their owner destroys them. */
  for (rs_surface *s = g_surfaces; s; s = s->next)
    if (s->display == d && s->lock_surface) s->closed = true;
  rs_display_flush(d);
  return 0;
}

RS_API int rs_session_lock_state(rs_display_t *d) { return d ? d->lock_state : RS_LOCK_NONE; }

/* Lock surfaces are declarative: the session stays locked while one exists. Checked once per poll,
 * after the program had the chance to replace them, so a re-created surface never unlocks. */
static void session_lock_settle(rs_display_t *d) {
  if (!d->lock) {
    if (d->lock_state == RS_LOCK_FINISHED) {
      bool any = false;
      for (rs_surface *s = g_surfaces; s && !any; s = s->next)
        any = s->display == d && s->lock_surface;
      if (!any) d->lock_state = RS_LOCK_NONE;
    }
    return;
  }
  for (rs_surface *s = g_surfaces; s; s = s->next)
    if (s->display == d && s->lock_surface) return;
  rs_session_unlock(d);
}

/* A zero size without opposing anchors is a fatal protocol error. */
static bool size_ok(uint32_t anchor, int w, int h) {
  const uint32_t vert = ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP | ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM;
  const uint32_t horiz = ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT | ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT;
  return w >= 0 && h >= 0 && w <= MAX_DIM && h <= MAX_DIM &&
         (w > 0 || (anchor & horiz) == horiz) && (h > 0 || (anchor & vert) == vert);
}

static void send_config(rs_surface *s) {
  const rs_config *c = &s->cfg;
  int kb = c->kb < 0 || c->kb > 2 ? 0 : c->kb;
  if (kb == 2 && s->display->shell_version < 4) kb = 0; /* on-demand needs v4 */
  zwlr_layer_surface_v1_set_size(s->layer, (uint32_t)c->width, (uint32_t)c->height);
  zwlr_layer_surface_v1_set_anchor(s->layer, s->anchor);
  zwlr_layer_surface_v1_set_exclusive_zone(s->layer, c->zone);
  zwlr_layer_surface_v1_set_margin(s->layer, c->mt, c->mr, c->mb, c->ml);
  zwlr_layer_surface_v1_set_keyboard_interactivity(s->layer, (uint32_t)kb);
}

RS_API int32_t rs_surface_create(rs_display_t *d, int layer, uint32_t anchor, int width, int height,
                                 int exclusive_zone, int margin_t, int margin_r, int margin_b,
                                 int margin_l, int kb_interactivity, int output_idx,
                                 const char *ns) {
  if (!d || d->dead || layer < 0 || layer > RS_LAYER_LOCK || anchor > 15 ||
      (layer != RS_LAYER_LOCK && !size_ok(anchor, width, height)))
    return -1;
  if (layer == RS_LAYER_LOCK && rs_session_lock(d) < 0) return -1;
  rs_surface *s = calloc(1, sizeof *s);
  if (!s) return -1;
  rs_output *o = output_at(d, output_idx);
  s->id = g_next_id++;
  s->display = d;
  s->anchor = anchor;
  s->scale = o && d->compositor_version >= 3 ? o->scale : 1;
  s->applied_scale = 1;
  s->cfg = (rs_config){width,    height,   exclusive_zone, margin_t,
                       margin_r, margin_b, margin_l,       kb_interactivity};
  s->wl = wl_compositor_create_surface(d->compositor);
  wl_surface_add_listener(s->wl, &surface_listener, s);
  if (d->viewporter && d->fractional) {
    s->viewport = wp_viewporter_get_viewport(d->viewporter, s->wl);
    s->fractional = wp_fractional_scale_manager_v1_get_fractional_scale(d->fractional, s->wl);
    wp_fractional_scale_v1_add_listener(s->fractional, &fractional_listener, s);
    const char *forced = getenv("RS_SCALE"); /* for testing: render at this scale */
    if (forced && atof(forced) > 0) {
      s->preferred_scale = true;
      set_scale(s, atof(forced));
    }
  }
  if (layer == RS_LAYER_LOCK) {
    /* One per output, and the surface must not have been committed before. */
    if (!o) o = output_at(d, 0);
    if (!o) {
      if (s->viewport) wp_viewport_destroy(s->viewport);
      if (s->fractional) wp_fractional_scale_v1_destroy(s->fractional);
      wl_surface_destroy(s->wl);
      free(s);
      return -1;
    }
    s->lock_surface = ext_session_lock_v1_get_lock_surface(d->lock, s->wl, o->wl);
    ext_session_lock_surface_v1_add_listener(s->lock_surface, &lock_surface_listener, s);
  } else {
    s->layer = zwlr_layer_shell_v1_get_layer_surface(d->shell, s->wl, o ? o->wl : NULL,
                                                     (uint32_t)layer, ns && *ns ? ns : "react-shell");
    zwlr_layer_surface_v1_add_listener(s->layer, &layer_listener, s);
    send_config(s);
    wl_surface_commit(s->wl); /* initial bufferless commit: asks for a configure */
  }
  s->next = g_surfaces;
  g_surfaces = s;
  rs_display_flush(d);
  return s->id;
}

static void surface_free(rs_surface *s) {
  rs_display_t *d = s->display;
  for (rs_surface **p = &g_surfaces; *p; p = &(*p)->next)
    if (*p == s) {
      *p = s->next;
      break;
    }
  abort_frame(s);
  cancel_frame_callback(s);
  if (d) {
    if (d->pointer_focus == s) d->pointer_focus = NULL;
    if (d->kb_focus == s) {
      d->kb_focus = NULL;
      d->repeat_key = 0;
    }
    drop_events(d, s->id);
  }
  if (s->viewport) wp_viewport_destroy(s->viewport);
  if (s->fractional) wp_fractional_scale_v1_destroy(s->fractional);
  if (s->layer) zwlr_layer_surface_v1_destroy(s->layer);
  if (s->lock_surface) ext_session_lock_surface_v1_destroy(s->lock_surface);
  if (s->wl) wl_surface_destroy(s->wl);
  while (s->buffers) buffer_destroy(s->buffers);
  free(s);
}

RS_API void rs_surface_destroy(rs_display_t *d, int32_t sid) {
  rs_surface *s = find_surface(d, sid);
  if (!s) return;
  surface_free(s);
  if (sid > 0) rs_display_flush(d);
}

static rs_surface *find_layer(rs_display_t *d, int32_t sid) {
  rs_surface *s = d && !d->dead && sid > 0 ? find_surface(d, sid) : NULL;
  return s && !s->closed ? s : NULL;
}

RS_API void rs_surface_update_config(rs_display_t *d, int32_t sid, int width, int height,
                                     int exclusive_zone, int mt, int mr, int mb, int ml,
                                     int kb_interactivity) {
  rs_surface *s = find_layer(d, sid);
  if (!s || !s->layer || !size_ok(s->anchor, width, height)) return;
  rs_config cfg = {width, height, exclusive_zone, mt, mr, mb, ml, kb_interactivity};
  if (!memcmp(&cfg, &s->cfg, sizeof cfg)) return;
  s->cfg = cfg;
  if (s->hidden) return; /* sent when shown */
  send_config(s);
  wl_surface_commit(s->wl);
  rs_display_flush(d);
}

RS_API void rs_surface_set_visible(rs_display_t *d, int32_t sid, int visible) {
  rs_surface *s = find_layer(d, sid);
  if (!s || !s->layer || s->hidden == !visible) return; /* lock surfaces can't unmap */
  if (visible) {
    /* Unmapping invalidated every configure sent before it. Drain those while
     * on_layer_configure still ignores them: acking one is a protocol error. */
    if (wl_display_roundtrip(d->wl) < 0) {
      display_lost(d);
      return;
    }
    if (s->closed) return;
  }
  s->hidden = !visible;
  if (s->hidden) {
    abort_frame(s);
    cancel_frame_callback(s);
    s->configured = s->mapped = false;
    s->last = NULL; /* the next frame must not be a partial one */
    wl_surface_attach(s->wl, NULL, 0, 0);
  } else {
    /* Unmapping reset the role state, so start over as if newly created. */
    send_config(s);
  }
  wl_surface_commit(s->wl);
  rs_display_flush(d);
}

RS_API void rs_surface_set_layer(rs_display_t *d, int32_t sid, int layer, uint32_t anchor) {
  rs_surface *s = find_layer(d, sid);
  if (!s || !s->layer || layer < 0 || layer > 3 || anchor > 15 || !size_ok(anchor, s->cfg.width, s->cfg.height))
    return;
  s->anchor = anchor;
  if (d->shell_version >= ZWLR_LAYER_SURFACE_V1_SET_LAYER_SINCE_VERSION)
    zwlr_layer_surface_v1_set_layer(s->layer, (uint32_t)layer);
  zwlr_layer_surface_v1_set_anchor(s->layer, anchor);
  if (s->hidden) return;
  wl_surface_commit(s->wl);
  rs_display_flush(d);
}

RS_API void rs_surface_set_input_rects(rs_display_t *d, int32_t sid, const int32_t *rects, int n) {
  rs_surface *s = find_layer(d, sid);
  if (!s) return;
  if (n < 0 || (n > 0 && !rects)) {
    wl_surface_set_input_region(s->wl, NULL);
  } else {
    struct wl_region *region = wl_compositor_create_region(d->compositor);
    for (int i = 0; i < n; i++, rects += 4)
      if (rects[2] > 0 && rects[3] > 0)
        wl_region_add(region, rects[0], rects[1], rects[2], rects[3]);
    wl_surface_set_input_region(s->wl, region);
    wl_region_destroy(region);
  }
  /* A lock surface must never be committed without a buffer; the first frame carries it. */
  if (!s->hidden && (s->layer || s->mapped)) wl_surface_commit(s->wl);
  rs_display_flush(d);
}

/* Draw this surface at `scale` buffer pixels per logical pixel and let the compositor
 * stretch it (viewport). Below 1 it is for soft, full-screen washes that need few pixels.
 * 0 goes back to the compositor's scale. -2: no viewporter, so it can't stretch. */
RS_API int rs_surface_set_render_scale(rs_display_t *d, int32_t sid, double scale) {
  rs_surface *s = find_layer(d, sid);
  if (!s) return -1;
  if (!s->viewport) return -2;
  if (!(scale > 0) || scale > 16) {
    if (s->forced_scale <= 0) return 0;
    s->forced_scale = 0;
    if (s->fractional_scale > 0) set_scale(s, s->fractional_scale);
    return 0;
  }
  s->forced_scale = scale;
  s->preferred_scale = true;
  set_scale(s, scale);
  return 0;
}

RS_API void rs_surface_get_size(rs_display_t *d, int32_t sid, int *w, int *h, int *configured) {
  rs_surface *s = find_surface(d, sid);
  if (w) *w = s ? s->w : 0;
  if (h) *h = s ? s->h : 0;
  if (configured) *configured = s && s->configured && !s->closed;
}

RS_API double rs_surface_get_scale(rs_display_t *d, int32_t sid) {
  rs_surface *s = find_surface(d, sid);
  return s ? s->scale : 0;
}

RS_API int32_t rs_offscreen_create(int w, int h) {
  if (w < 1 || h < 1 || w > MAX_DIM || h > MAX_DIM) return 0;
  rs_surface *s = calloc(1, sizeof *s);
  if (!s) return 0;
  s->id = -g_next_id++;
  s->w = w;
  s->h = h;
  s->scale = 1;
  s->configured = true;
  s->next = g_surfaces;
  g_surfaces = s;
  return s->id;
}
RS_API void rs_offscreen_set_scale(int32_t sid, double scale) {
  rs_surface *s = sid < 0 ? find_surface(NULL, sid) : NULL;
  if (s && scale > 0 && scale <= 16) s->scale = scale;
}
RS_API void rs_offscreen_destroy(int32_t sid) {
  if (sid < 0) rs_surface_destroy(NULL, sid);
}

/* ======================================================================== */
/* Frames                                                                   */
/* ======================================================================== */

static void on_frame_done(void *data, struct wl_callback *cb, uint32_t time) {
  rs_surface *s = data;
  wl_callback_destroy(cb);
  s->frame_cb = NULL;
  push_simple(s->display, RS_EVENT_FRAME, s->id, 0, 0, 0, 0, time);
}
static const struct wl_callback_listener frame_listener = {.done = on_frame_done};

static void add_frame_callback(rs_surface *s) {
  if (s->frame_cb) return; /* one is already pending */
  s->frame_cb = wl_surface_frame(s->wl);
  wl_callback_add_listener(s->frame_cb, &frame_listener, s);
}

static int imax(int a, int b) { return a > b ? a : b; }
static int imin(int a, int b) { return a < b ? a : b; }
static bool rect_empty(rs_rect r) { return r.x1 <= r.x0 || r.y1 <= r.y0; }
static rs_rect rect_union(rs_rect a, rs_rect b) {
  if (rect_empty(a)) return b;
  if (rect_empty(b)) return a;
  return (rs_rect){imin(a.x0, b.x0), imin(a.y0, b.y0), imax(a.x1, b.x1), imax(a.y1, b.y1)};
}

/* Copy r between two buffers of the same size. */
static void copy_pixels(const rs_buffer *src, rs_buffer *dst, rs_rect r) {
  if (rect_empty(r)) return;
  cairo_surface_flush(src->image);
  cairo_surface_flush(dst->image);
  size_t stride = (size_t)cairo_image_surface_get_stride(dst->image);
  const unsigned char *from = cairo_image_surface_get_data(src->image);
  unsigned char *to = cairo_image_surface_get_data(dst->image);
  for (int y = r.y0; y < r.y1; y++) {
    size_t at = (size_t)y * stride + (size_t)r.x0 * 4;
    memcpy(to + at, from + at, (size_t)(r.x1 - r.x0) * 4);
  }
  cairo_surface_mark_dirty(dst->image);
}

/* damage: `count` times logical x, y, w, h; NULL redraws everything. */
static int begin_pixels(rs_display_t *d, int32_t sid, const double *damage, int count) {
  rs_surface *s = find_surface(d, sid);
  if (!s || s->closed || (s->display && s->display->dead)) return -1;
  if (!s->configured || s->hidden) return 0;
  abort_frame(s); /* an unfinished frame is simply restarted */
  bool exhausted = false;
  rs_buffer *b = buffer_acquire(s, &exhausted);
  if (!b) return exhausted ? 0 : -1;
  cairo_t *cr = cairo_create(b->image);
  if (cairo_status(cr) != CAIRO_STATUS_SUCCESS) {
    cairo_destroy(cr);
    return -1;
  }
  double sx = (double)b->w / s->w, sy = (double)b->h / s->h;
  bool partial = damage && s->last && buffer_fits(s, s->last);
  s->damage[0] = (rs_rect){0, 0, b->w, b->h};
  s->damage_count = 1;
  if (partial) {
    /* Carry over what changed since this buffer was shown, then redraw only
     * the damage, widened by a pixel for antialiased edges. */
    if (b != s->last) copy_pixels(s->last, b, b->stale);
    s->damage_count = 0;
    for (int i = 0; i < count; i++, damage += 4) {
      double x1 = fmin((damage[0] + damage[2]) * sx + 1, b->w);
      double y1 = fmin((damage[1] + damage[3]) * sy + 1, b->h);
      rs_rect r = {(int)floor(fmin(fmax(damage[0] * sx - 1, 0), b->w)),
                   (int)floor(fmin(fmax(damage[1] * sy - 1, 0), b->h)), (int)ceil(fmax(x1, 0)),
                   (int)ceil(fmax(y1, 0))};
      if (rect_empty(r)) continue;
      if (s->damage_count == MAX_DAMAGE)
        s->damage[MAX_DAMAGE - 1] = rect_union(s->damage[MAX_DAMAGE - 1], r);
      else
        s->damage[s->damage_count++] = r;
    }
    for (int i = 0; i < s->damage_count; i++) {
      rs_rect r = s->damage[i];
      cairo_rectangle(cr, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }
    cairo_clip(cr); /* no rectangles: draws nothing */
  }
  cairo_set_operator(cr, CAIRO_OPERATOR_CLEAR);
  cairo_paint(cr);
  cairo_set_operator(cr, CAIRO_OPERATOR_OVER);
  cairo_set_antialias(cr, CAIRO_ANTIALIAS_BEST);
  cairo_scale(cr, sx, sy);
  s->cr = cr;
  s->cur = b;
  return partial ? 2 : 1;
}

RS_API int rs_surface_fill(rs_display_t *d, int32_t sid, double r, double g, double b, double a) {
  rs_surface *s = find_layer(d, sid);
  if (!s || s->closed || d->dead) return -1;
  if (!s->viewport) return -2; /* the compositor can't stretch */
  bool was_solid = s->solid;
  s->solid = true;
  int begun = begin_pixels(d, sid, NULL, 0);
  if (begun != 1) {
    s->solid = was_solid;
    return begun;
  }
  cairo_set_operator(s->cr, CAIRO_OPERATOR_SOURCE);
  cairo_set_source_rgba(s->cr, r, g, b, a);
  cairo_paint(s->cr);
  return rs_surface_end_frame(d, sid, 1) == 0 ? 1 : -1;
}

static int begin_frame(rs_display_t *d, int32_t sid, const double *damage, int count) {
  rs_surface *s = find_surface(d, sid);
  bool was_solid = s && s->solid;
  if (s) s->solid = false;
  int begun = begin_pixels(d, sid, damage, count);
  if (s && begun < 1) s->solid = was_solid;
  return begun;
}

RS_API int rs_surface_begin_frame(rs_display_t *d, int32_t sid) {
  return begin_frame(d, sid, NULL, 0);
}
RS_API int rs_surface_begin_frame_damage(rs_display_t *d, int32_t sid, double x, double y, double w,
                                         double h) {
  bool finite = isfinite(x) && isfinite(y) && isfinite(w) && isfinite(h);
  return begin_frame(d, sid, finite ? (double[]){x, y, w, h} : NULL, 1);
}
RS_API int rs_surface_begin_frame_rects(rs_display_t *d, int32_t sid, const double *rects, int count) {
  if (!rects || count < 1) return begin_frame(d, sid, NULL, 0);
  for (int i = 0; i < count * 4; i++)
    if (!isfinite(rects[i])) return begin_frame(d, sid, NULL, 0);
  return begin_frame(d, sid, rects, count);
}

static void pop_entry(rs_surface *s) {
  double alpha = s->stack[--s->depth];
  if (alpha >= 0 && alpha < 1) {
    cairo_pop_group_to_source(s->cr);
    cairo_paint_with_alpha(s->cr, alpha);
  }
  cairo_restore(s->cr);
}

RS_API int rs_surface_end_frame(rs_display_t *d, int32_t sid, int request_frame_callback) {
  rs_surface *s = find_surface(d, sid);
  if (!s || !s->cr) return -1;
  while (s->depth) pop_entry(s);
  rs_buffer *b = s->cur;
  cairo_status_t status = cairo_status(s->cr);
  cairo_surface_flush(b->image);
  s->cur = NULL;
  abort_frame(s);
  s->last = b;
  for (rs_buffer *o = s->buffers; o; o = o->next)
    for (int i = 0; i < s->damage_count; i++) o->stale = rect_union(o->stale, s->damage[i]);
  b->stale = (rs_rect){0, 0, 0, 0};
  if (status != CAIRO_STATUS_SUCCESS)
    fprintf(stderr, "react-shell: cairo: %s\n", cairo_status_to_string(status));
  if (!s->display) return status == CAIRO_STATUS_SUCCESS ? 0 : -1;
  if (s->display->dead || s->closed) return -1;

  if (s->viewport) {
    /* From the buffer, not s->w: a configure may have arrived mid-frame. */
    int dw = (int)lround(b->w / s->scale), dh = (int)lround(b->h / s->scale);
    if (buffer_fits(s, b)) dw = s->w, dh = s->h;
    if (dw != s->dest_w || dh != s->dest_h)
      wp_viewport_set_destination(s->viewport, s->dest_w = dw, s->dest_h = dh);
  } else if (s->applied_scale != (int)s->scale) {
    s->applied_scale = (int)s->scale;
    wl_surface_set_buffer_scale(s->wl, s->applied_scale);
  }
  wl_surface_attach(s->wl, b->wl, 0, 0);
  if (s->display->compositor_version >= 4)
    for (int i = 0; i < s->damage_count; i++) {
      rs_rect r = s->damage[i];
      wl_surface_damage_buffer(s->wl, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }
  else
    wl_surface_damage(s->wl, 0, 0, INT32_MAX, INT32_MAX);
  if (request_frame_callback) add_frame_callback(s);
  b->busy = s->mapped = true;
  wl_surface_commit(s->wl);
  return rs_display_flush(d);
}

RS_API int rs_surface_request_frame(rs_display_t *d, int32_t sid) {
  rs_surface *s = find_layer(d, sid);
  if (!s || s->hidden || !s->mapped) return -1; /* nothing on screen: no frames */
  if (s->frame_cb) return 0;
  add_frame_callback(s);
  wl_surface_commit(s->wl);
  return rs_display_flush(d);
}

static rs_buffer *readable_buffer(rs_display_t *d, int32_t sid) {
  rs_surface *s = find_surface(d, sid);
  rs_buffer *b = s ? (s->cur ? s->cur : s->last) : NULL;
  if (b) cairo_surface_flush(b->image);
  return b;
}

RS_API int rs_surface_save_png(rs_display_t *d, int32_t sid, const char *path) {
  rs_buffer *b = readable_buffer(d, sid);
  if (!b || !path) return -1;
  return cairo_surface_write_to_png(b->image, path) == CAIRO_STATUS_SUCCESS ? 0 : -1;
}

RS_API uint32_t rs_surface_get_pixel(rs_display_t *d, int32_t sid, int x, int y) {
  rs_buffer *b = readable_buffer(d, sid);
  if (!b || x < 0 || y < 0 || x >= b->w || y >= b->h) return 0;
  uint32_t px;
  memcpy(&px,
         cairo_image_surface_get_data(b->image) +
             (size_t)y * (size_t)cairo_image_surface_get_stride(b->image) + (size_t)x * 4,
         4);
  return px;
}

/* ======================================================================== */
/* Drawing: state                                                           */
/* ======================================================================== */

/* Surface with an open frame, else NULL. */
static rs_surface *drawing(rs_display_t *d, int32_t sid) {
  rs_surface *s = find_surface(d, sid);
  return s && s->cr ? s : NULL;
}
static cairo_t *cr_of(rs_display_t *d, int32_t sid) {
  rs_surface *s = drawing(d, sid);
  return s ? s->cr : NULL;
}

/* One non-finite coordinate would put the cairo_t in a sticky error state and
 * lose the rest of the frame. */
static bool box_ok(double x, double y, double w, double h) {
  return isfinite(x) && isfinite(y) && isfinite(w) && isfinite(h) && w > 0 && h > 0;
}

/* Pushes beyond MAX_STACK are counted so their pops stay balanced. */
static void push_entry(rs_surface *s, double alpha) {
  if (s->depth == MAX_STACK) {
    s->overflow++;
    return;
  }
  s->stack[s->depth++] = alpha;
  cairo_save(s->cr);
  if (alpha >= 0 && alpha < 1) cairo_push_group(s->cr);
}

/* Pop through the nearest entry of the wanted kind; ignore unbalanced pops. */
static void pop_kind(rs_surface *s, bool opacity) {
  if (s->overflow) {
    s->overflow--;
    return;
  }
  int i = s->depth - 1;
  while (i >= 0 && (s->stack[i] >= 0) != opacity) i--;
  if (i < 0) return;
  while (s->depth > i) pop_entry(s);
}

RS_API void rs_draw_save(rs_display_t *d, int32_t sid) {
  rs_surface *s = drawing(d, sid);
  if (s) push_entry(s, -1);
}
RS_API void rs_draw_restore(rs_display_t *d, int32_t sid) {
  rs_surface *s = drawing(d, sid);
  if (s) pop_kind(s, false);
}
RS_API void rs_draw_push_opacity(rs_display_t *d, int32_t sid, double alpha) {
  rs_surface *s = drawing(d, sid);
  if (s) push_entry(s, alpha >= 1 ? 1 : alpha > 0 ? alpha : 0);
}
RS_API void rs_draw_pop_opacity(rs_display_t *d, int32_t sid) {
  rs_surface *s = drawing(d, sid);
  if (s) pop_kind(s, true);
}

RS_API void rs_draw_translate(rs_display_t *d, int32_t sid, double x, double y) {
  cairo_t *cr = cr_of(d, sid);
  if (cr && isfinite(x) && isfinite(y)) cairo_translate(cr, x, y);
}
static double safe_scale(double v) {
  return fabs(v) >= 1e-4 ? v : v < 0 ? -1e-4 : 1e-4; /* 0 is a singular matrix */
}
RS_API void rs_draw_scale(rs_display_t *d, int32_t sid, double sx, double sy) {
  cairo_t *cr = cr_of(d, sid);
  if (cr && isfinite(sx) && isfinite(sy)) cairo_scale(cr, safe_scale(sx), safe_scale(sy));
}
RS_API void rs_draw_rotate(rs_display_t *d, int32_t sid, double radians) {
  cairo_t *cr = cr_of(d, sid);
  if (cr && isfinite(radians)) cairo_rotate(cr, radians);
}

/* ======================================================================== */
/* Drawing: shapes                                                          */
/* ======================================================================== */

static double clamp_radius(double r, double max) { return r > 0 ? (r < max ? r : max) : 0; }

/* Appends a subpath; the caller owns new_path. */
static void rounded_path(cairo_t *cr, double x, double y, double w, double h, double tl, double tr,
                         double br, double bl) {
  double max = fmin(w, h) / 2;
  tl = clamp_radius(tl, max);
  tr = clamp_radius(tr, max);
  br = clamp_radius(br, max);
  bl = clamp_radius(bl, max);
  if (tl + tr + br + bl <= 0) {
    cairo_rectangle(cr, x, y, w, h);
    return;
  }
  cairo_new_sub_path(cr);
  if (tr > 0) cairo_arc(cr, x + w - tr, y + tr, tr, -PI / 2, 0);
  else cairo_line_to(cr, x + w, y);
  if (br > 0) cairo_arc(cr, x + w - br, y + h - br, br, 0, PI / 2);
  else cairo_line_to(cr, x + w, y + h);
  if (bl > 0) cairo_arc(cr, x + bl, y + h - bl, bl, PI / 2, PI);
  else cairo_line_to(cr, x, y + h);
  if (tl > 0) cairo_arc(cr, x + tl, y + tl, tl, PI, 3 * PI / 2);
  else cairo_line_to(cr, x, y);
  cairo_close_path(cr);
}

RS_API void rs_draw_clip_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                      double h, double rtl, double rtr, double rbr, double rbl) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr) return;
  cairo_new_path(cr);
  if (box_ok(x, y, w, h)) rounded_path(cr, x, y, w, h, rtl, rtr, rbr, rbl);
  cairo_clip(cr); /* an empty box clips everything */
}

RS_API void rs_draw_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                 double h, double rtl, double rtr, double rbr, double rbl, double r,
                                 double g, double b, double a) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !box_ok(x, y, w, h) || !(a > 0)) return;
  cairo_set_source_rgba(cr, r, g, b, a);
  cairo_new_path(cr);
  rounded_path(cr, x, y, w, h, rtl, rtr, rbr, rbl);
  cairo_fill(cr);
}

RS_API void rs_draw_linear_gradient_stops(rs_display_t *d, int32_t sid, double x, double y,
                                          double w, double h, double rtl, double rtr, double rbr,
                                          double rbl, double angle_deg, const double *stops,
                                          int count) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !box_ok(x, y, w, h) || !isfinite(angle_deg) || !stops || count < 1) return;
  double rad = angle_deg * PI / 180, dx = sin(rad), dy = -cos(rad);
  double half = (fabs(w * dx) + fabs(h * dy)) / 2, cx = x + w / 2, cy = y + h / 2;
  cairo_pattern_t *p = cairo_pattern_create_linear(cx - dx * half, cy - dy * half, cx + dx * half,
                                                   cy + dy * half);
  for (int i = 0; i < count; i++, stops += 5)
    cairo_pattern_add_color_stop_rgba(p, stops[0], stops[1], stops[2], stops[3], stops[4]);
  cairo_set_source(cr, p);
  cairo_pattern_destroy(p);
  cairo_new_path(cr);
  rounded_path(cr, x, y, w, h, rtl, rtr, rbr, rbl);
  cairo_fill(cr);
}

RS_API void rs_draw_linear_gradient(rs_display_t *d, int32_t sid, double x, double y, double w,
                                    double h, double rtl, double rtr, double rbr, double rbl,
                                    double angle_deg, double r1, double g1, double b1, double a1,
                                    double r2, double g2, double b2, double a2) {
  const double stops[10] = {0, r1, g1, b1, a1, 1, r2, g2, b2, a2};
  rs_draw_linear_gradient_stops(d, sid, x, y, w, h, rtl, rtr, rbr, rbl, angle_deg, stops, 2);
}

RS_API void rs_draw_stroke_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                        double h, double rtl, double rtr, double rbr, double rbl,
                                        double line_w, double r, double g, double b, double a) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !box_ok(x, y, w, h) || !(a > 0) || !(line_w > 0)) return;
  double max = fmin(w, h) / 2, in = line_w / 2;
  cairo_set_source_rgba(cr, r, g, b, a);
  cairo_new_path(cr);
  if (line_w >= max) { /* the border covers the whole box */
    rounded_path(cr, x, y, w, h, rtl, rtr, rbr, rbl);
    cairo_fill(cr);
    return;
  }
  rounded_path(cr, x + in, y + in, w - line_w, h - line_w, clamp_radius(rtl, max) - in,
               clamp_radius(rtr, max) - in, clamp_radius(rbr, max) - in,
               clamp_radius(rbl, max) - in);
  cairo_set_line_width(cr, line_w);
  cairo_stroke(cr);
}

RS_API void rs_draw_circle(rs_display_t *d, int32_t sid, double cx, double cy, double radius,
                           double r, double g, double b, double a) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !box_ok(cx, cy, radius, radius) || !(a > 0)) return;
  cairo_set_source_rgba(cr, r, g, b, a);
  cairo_new_path(cr);
  cairo_arc(cr, cx, cy, radius, 0, 2 * PI);
  cairo_fill(cr);
}

RS_API void rs_draw_arc(rs_display_t *d, int32_t sid, double cx, double cy, double radius,
                        double line_w, double start_rad, double end_rad, double r, double g,
                        double b, double a) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !box_ok(cx, cy, radius, line_w) || !isfinite(start_rad) || !isfinite(end_rad) ||
      start_rad == end_rad || !(a > 0))
    return;
  cairo_set_source_rgba(cr, r, g, b, a);
  cairo_set_line_width(cr, line_w);
  cairo_set_line_cap(cr, CAIRO_LINE_CAP_ROUND);
  cairo_new_path(cr);
  if (end_rad > start_rad)
    cairo_arc(cr, cx, cy, radius, start_rad, fmin(end_rad, start_rad + 2 * PI));
  else
    cairo_arc_negative(cr, cx, cy, radius, start_rad, fmax(end_rad, start_rad - 2 * PI));
  cairo_stroke(cr);
  cairo_set_line_cap(cr, CAIRO_LINE_CAP_BUTT);
}

RS_API void rs_draw_path(rs_display_t *d, int32_t sid, const double *ops, int len, double line_w,
                         double r, double g, double b, double a) {
  static const int argc[] = {2, 2, 6, 5, 0};
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !ops || !(a > 0)) return;
  for (int i = 0; i < len; i++)
    if (!isfinite(ops[i])) return;
  cairo_new_path(cr);
  for (int i = 0; i < len;) {
    int op = (int)ops[i++];
    if (op < 0 || op > 4 || i + argc[op] > len) break;
    const double *v = ops + i;
    switch (op) {
    case 0: cairo_move_to(cr, v[0], v[1]); break;
    case 1: cairo_line_to(cr, v[0], v[1]); break;
    case 2: cairo_curve_to(cr, v[0], v[1], v[2], v[3], v[4], v[5]); break;
    case 3:
      if (v[2] > 0) cairo_arc(cr, v[0], v[1], v[2], v[3], v[4]);
      break;
    case 4: cairo_close_path(cr); break;
    }
    i += argc[op];
  }
  cairo_set_source_rgba(cr, r, g, b, a);
  if (line_w > 0) {
    cairo_set_line_width(cr, line_w);
    cairo_set_line_cap(cr, CAIRO_LINE_CAP_ROUND);
    cairo_set_line_join(cr, CAIRO_LINE_JOIN_ROUND);
    cairo_stroke(cr);
    cairo_set_line_cap(cr, CAIRO_LINE_CAP_BUTT);
    cairo_set_line_join(cr, CAIRO_LINE_JOIN_MITER);
  } else {
    cairo_fill(cr);
  }
}

/* ======================================================================== */
/* Drawing: other surfaces                                                  */
/* ======================================================================== */

/* The last frame of an offscreen surface, as one picture. */
RS_API void rs_draw_offscreen(rs_display_t *d, int32_t sid, int32_t source, double x, double y,
                              double alpha) {
  cairo_t *cr = cr_of(d, sid);
  rs_surface *src = source < 0 && source != sid ? find_surface(NULL, source) : NULL;
  if (!cr || !src || !src->last || !isfinite(x) || !isfinite(y) || !(alpha > 0)) return;
  rs_buffer *b = src->last;
  cairo_save(cr);
  cairo_translate(cr, x, y);
  cairo_scale(cr, (double)src->w / b->w, (double)src->h / b->h);
  cairo_rectangle(cr, 0, 0, b->w, b->h);
  cairo_clip(cr);
  /* Resizing and fading at once is several times slower than one after the other. */
  cairo_matrix_t m;
  cairo_get_matrix(cr, &m);
  bool grouped = alpha < 1 && (m.xx != 1 || m.yy != 1 || m.xy != 0 || m.yx != 0);
  if (grouped) {
    cairo_push_group(cr);
    cairo_set_operator(cr, CAIRO_OPERATOR_SOURCE);
  }
  cairo_set_source_surface(cr, b->image, 0, 0);
  /* Cairo's default for shrinking is much slower, for a difference nobody sees in motion. */
  cairo_pattern_set_filter(cairo_get_source(cr), CAIRO_FILTER_BILINEAR);
  if (grouped) {
    cairo_paint(cr);
    cairo_pop_group_to_source(cr);
  }
  cairo_paint_with_alpha(cr, fmin(alpha, 1));
  cairo_restore(cr);
}

/* ======================================================================== */
/* Drawing: pictures                                                        */
/* ======================================================================== */

RS_API int rs_image_size(const char *path, int *w, int *h) {
  return path && images_size(path, w, h) ? 0 : -1;
}

RS_API int rs_image_add(const char *name, const uint8_t *data, int len) {
  return name && data && len > 0 && images_add(name, data, (size_t)len) ? 0 : -1;
}

/* fit: 0 stretches, 1 contains, 2 covers. */
RS_API int rs_draw_image(rs_display_t *d, int32_t sid, const char *path, double x, double y,
                         double w, double h, double rtl, double rtr, double rbr, double rbl,
                         int fit) {
  rs_surface *s = drawing(d, sid);
  int iw, ih;
  if (!s || !path || !box_ok(x, y, w, h) || w > MAX_DIM || h > MAX_DIM || !images_size(path, &iw, &ih))
    return -1;
  cairo_t *cr = s->cr;
  double sx = w / iw, sy = h / ih;
  if (fit == 1) sx = sy = fmin(sx, sy);
  if (fit == 2) sx = sy = fmax(sx, sy);
  double dw = iw * sx, dh = ih * sy;
  /* Scaled once, well, to the size it has on screen. An animated scale is applied on top of that. */
  int pw = (int)lround(dw * s->scale), ph = (int)lround(dh * s->scale);
  cairo_surface_t *picture = images_get(path, pw > 0 ? pw : 1, ph > 0 ? ph : 1);
  if (!picture) return -1;
  pw = cairo_image_surface_get_width(picture), ph = cairo_image_surface_get_height(picture);
  double dx = x + (w - dw) / 2, dy = y + (h - dh) / 2;

  cairo_save(cr);
  cairo_new_path(cr);
  rounded_path(cr, x, y, w, h, rtl, rtr, rbr, rbl);
  cairo_clip(cr);
  cairo_translate(cr, dx, dy);
  cairo_matrix_t m;
  cairo_get_matrix(cr, &m);
  if (m.xy == 0 && m.yx == 0 && m.xx == s->scale && m.yy == s->scale) {
    m.x0 = round(m.x0), m.y0 = round(m.y0); /* on whole pixels, or it blurs */
    cairo_set_matrix(cr, &m);
  }
  cairo_scale(cr, dw / pw, dh / ph);
  cairo_set_source_surface(cr, picture, 0, 0);
  cairo_pattern_set_filter(cairo_get_source(cr), CAIRO_FILTER_BILINEAR);
  cairo_rectangle(cr, 0, 0, pw, ph);
  cairo_fill(cr);
  cairo_restore(cr);
  return 0;
}

/* ======================================================================== */
/* Drawing: shadows                                                         */
/* ======================================================================== */

/* Blurred rounded-rect masks are cached, so a resting or moving shadow costs
 * one mask composite; only resizing re-blurs. */
#define SHADOW_SLOTS 48
#define SHADOW_CACHE_BYTES (32u << 20)

typedef struct {
  double w, h, radius, blur, res; /* key; res = mask pixels per logical pixel */
  cairo_surface_t *mask;
  double pad; /* logical px around the box */
  size_t bytes;
  uint64_t used;
} shadow_entry;

static shadow_entry g_shadows[SHADOW_SLOTS];
static uint64_t g_shadow_tick;
static size_t g_shadow_bytes;

static void shadow_evict(shadow_entry *e) {
  if (e->mask) cairo_surface_destroy(e->mask);
  g_shadow_bytes -= e->bytes;
  memset(e, 0, sizeof *e);
}

/* Three box passes per row (a close Gaussian), written out transposed, so two
 * calls blur both axes with sequential reads. `tmp` holds 2 rows of n. */
static void blur_rows_transposed(const uint16_t *src, uint16_t *dst, int n, int rows, int half,
                                 uint16_t *tmp) {
  const uint32_t d = 2 * (uint32_t)half + 1;
  for (int y = 0; y < rows; y++) {
    const uint16_t *in = src + (size_t)y * (size_t)n;
    uint16_t *a = tmp, *b = tmp + n;
    for (int pass = 0; pass < 3; pass++) {
      uint32_t sum = 0;
      for (int i = 0; i < half && i < n; i++) sum += in[i];
      for (int i = 0; i < n; i++) { /* window [i-half, i+half], zero outside */
        if (i + half < n) sum += in[i + half];
        a[i] = (uint16_t)((sum + d / 2) / d);
        if (i - half >= 0) sum -= in[i - half];
      }
      in = a;
      uint16_t *t = a;
      a = b;
      b = t;
    }
    for (int i = 0; i < n; i++) dst[(size_t)i * (size_t)rows + (size_t)y] = in[i];
  }
}

static cairo_surface_t *shadow_mask(double w, double h, double radius, double blur, double res,
                                    double *out_pad) {
  shadow_entry *victim = &g_shadows[0];
  for (int i = 0; i < SHADOW_SLOTS; i++) {
    shadow_entry *e = &g_shadows[i];
    if (e->mask && e->w == w && e->h == h && e->radius == radius && e->blur == blur &&
        e->res == res) {
      e->used = ++g_shadow_tick;
      *out_pad = e->pad;
      return e->mask;
    }
    if (e->used < victim->used) victim = e;
  }

  /* CSS: sigma = blur / 2. Box width for three passes per the SVG spec. */
  double sigma = blur / 2 * res;
  int half = (int)(sigma * 3 * sqrt(2 * PI) / 4 + 0.5) / 2;
  if (half < 1) half = 1;
  int pad_px = half * 3 + 2;
  int mw = (int)ceil(w * res) + 2 * pad_px, mh = (int)ceil(h * res) + 2 * pad_px;

  cairo_surface_t *mask = cairo_image_surface_create(CAIRO_FORMAT_A8, mw, mh);
  size_t n = (size_t)mw * (size_t)mh;
  uint16_t *buf = calloc(n, 2 * sizeof *buf); /* zeroed, or gcc warns that it may not be set */
  uint16_t *tmp = malloc(2 * (size_t)(mw > mh ? mw : mh) * sizeof *tmp);
  if (cairo_surface_status(mask) != CAIRO_STATUS_SUCCESS || !buf || !tmp) {
    free(buf);
    free(tmp);
    cairo_surface_destroy(mask);
    return NULL;
  }
  cairo_t *cr = cairo_create(mask);
  cairo_translate(cr, pad_px, pad_px);
  cairo_scale(cr, res, res);
  rounded_path(cr, 0, 0, w, h, radius, radius, radius, radius);
  cairo_fill(cr);
  cairo_destroy(cr);
  cairo_surface_flush(mask);

  unsigned char *px = cairo_image_surface_get_data(mask);
  int stride = cairo_image_surface_get_stride(mask);
  uint16_t *a = buf, *b = buf + n;
  for (int y = 0; y < mh; y++)
    for (int x = 0; x < mw; x++)
      a[(size_t)y * (size_t)mw + (size_t)x] = (uint16_t)(px[(size_t)y * (size_t)stride + (size_t)x] * 257);
  blur_rows_transposed(a, b, mw, mh, half, tmp);
  blur_rows_transposed(b, a, mh, mw, half, tmp);
  for (int y = 0; y < mh; y++)
    for (int x = 0; x < mw; x++)
      px[(size_t)y * (size_t)stride + (size_t)x] =
          (unsigned char)((a[(size_t)y * (size_t)mw + (size_t)x] + 128) / 257);
  free(buf);
  free(tmp);
  cairo_surface_mark_dirty(mask);

  shadow_evict(victim);
  *victim = (shadow_entry){.w = w, .h = h, .radius = radius, .blur = blur, .res = res, .mask = mask,
                           .pad = pad_px / res, .bytes = (size_t)stride * (size_t)mh,
                           .used = ++g_shadow_tick};
  g_shadow_bytes += victim->bytes;
  while (g_shadow_bytes > SHADOW_CACHE_BYTES) {
    shadow_entry *old = NULL;
    for (int i = 0; i < SHADOW_SLOTS; i++)
      if (g_shadows[i].mask && &g_shadows[i] != victim && (!old || g_shadows[i].used < old->used))
        old = &g_shadows[i];
    if (!old) break;
    shadow_evict(old);
  }
  *out_pad = victim->pad;
  return mask;
}

/* Above this many inner device pixels, rs_draw_shadow paints only the rim. */
#define SHADOW_RIM_AREA 40000

/* Clips to outside the box, so translucent boxes don't show their own shadow. */
static void clip_outside_box(cairo_t *cr, double x0, double y0, double x1, double y1, double x,
                             double y, double w, double h, double radius) {
  cairo_new_path(cr);
  cairo_rectangle(cr, x0, y0, x1 - x0, y1 - y0);
  rounded_path(cr, x, y, w, h, radius, radius, radius, radius);
  cairo_set_fill_rule(cr, CAIRO_FILL_RULE_EVEN_ODD);
  cairo_clip(cr);
}

RS_API void rs_draw_shadow(rs_display_t *d, int32_t sid, double x, double y, double w, double h,
                           double radius, double ox, double oy, double blur, double r, double g,
                           double b, double a) {
  rs_surface *s = drawing(d, sid);
  if (!s || !box_ok(x, y, w, h) || !isfinite(ox) || !isfinite(oy) || !(a > 0) || w > MAX_DIM ||
      h > MAX_DIM)
    return;
  cairo_t *cr = s->cr;
  radius = clamp_radius(radius, fmin(w, h) / 2);
  blur = blur > 0 ? fmin(blur, 400) : 0;

  double reach = blur * 2 + 4, x0 = fmin(x, x + ox - reach), y0 = fmin(y, y + oy - reach);
  double x1 = fmax(x + w, x + w + ox + reach), y1 = fmax(y + h, y + h + oy + reach);

  /* Nothing to do when what is being redrawn lies inside the box. */
  double cx0, cy0, cx1, cy1;
  cairo_clip_extents(cr, &cx0, &cy0, &cx1, &cy1);
  if (cx0 >= x && cy0 >= y && cx1 <= x + w && cy1 <= y + h &&
      ((cx0 >= x + radius && cx1 <= x + w - radius) || (cy0 >= y + radius && cy1 <= y + h - radius)))
    return;
  if (cx0 >= x1 || cy0 >= y1 || cx1 <= x0 || cy1 <= y0) return;

  if (blur * s->scale < 0.5) {
    cairo_save(cr);
    clip_outside_box(cr, x0, y0, x1, y1, x, y, w, h, radius);
    cairo_set_source_rgba(cr, r, g, b, a);
    rounded_path(cr, x + ox, y + oy, w, h, radius, radius, radius, radius);
    cairo_fill(cr);
    cairo_restore(cr);
    return;
  }

  /* A blurred mask has no fine detail: wide blurs render at reduced resolution. */
  double blur_px = blur * s->scale;
  double res = s->scale / (blur_px >= 32 ? 4.0 : blur_px >= 12 ? 2.0 : 1.0);
  while ((w + 4 * blur) * res * (h + 4 * blur) * res > 4e6) res /= 2;
  double pad;
  cairo_surface_t *mask = shadow_mask(w, h, radius, blur, res, &pad);
  if (!mask) return;
  cairo_pattern_t *p = cairo_pattern_create_for_surface(mask);
  cairo_pattern_set_filter(p, CAIRO_FILTER_BILINEAR);
  cairo_matrix_t m;
  cairo_matrix_init_scale(&m, res, res);
  cairo_matrix_translate(&m, pad - x - ox, pad - y - oy);
  cairo_pattern_set_matrix(p, &m);

  /* Clipping to a box's outline costs by the area around it, hole included. So
   * around a big box, clip to the outline only at the corners; the straight edges
   * between them need just a rectangle, and the inside isn't visited at all.
   * Regions meet on device pixels, or antialiasing would leave seams. */
  double ix0 = x + radius, iy0 = y + radius, ix1 = x + w - radius, iy1 = y + h - radius;
  cairo_get_matrix(cr, &m);
  bool rim = m.xy == 0 && m.yx == 0 && m.xx > 0 && m.yy > 0 &&
             (ix1 - ix0) * m.xx * (iy1 - iy0) * m.yy > SHADOW_RIM_AREA;
  if (rim) {
    cairo_user_to_device(cr, &ix0, &iy0);
    cairo_user_to_device(cr, &ix1, &iy1);
    ix0 = ceil(ix0), iy0 = ceil(iy0);
    ix1 = floor(ix1), iy1 = floor(iy1);
    cairo_device_to_user(cr, &ix0, &iy0);
    cairo_device_to_user(cr, &ix1, &iy1);
    rim = ix1 > ix0 && iy1 > iy0;
  }
  if (!rim) {
    cairo_save(cr);
    clip_outside_box(cr, x0, y0, x1, y1, x, y, w, h, radius);
    cairo_set_source_rgba(cr, r, g, b, a);
    cairo_mask(cr, p);
    cairo_restore(cr);
  } else {
    const double xs[] = {x0, ix0, ix1, x1}, ys[] = {y0, iy0, iy1, y1};
    for (int row = 0; row < 3; row++) {
      for (int col = 0; col < 3; col++) {
        if (row == 1 && col == 1) continue;
        double rx0 = xs[col], ry0 = ys[row], rx1 = xs[col + 1], ry1 = ys[row + 1];
        bool corner = row != 1 && col != 1;
        if (!corner) { /* up to the box's straight edge */
          if (col == 0) rx1 = x;
          if (col == 2) rx0 = x + w;
          if (row == 0) ry1 = y;
          if (row == 2) ry0 = y + h;
        }
        if (rx1 <= rx0 || ry1 <= ry0) continue;
        cairo_save(cr);
        cairo_new_path(cr);
        cairo_rectangle(cr, rx0, ry0, rx1 - rx0, ry1 - ry0);
        cairo_clip(cr);
        if (corner) clip_outside_box(cr, x0, y0, x1, y1, x, y, w, h, radius);
        cairo_set_source_rgba(cr, r, g, b, a);
        cairo_mask(cr, p);
        cairo_restore(cr);
      }
    }
  }
  cairo_pattern_destroy(p);
}

/* ======================================================================== */
/* Text                                                                     */
/* ======================================================================== */

/* Shaping dominates text cost, so layouts are kept in a small set-associative
 * cache. Pango objects must stay on one thread, hence thread-local. */
#define TEXT_SETS 256
#define TEXT_WAYS 4
#define DEFAULT_FONTS "IBM Plex Sans, Noto Sans, sans-serif"

typedef struct {
  double size, max_w, max_h, line_height, letter_spacing;
  int32_t weight, align, ellipsize, max_lines;
  int32_t aa, unused; /* aa: 0 REACT_SHELL_TEXT_AA, 1 gray, 2 subpixel */
} text_params; /* hashed as bytes: no padding */
_Static_assert(sizeof(text_params) == 5 * 8 + 6 * 4, "text_params has padding");

typedef struct {
  char *key; /* params, font\0, text\0 */
  size_t key_len;
  uint64_t hash, used;
  PangoLayout *layout;
  double w, h, baseline;
} text_entry;

static __thread PangoContext *t_pango[3]; /* by text_params.aa */
static __thread text_entry *t_text; /* TEXT_SETS * TEXT_WAYS */
static __thread uint64_t t_text_tick;

static PangoContext *pango_ctx(int aa_mode) {
  if (aa_mode < 0 || aa_mode > 2) aa_mode = 0;
  if (t_pango[aa_mode]) return t_pango[aa_mode];
  PangoContext *ctx = t_pango[aa_mode] = pango_font_map_create_context(pango_cairo_font_map_get_default());
  cairo_font_options_t *fo = cairo_font_options_create();
  /* Gray by default: text may sit on a transparent background, where subpixel
   * coverage would leave colour fringes in the alpha. REACT_SHELL_TEXT_AA=subpixel
   * opts in for apps whose text sits on opaque fills (as Qt draws it there); =qt is
   * subpixel too, with the painter asking for gray per text where Qt draws it gray. */
  const char *aa = getenv("REACT_SHELL_TEXT_AA");
  int subpixel = aa_mode ? aa_mode == 2 : aa && (strcmp(aa, "subpixel") == 0 || strcmp(aa, "qt") == 0);
  if (subpixel) {
    cairo_font_options_set_antialias(fo, CAIRO_ANTIALIAS_SUBPIXEL);
    cairo_font_options_set_subpixel_order(fo, CAIRO_SUBPIXEL_ORDER_RGB);
  } else {
    cairo_font_options_set_antialias(fo, CAIRO_ANTIALIAS_GRAY);
  }
  /* REACT_SHELL_TEXT_HINT=none: no vertical snapping, as Qt draws on Wayland
   * (a 1px stroke at a half-pixel height spans two soft rows, e.g. the "--"
   * ligature). Default slight hinting snaps it to one crisp row. */
  const char *hint = getenv("REACT_SHELL_TEXT_HINT");
  cairo_font_options_set_hint_style(fo, hint && strcmp(hint, "none") == 0 ? CAIRO_HINT_STYLE_NONE : CAIRO_HINT_STYLE_SLIGHT);
  /* Unhinted advances: layout is identical at any scale, and measure == draw. */
  cairo_font_options_set_hint_metrics(fo, CAIRO_HINT_METRICS_OFF);
  pango_cairo_context_set_font_options(ctx, fo);
  cairo_font_options_destroy(fo);
  pango_context_set_round_glyph_positions(ctx, FALSE);
  return ctx;
}

static void text_entry_clear(text_entry *e) {
  free(e->key);
  if (e->layout) g_object_unref(e->layout);
  memset(e, 0, sizeof *e);
}

static PangoLayout *layout_create(const char *text, const char *font, const text_params *p) {
  PangoLayout *l = pango_layout_new(pango_ctx(p->aa));
  PangoFontDescription *fd = pango_font_description_new();
  pango_font_description_set_family(fd, font);
  pango_font_description_set_absolute_size(fd, p->size * PANGO_SCALE);
  pango_font_description_set_weight(fd, (PangoWeight)p->weight);
  pango_layout_set_font_description(l, fd);
  pango_font_description_free(fd);
  if (p->max_w > 0) {
    /* Breaking lines, Pango counts the spacing after the last letter, which extents leave out.
     * Without room for it, text wouldn't fit its own measured width. */
    double trailing = p->letter_spacing > 0 ? p->letter_spacing : 0;
    /* An RTL paragraph is right-aligned to the layout width, so the extra room would push its
     * first letter past the box edge (Qt keeps it inside). */
    if (text[0] != '\x01' && pango_find_base_dir(text, -1) == PANGO_DIRECTION_RTL) trailing = 0;
    pango_layout_set_width(l, (int)((p->max_w + trailing) * PANGO_SCALE));
    pango_layout_set_wrap(l, PANGO_WRAP_WORD_CHAR);
  }
  if (p->ellipsize) {
    pango_layout_set_ellipsize(l, PANGO_ELLIPSIZE_END);
    if (p->max_lines > 0) pango_layout_set_height(l, -p->max_lines);
    else if (p->max_h > 0) pango_layout_set_height(l, (int)(p->max_h * PANGO_SCALE));
  }
  pango_layout_set_alignment(l, p->align == 1   ? PANGO_ALIGN_CENTER
                                : p->align == 2 ? PANGO_ALIGN_RIGHT
                                                : PANGO_ALIGN_LEFT);
  /* A leading U+0001 marks Pango markup (Text's `markup` prop); the rest is plain text. */
  if (text[0] == '\x01') pango_layout_set_markup(l, text + 1, -1);
  else pango_layout_set_text(l, text, -1);
  /* After the text: markup replaces the layout's attributes, so the line height and
   * spacing go into whatever list it left. */
  if (p->line_height > 0 || p->letter_spacing != 0) {
    PangoAttrList *had = pango_layout_get_attributes(l);
    PangoAttrList *attrs = had ? pango_attr_list_copy(had) : pango_attr_list_new();
    if (p->line_height > 0) {
      double px = p->line_height <= 4 ? p->line_height * p->size : p->line_height;
      pango_attr_list_insert_before(attrs, pango_attr_line_height_new_absolute((int)(px * PANGO_SCALE)));
    }
    if (p->letter_spacing != 0)
      pango_attr_list_insert_before(attrs,
                                    pango_attr_letter_spacing_new((int)(p->letter_spacing * PANGO_SCALE)));
    pango_layout_set_attributes(l, attrs);
    pango_attr_list_unref(attrs);
  }
  return l;
}

static uint64_t hash_bytes(const char *p, size_t n) {
  uint64_t h = 1469598103934665603ull; /* FNV-1a */
  for (size_t i = 0; i < n; i++) h = (h ^ (unsigned char)p[i]) * 1099511628211ull;
  return h ^ h >> 29;
}

static double sane_extent(double v) { return v > 0 && v < 1e6 ? v : 0; }

static const text_entry *text_layout(const char *text, const char *font, text_params p) {
  if (!text || !isfinite(p.size) || p.size <= 0 || p.size > 2000) return NULL;
  if (!font || !*font) font = DEFAULT_FONTS;
  /* Accept a box up to a rounding error narrower than its measured text. */
  p.max_w = ceil(sane_extent(p.max_w) - 0.01);
  p.max_h = ceil(sane_extent(p.max_h) - 0.01);
  p.line_height = sane_extent(p.line_height);
  p.letter_spacing = fabs(p.letter_spacing) < 1000 && p.letter_spacing != 0 ? p.letter_spacing : 0;
  p.weight = p.weight < 1 ? 400 : p.weight > 1000 ? 1000 : p.weight;
  p.max_w = p.max_w > 0 ? p.max_w : 0; /* also normalises -0.0 for the key */
  p.max_h = p.max_h > 0 ? p.max_h : 0;

  if (!t_text) t_text = calloc(TEXT_SETS * TEXT_WAYS, sizeof *t_text);
  size_t font_len = strlen(font) + 1, text_len = strlen(text) + 1;
  size_t len = sizeof p + font_len + text_len;
  char stackbuf[512], *key = len <= sizeof stackbuf ? stackbuf : malloc(len);
  if (!t_text || !key) return NULL;
  memcpy(key, &p, sizeof p);
  memcpy(key + sizeof p, font, font_len);
  memcpy(key + sizeof p + font_len, text, text_len);
  uint64_t hash = hash_bytes(key, len);

  text_entry *set = &t_text[(hash % TEXT_SETS) * TEXT_WAYS], *e = set, *hit = NULL;
  for (int i = 0; i < TEXT_WAYS; i++) {
    if (set[i].key && set[i].hash == hash && set[i].key_len == len && !memcmp(set[i].key, key, len))
      hit = &set[i];
    if (set[i].used < e->used) e = &set[i];
  }
  if (hit) {
    e = hit;
  } else {
    char *copy = malloc(len);
    if (copy) {
      memcpy(copy, key, len);
      text_entry_clear(e);
      e->key = copy;
      e->key_len = len;
      e->hash = hash;
      e->layout = layout_create(text, font, &p);
      PangoRectangle rect;
      pango_layout_get_extents(e->layout, NULL, &rect);
      e->w = (double)rect.width / PANGO_SCALE;
      /* Qt's Text adds the letter spacing after every glyph, the last one too; Pango trims it. */
      if (p.letter_spacing > 0 && rect.width > 0) e->w += p.letter_spacing;
      e->h = (double)rect.height / PANGO_SCALE;
      e->baseline = (double)pango_layout_get_baseline(e->layout) / PANGO_SCALE;
    } else {
      e = NULL;
    }
  }
  if (e) e->used = ++t_text_tick;
  if (key != stackbuf) free(key);
  return e;
}

/* REACT_SHELL_TEXT_AA=qt: Qt Quick draws text from distance fields (smoothstep over the field,
 * thickened at small sizes), so its edges are fuller than box-filtered coverage. Measured
 * against Qt 6.12 at 10-14 px: alpha ~ coverage^0.76 gray, ^0.85 per subpixel channel. */
static unsigned char qt_df_curve[2][256]; /* [subpixel] */

/* Draws the layout at user (x, y) through the Qt curve, in device space (any transform).
 * Returns false to leave it to Pango. */
static bool show_layout_qt(cairo_t *cr, PangoLayout *l, double x, double y, bool subpixel,
                           double r, double g, double b, double a) {
  cairo_matrix_t m;
  cairo_get_matrix(cr, &m);
  if (!qt_df_curve[0][255])
    for (int i = 0; i < 256; i++) {
      qt_df_curve[0][i] = (unsigned char)lround(255 * pow(i / 255.0, 0.76));
      qt_df_curve[1][i] = (unsigned char)lround(255 * pow(i / 255.0, 0.85));
    }
  cairo_surface_t *target = cairo_get_group_target(cr);
  if (subpixel && (cairo_surface_get_type(target) != CAIRO_SURFACE_TYPE_IMAGE ||
                   cairo_image_surface_get_format(target) != CAIRO_FORMAT_ARGB32))
    return false;
  PangoRectangle ink;
  pango_layout_get_pixel_extents(l, &ink, NULL);
  double bx0 = INFINITY, by0 = INFINITY, bx1 = -INFINITY, by1 = -INFINITY;
  for (int k = 0; k < 4; k++) { /* the ink box's corners, device space */
    double px = x + ink.x + (k & 1 ? ink.width : 0), py = y + ink.y + (k & 2 ? ink.height : 0);
    cairo_user_to_device(cr, &px, &py);
    bx0 = fmin(bx0, px), by0 = fmin(by0, py), bx1 = fmax(bx1, px), by1 = fmax(by1, py);
  }
  cairo_save(cr);
  cairo_identity_matrix(cr); /* user space = device space from here */
  double cx0, cy0, cx1, cy1;
  cairo_clip_extents(cr, &cx0, &cy0, &cx1, &cy1);
  int x0 = (int)floor(fmax(bx0 - 2, cx0)), y0 = (int)floor(fmax(by0 - 2, cy0));
  int x1 = (int)ceil(fmin(bx1 + 2, cx1)), y1 = (int)ceil(fmin(by1 + 2, cy1));
  if (x1 <= x0 || y1 <= y0 || !isfinite(bx0)) {
    cairo_restore(cr);
    return true;
  }
  int w = x1 - x0, h = y1 - y0;
  cairo_rectangle_list_t *rects = NULL;
  if (subpixel) { /* blended by hand inside the clip's rectangles; other clips go to Pango */
    rects = cairo_copy_clip_rectangle_list(cr);
    if (rects->status != CAIRO_STATUS_SUCCESS) {
      cairo_rectangle_list_destroy(rects);
      cairo_restore(cr);
      return false;
    }
  }
  cairo_surface_t *mask = cairo_image_surface_create(subpixel ? CAIRO_FORMAT_ARGB32 : CAIRO_FORMAT_A8, w, h);
  cairo_t *mc = cairo_create(mask);
  cairo_matrix_t mm = m;
  mm.x0 -= x0, mm.y0 -= y0;
  cairo_set_matrix(mc, &mm);
  cairo_set_source_rgba(mc, 1, 1, 1, 1);
  cairo_move_to(mc, x, y);
  pango_cairo_show_layout(mc, l);
  cairo_destroy(mc);
  cairo_surface_flush(mask);
  unsigned char *md = cairo_image_surface_get_data(mask);
  int ms = cairo_image_surface_get_stride(mask);
  if (!md) {
    if (rects) cairo_rectangle_list_destroy(rects);
    cairo_surface_destroy(mask);
    cairo_restore(cr);
    return false;
  }
  if (!subpixel) {
    for (int j = 0; j < h; j++)
      for (int i = 0; i < w; i++) md[j * ms + i] = qt_df_curve[0][md[j * ms + i]];
    cairo_surface_mark_dirty(mask);
    cairo_set_source_rgba(cr, r, g, b, a);
    cairo_mask_surface(cr, mask, x0, y0);
    cairo_surface_destroy(mask);
    cairo_restore(cr);
    return true;
  }
  /* Subpixel: Cairo has no component-alpha mask, so each channel is blended by hand. */
  double tox, toy;
  cairo_surface_get_device_offset(target, &tox, &toy);
  cairo_surface_flush(target);
  unsigned char *td = cairo_image_surface_get_data(target);
  int ts = cairo_image_surface_get_stride(target);
  int tw = cairo_image_surface_get_width(target), th = cairo_image_surface_get_height(target);
  int ox = (int)lround(tox), oy = (int)lround(toy); /* device -> target pixels */
  const unsigned char *curve = qt_df_curve[1];
  double col[3] = {r, g, b};
  for (int k = 0; k < rects->num_rectangles; k++) {
    cairo_rectangle_t *rc = &rects->rectangles[k];
    int rx0 = (int)lround(rc->x), ry0 = (int)lround(rc->y);
    int rx1 = (int)lround(rc->x + rc->width), ry1 = (int)lround(rc->y + rc->height);
    rx0 = rx0 > x0 ? rx0 : x0, ry0 = ry0 > y0 ? ry0 : y0;
    rx1 = rx1 < x1 ? rx1 : x1, ry1 = ry1 < y1 ? ry1 : y1;
    for (int py = ry0; py < ry1; py++) {
      int ty = py + oy;
      if (ty < 0 || ty >= th) continue;
      uint32_t *trow = (uint32_t *)(td + ty * ts);
      uint32_t *mrow = (uint32_t *)(md + (py - y0) * ms);
      for (int px = rx0; px < rx1; px++) {
        int tx = px + ox;
        if (tx < 0 || tx >= tw) continue;
        uint32_t mv = mrow[px - x0];
        if (!(mv & 0xffffff)) continue;
        double cov[3] = {curve[(mv >> 16) & 255] / 255.0 * a, curve[(mv >> 8) & 255] / 255.0 * a,
                         curve[mv & 255] / 255.0 * a};
        uint32_t t = trow[tx], out = 0;
        int sh[3] = {16, 8, 0};
        double amax = 0;
        for (int c = 0; c < 3; c++) {
          double v = col[c] * cov[c] + ((t >> sh[c]) & 255) / 255.0 * (1 - cov[c]); /* premultiplied */
          out |= (uint32_t)lround(fmin(1, fmax(0, v)) * 255) << sh[c];
          amax = fmax(amax, cov[c]);
        }
        double da = ((t >> 24) & 255) / 255.0;
        out |= (uint32_t)lround(fmin(1, amax + da * (1 - amax)) * 255) << 24;
        trow[tx] = out;
      }
    }
  }
  cairo_surface_mark_dirty_rectangle(target, x0 + ox, y0 + oy, w, h);
  cairo_rectangle_list_destroy(rects);
  cairo_surface_destroy(mask);
  cairo_restore(cr);
  return true;
}

/* rs_draw_text_ex plus antialias: 0 as REACT_SHELL_TEXT_AA says, 1 gray, 2 subpixel. */
RS_API void rs_draw_text_aa(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                            double max_w, double max_h, const char *font_family, double font_size,
                            int font_weight, double r, double g, double b, double a, int align,
                            int ellipsize, double line_height, int max_lines,
                            double letter_spacing, int antialias) {
  cairo_t *cr = cr_of(d, sid);
  if (!cr || !text || !*text || !isfinite(x) || !isfinite(y) || !(a > 0)) return;
  cairo_matrix_t m;
  cairo_get_matrix(cr, &m);
  if (fabs(m.xx * m.yy - m.xy * m.yx) < 1e-4) return; /* scaled to nothing */
  text_params p = {.size = font_size, .max_w = max_w, .max_h = max_h, .line_height = line_height,
                   .letter_spacing = letter_spacing, .weight = font_weight, .align = align,
                   .ellipsize = ellipsize || max_lines > 0,
                   .max_lines = max_lines > 0 ? max_lines : 0,
                   .aa = antialias == 1 || antialias == 2 ? antialias : 0};
  const text_entry *e = text_layout(text, font_family, p);
  if (!e) return;
  if (!(sane_extent(max_w) > 0)) x -= align == 1 ? e->w / 2 : align == 2 ? e->w : 0;
  cairo_save(cr);
  /* Sit the baseline on a device pixel, except as Qt (REACT_SHELL_TEXT_METRICS=qt): Qt Quick
   * puts it at the fractional ascent below the item's top. */
  static int snap = -1;
  if (snap < 0) {
    const char *metrics = getenv("REACT_SHELL_TEXT_METRICS");
    snap = !(metrics && strcmp(metrics, "qt") == 0);
  }
  if (snap && m.xy == 0 && m.yx == 0 && m.yy > 0) {
    double base = (y + e->baseline) * m.yy + m.y0;
    y += (round(base) - base) / m.yy;
  }
  /* Qt puts a line's extra height (lineHeight) after the line; Pango splits it above and below.
   * As Qt: lift the text by Pango's half-leading (the first line's baseline past its ascent). */
  if (!snap && p.line_height > 0) {
    PangoLayoutIter *it = pango_layout_get_iter(e->layout);
    double run_top = (double)pango_layout_iter_get_baseline(it) / PANGO_SCALE;
    pango_layout_iter_free(it);
    PangoLayoutLine *line = pango_layout_get_line_readonly(e->layout, 0);
    if (line && line->runs) {
      PangoGlyphItem *run = line->runs->data;
      PangoFontMetrics *fm = pango_font_get_metrics(run->item->analysis.font, NULL);
      double asc = (double)pango_font_metrics_get_ascent(fm) / PANGO_SCALE;
      pango_font_metrics_unref(fm);
      double half = run_top - asc;
      if (fabs(half) < p.size) y -= half; /* negative when the line height is under the font's */
    }
  }
  static int qt_aa = -1;
  if (qt_aa < 0) {
    const char *env_aa = getenv("REACT_SHELL_TEXT_AA");
    qt_aa = env_aa && strcmp(env_aa, "qt") == 0;
  }
  /* markup carries its own colours: Pango draws it */
  if (!(qt_aa && text[0] != '\x01' && show_layout_qt(cr, e->layout, x, y, p.aa != 1, r, g, b, a))) {
    cairo_set_source_rgba(cr, r, g, b, a);
    cairo_move_to(cr, x, y);
    pango_cairo_show_layout(cr, e->layout);
  }
  cairo_restore(cr);
  cairo_new_path(cr);
}

RS_API void rs_draw_text_ex(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                            double max_w, double max_h, const char *font_family, double font_size,
                            int font_weight, double r, double g, double b, double a, int align,
                            int ellipsize, double line_height, int max_lines,
                            double letter_spacing) {
  rs_draw_text_aa(d, sid, text, x, y, max_w, max_h, font_family, font_size, font_weight, r, g, b, a,
                  align, ellipsize, line_height, max_lines, letter_spacing, 0);
}

RS_API void rs_draw_text(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                         double max_w, double max_h, const char *font_family, double font_size,
                         int font_weight, double r, double g, double b, double a, int align,
                         int ellipsize, double line_height) {
  rs_draw_text_ex(d, sid, text, x, y, max_w, max_h, font_family, font_size, font_weight, r, g, b, a,
                  align, ellipsize, line_height, 0, 0);
}

RS_API void rs_measure_text_ex(const char *text, const char *font_family, double font_size,
                               int font_weight, double max_w, double line_height, int max_lines,
                               double letter_spacing, double *out_w, double *out_h) {
  text_params p = {.size = font_size, .max_w = max_w, .line_height = line_height,
                   .letter_spacing = letter_spacing, .weight = font_weight, .ellipsize = max_lines > 0,
                   .max_lines = max_lines > 0 ? max_lines : 0};
  const text_entry *e = text_layout(text, font_family, p);
  if (out_w) *out_w = e ? e->w : 0; /* fractional; callers round up (Text exactWidth keeps it) */
  if (out_h) *out_h = e ? ceil(e->h) : 0;
}

/* How far the logically last glyph's ink passes its advance: Qt adds this negative
 * right bearing to a Text's implicitWidth. */
static double end_overhang(PangoLayout *l) {
  PangoLayoutIter *it = pango_layout_get_iter(l);
  int best_cluster = -1;
  PangoRectangle best_ink = {0};
  int best_adv = 0;
  do {
    PangoLayoutRun *run = pango_layout_iter_get_run_readonly(it);
    if (!run) continue;
    PangoGlyphString *gs = run->glyphs;
    for (int i = 0; i < gs->num_glyphs; i++) {
      int cluster = run->item->offset + gs->log_clusters[i];
      if (cluster < best_cluster) continue;
      PangoGlyph g = gs->glyphs[i].glyph;
      if (g & PANGO_GLYPH_UNKNOWN_FLAG) continue;
      best_cluster = cluster;
      pango_font_get_glyph_extents(run->item->analysis.font, g, &best_ink, NULL);
      best_adv = gs->glyphs[i].geometry.width;
    }
  } while (pango_layout_iter_next_run(it));
  pango_layout_iter_free(it);
  if (best_cluster < 0 || best_ink.width <= 0) return 0;
  /* Qt's FreeType engine: bounding box on whole pixels (floor left, ceil right),
   * advance rounded. */
  double over = ceil((double)(best_ink.x + best_ink.width) / PANGO_SCALE) - round((double)best_adv / PANGO_SCALE);
  return over > 0 ? over : 0;
}

/* One line's width as Qt's Text implicitWidth reports it: the fractional advance plus
 * the last glyph's overhang. out_shift: where Qt starts drawing it in that box (the
 * overhang for right-to-left text, which Qt aligns to the right). */
RS_API void rs_measure_text_qt(const char *text, const char *font_family, double font_size,
                               int font_weight, double letter_spacing, double *out_w,
                               double *out_shift) {
  text_params p = {.size = font_size, .letter_spacing = letter_spacing, .weight = font_weight};
  const text_entry *e = text_layout(text, font_family, p);
  double over = e ? end_overhang(e->layout) : 0;
  if (out_w) *out_w = e ? e->w + over : 0;
  if (out_shift) *out_shift = e && pango_find_base_dir(text, -1) == PANGO_DIRECTION_RTL ? over : 0;
}

RS_API void rs_measure_text(const char *text, const char *font_family, double font_size,
                            int font_weight, double max_w, double *out_w, double *out_h) {
  rs_measure_text_ex(text, font_family, font_size, font_weight, max_w, 0, 0, 0, out_w, out_h);
}

RS_API void rs_clear_caches(void) {
  for (int i = 0; t_text && i < TEXT_SETS * TEXT_WAYS; i++) text_entry_clear(&t_text[i]);
  free(t_text);
  t_text = NULL;
  for (int i = 0; i < 3; i++) {
    if (t_pango[i]) g_object_unref(t_pango[i]);
    t_pango[i] = NULL;
  }
  for (int i = 0; i < SHADOW_SLOTS; i++) shadow_evict(&g_shadows[i]);
  images_clear();
}

/* ======================================================================== */
/* Screen capture                                                           */
/* ======================================================================== */

typedef struct {
  rs_display_t *display;
  uint32_t format, stride;
  int w, h;
  bool have_shm, buffer_done, ready, failed, y_invert;
} capture_state;

static void on_cap_buffer(void *data, struct zwlr_screencopy_frame_v1 *f UNUSED, uint32_t format,
                          uint32_t w, uint32_t h, uint32_t stride) {
  capture_state *c = data;
  if (c->have_shm) return;
  /* Formats cairo can take with at most a channel swap. */
  if (format != WL_SHM_FORMAT_XRGB8888 && format != WL_SHM_FORMAT_ARGB8888 &&
      format != WL_SHM_FORMAT_XBGR8888 && format != WL_SHM_FORMAT_ABGR8888)
    return;
  c->have_shm = true;
  c->format = format;
  c->w = (int)w;
  c->h = (int)h;
  c->stride = stride;
}
static void on_cap_flags(void *data, struct zwlr_screencopy_frame_v1 *f UNUSED, uint32_t flags) {
  ((capture_state *)data)->y_invert = flags & ZWLR_SCREENCOPY_FRAME_V1_FLAGS_Y_INVERT;
}
static void on_cap_ready(void *data, struct zwlr_screencopy_frame_v1 *f UNUSED, uint32_t a UNUSED,
                         uint32_t b UNUSED, uint32_t c UNUSED) {
  ((capture_state *)data)->ready = true;
}
static void on_cap_failed(void *data, struct zwlr_screencopy_frame_v1 *f UNUSED) {
  ((capture_state *)data)->failed = true;
}
static void on_cap_damage(void *data UNUSED, struct zwlr_screencopy_frame_v1 *f UNUSED,
                          uint32_t x UNUSED, uint32_t y UNUSED, uint32_t w UNUSED,
                          uint32_t h UNUSED) {}
static void on_cap_dmabuf(void *data UNUSED, struct zwlr_screencopy_frame_v1 *f UNUSED,
                          uint32_t fmt UNUSED, uint32_t w UNUSED, uint32_t h UNUSED) {}
static void on_cap_buffer_done(void *data, struct zwlr_screencopy_frame_v1 *f UNUSED) {
  ((capture_state *)data)->buffer_done = true;
}
static const struct zwlr_screencopy_frame_v1_listener capture_listener = {
    .buffer = on_cap_buffer,
    .flags = on_cap_flags,
    .ready = on_cap_ready,
    .failed = on_cap_failed,
    .damage = on_cap_damage,
    .linux_dmabuf = on_cap_dmabuf,
    .buffer_done = on_cap_buffer_done,
};

/* Dispatches until *a or *b is set; other objects' events are queued as usual. */
static bool dispatch_until(rs_display_t *d, const bool *a, const bool *b, int timeout_ms) {
  int64_t end = now_ms() + (timeout_ms > 0 ? timeout_ms : 2000);
  while (!*a && !(b && *b)) {
    int64_t left = end - now_ms();
    if (left <= 0) return false;
    while (wl_display_prepare_read(d->wl) != 0)
      if (wl_display_dispatch_pending(d->wl) < 0) return display_lost(d), false;
    if (*a || (b && *b)) {
      wl_display_cancel_read(d->wl);
      break;
    }
    wl_display_flush(d->wl);
    struct pollfd pfd = {.fd = wl_display_get_fd(d->wl), .events = POLLIN};
    int n = poll(&pfd, 1, (int)left);
    if (n > 0) {
      if (wl_display_read_events(d->wl) < 0) return display_lost(d), false;
    } else {
      wl_display_cancel_read(d->wl);
      if (n < 0 && errno != EINTR) return display_lost(d), false;
    }
    if (wl_display_dispatch_pending(d->wl) < 0) return display_lost(d), false;
  }
  return true;
}

RS_API int rs_capture_output(rs_display_t *d, int idx, int paint_cursor, const char *name,
                             int timeout_ms, int *out_w, int *out_h) {
  if (!d || d->dead || !name || !*name) return -1;
  if (!d->screencopy) return -2;
  rs_output *o = output_at(d, idx);
  if (!o) return -1;
  capture_state c = {.display = d};
  struct zwlr_screencopy_frame_v1 *frame =
      zwlr_screencopy_manager_v1_capture_output(d->screencopy, paint_cursor ? 1 : 0, o->wl);
  zwlr_screencopy_frame_v1_add_listener(frame, &capture_listener, &c);
  wl_display_flush(d->wl);
  /* v3 announces every buffer type and then buffer_done; before v3 the shm one is all. */
  bool *wait_for = d->screencopy_version >= 3 ? &c.buffer_done : &c.have_shm;
  int result = -1;
  struct wl_buffer *buffer = NULL;
  void *data = MAP_FAILED;
  size_t size = 0;
  if (!dispatch_until(d, wait_for, &c.failed, timeout_ms) || c.failed || !c.have_shm) goto done;
  if (c.w < 1 || c.h < 1 || c.w > MAX_DIM || c.h > MAX_DIM || c.stride < (uint32_t)c.w * 4) goto done;
  size = (size_t)c.stride * (size_t)c.h;
  int fd = memfd_create("react-shell-capture", MFD_CLOEXEC);
  if (fd < 0) goto done;
  if (ftruncate(fd, (off_t)size) < 0) {
    close(fd);
    goto done;
  }
  data = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  if (data == MAP_FAILED) {
    close(fd);
    goto done;
  }
  struct wl_shm_pool *pool = wl_shm_create_pool(d->shm, fd, (int32_t)size);
  buffer = wl_shm_pool_create_buffer(pool, 0, c.w, c.h, (int32_t)c.stride, c.format);
  wl_shm_pool_destroy(pool);
  close(fd);
  zwlr_screencopy_frame_v1_copy(frame, buffer);
  wl_display_flush(d->wl);
  if (!dispatch_until(d, &c.ready, &c.failed, timeout_ms) || !c.ready) goto done;

  cairo_surface_t *img = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, c.w, c.h);
  if (cairo_surface_status(img) != CAIRO_STATUS_SUCCESS) {
    cairo_surface_destroy(img);
    goto done;
  }
  cairo_surface_flush(img);
  uint8_t *dst = cairo_image_surface_get_data(img);
  int dst_stride = cairo_image_surface_get_stride(img);
  bool swap = c.format == WL_SHM_FORMAT_XBGR8888 || c.format == WL_SHM_FORMAT_ABGR8888;
  for (int y = 0; y < c.h; y++) {
    const uint32_t *src = (const uint32_t *)((const uint8_t *)data +
                                             (size_t)(c.y_invert ? c.h - 1 - y : y) * c.stride);
    uint32_t *row = (uint32_t *)(dst + (size_t)y * dst_stride);
    for (int x = 0; x < c.w; x++) {
      uint32_t p = src[x];
      if (swap) p = (p & 0xff00ff00u) | ((p & 0xffu) << 16) | ((p >> 16) & 0xffu);
      row[x] = p | 0xff000000u; /* the screen is opaque */
    }
  }
  cairo_surface_mark_dirty(img);
  if (!images_add_surface(name, img)) goto done;
  if (out_w) *out_w = c.w;
  if (out_h) *out_h = c.h;
  result = 0;
done:
  zwlr_screencopy_frame_v1_destroy(frame);
  if (buffer) wl_buffer_destroy(buffer);
  if (data != MAP_FAILED) munmap(data, size);
  wl_display_flush(d->wl);
  return result;
}

RS_API int rs_image_save_png(const char *name, const char *path) {
  return name && path && images_save_png(name, path) ? 0 : -1;
}
RS_API void rs_image_remove(const char *name) {
  if (name) images_remove(name);
}

/* ======================================================================== */
/* Global shortcuts (hyprland-global-shortcuts-v1)                          */
/* ======================================================================== */

static void shortcut_event(void *data, struct hyprland_global_shortcut_v1 *sc, int pressed) {
  rs_display_t *d = data;
  for (int i = 0; i < d->shortcut_count; i++)
    if (d->shortcut_list[i] == sc) push_simple(d, RS_EVENT_SHORTCUT, 0, i, pressed, 0, 0, 0);
}
static void on_shortcut_pressed(void *data, struct hyprland_global_shortcut_v1 *sc, uint32_t a UNUSED,
                                uint32_t b UNUSED, uint32_t c UNUSED) {
  shortcut_event(data, sc, 1);
}
static void on_shortcut_released(void *data, struct hyprland_global_shortcut_v1 *sc, uint32_t a UNUSED,
                                 uint32_t b UNUSED, uint32_t c UNUSED) {
  shortcut_event(data, sc, 0);
}
static const struct hyprland_global_shortcut_v1_listener shortcut_listener = {
    .pressed = on_shortcut_pressed,
    .released = on_shortcut_released,
};

RS_API int rs_global_shortcut_register(rs_display_t *d, const char *app_id, const char *id,
                                       const char *description) {
  if (!d || !d->shortcuts || !id) return -1;
  struct hyprland_global_shortcut_v1 **list =
      realloc(d->shortcut_list, (size_t)(d->shortcut_count + 1) * sizeof *list);
  if (!list) return -1;
  d->shortcut_list = list;
  struct hyprland_global_shortcut_v1 *sc = hyprland_global_shortcuts_manager_v1_register_shortcut(
      d->shortcuts, id, app_id ? app_id : "", description ? description : "", "");
  hyprland_global_shortcut_v1_add_listener(sc, &shortcut_listener, d);
  list[d->shortcut_count] = sc;
  wl_display_flush(d->wl);
  return d->shortcut_count++;
}
