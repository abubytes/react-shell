/*
 * react-shell native renderer: Wayland layer-shell surfaces drawn with
 * Cairo + PangoCairo, exposed as a flat C ABI for bun:ffi.
 *
 * Rules of the ABI:
 *  - Single threaded. Call everything for one display from one thread.
 *  - There are no callbacks; Wayland events are queued and popped with
 *    rs_poll_event().
 *  - All geometry is in logical (surface-local) pixels. The HiDPI buffer
 *    scale, fractional included, is applied internally.
 *  - Colours are straight (non-premultiplied) 0..1 RGBA.
 *  - Positive ids are layer surfaces; negative ids are offscreen surfaces,
 *    for which `disp` may be NULL. Unknown ids are ignored / return -1.
 */
#ifndef REACT_SHELL_NATIVE_H
#define REACT_SHELL_NATIVE_H

#include <stdint.h>

#define RS_API __attribute__((visibility("default")))
#define RS_MAX_OUTPUTS 8

typedef struct rs_display rs_display_t;

enum {
  RS_EVENT_CONFIGURE = 1,      /* a=w b=h; also sent when the scale changes: redraw */
  RS_EVENT_FRAME = 2,          /* time_ms */
  RS_EVENT_CLOSED = 3,         /* compositor closed it: destroy the surface */
  RS_EVENT_POINTER_ENTER = 4,  /* x y */
  RS_EVENT_POINTER_LEAVE = 5,
  RS_EVENT_POINTER_MOTION = 6, /* x y; consecutive motions are coalesced */
  RS_EVENT_POINTER_BUTTON = 7, /* a=linux button code b=pressed x y */
  RS_EVENT_POINTER_AXIS = 8,   /* x=dx y=dy */
  RS_EVENT_KEY = 9,            /* a=keysym b=pressed x=mods y=1 if repeat, code, text=utf8 */
  RS_EVENT_KEYBOARD_ENTER = 10,
  RS_EVENT_KEYBOARD_LEAVE = 11,
  RS_EVENT_OUTPUTS_CHANGED = 12, /* surface_id = 0 */
  RS_EVENT_LOCK_STATE = 13,      /* surface_id = 0, a = RS_LOCK_* */
  RS_EVENT_SHORTCUT = 14         /* surface_id = 0, a = shortcut index, b = pressed */
};

/* Layer 4 of rs_surface_create: an ext-session-lock-v1 lock surface on that output (anchor, size,
 * margins and keyboard are ignored; it covers the output and gets the input). Creating one locks
 * the session; once none is left (checked in rs_display_poll) it unlocks. Losing the connection
 * leaves the session locked. */
enum { RS_LAYER_LOCK = 4 };
enum { RS_LOCK_NONE = 0, RS_LOCK_PENDING = 1, RS_LOCK_LOCKED = 2, RS_LOCK_FINISHED = 3 };

enum { RS_MOD_SHIFT = 1, RS_MOD_CTRL = 2, RS_MOD_ALT = 4, RS_MOD_SUPER = 8, RS_MOD_CAPS = 16 };

typedef struct rs_event {
  int32_t type;
  int32_t surface_id;
  int32_t a;
  int32_t b;
  double x;
  double y;
  uint32_t time_ms;
  char text[32];
  int32_t code; /* evdev keycode (KEY) */
} rs_event_t; /* 72 bytes, 8-byte aligned */

RS_API int rs_event_size(void);

/* ---- display ---------------------------------------------------------- */
RS_API rs_display_t *rs_display_connect(const char *name);
RS_API void rs_display_disconnect(rs_display_t *d); /* also destroys its surfaces */
RS_API int rs_display_get_fd(rs_display_t *d);
RS_API int rs_display_roundtrip(rs_display_t *d);
/* Wait up to timeout_ms (-1 = forever). Returns queued event count, or -1 once
 * the connection is lost. Also generates key repeats, so call it regularly. */
RS_API int rs_display_poll(rs_display_t *d, int timeout_ms);
/* Milliseconds until rs_display_poll() has a key repeat to deliver, or -1. */
RS_API int rs_display_next_timeout(rs_display_t *d);
RS_API int rs_display_flush(rs_display_t *d);
/* Between hold 1 and hold 0, frames of several surfaces are gathered and then sent at once, so
 * that the compositor shows them at once. */
RS_API void rs_display_hold(rs_display_t *d, int hold);
RS_API int rs_display_get_output_count(rs_display_t *d);
/* w/h are physical mode pixels with the output transform applied. */
RS_API int rs_display_get_output_size(rs_display_t *d, int idx, int *w, int *h, int *scale);
RS_API int rs_display_get_output_refresh(rs_display_t *d, int idx); /* mHz */
RS_API int rs_display_get_output_name(rs_display_t *d, int idx, char *out, int cap);
RS_API int rs_display_set_cursor(rs_display_t *d, const char *name); /* "default", "pointer", "text"... */
RS_API int rs_poll_event(rs_display_t *d, rs_event_t *out);

/* Watching the display fd from a helper thread. rs_fd_wait blocks, without
 * touching the connection: 1 = fd readable or hung up, 0 = woken, -1 = error. */
RS_API int rs_wake_create(void);
RS_API void rs_wake_signal(int wake_fd);
RS_API void rs_wake_close(int wake_fd);
RS_API int rs_fd_wait(int fd, int wake_fd);

/* ---- session lock ------------------------------------------------------ */
/* -2: the compositor has no ext_session_lock_manager_v1. Lock surfaces call these themselves. */
RS_API int rs_session_lock(rs_display_t *d);
RS_API int rs_session_unlock(rs_display_t *d);
RS_API int rs_session_lock_state(rs_display_t *d); /* RS_LOCK_* */

/* ---- screen capture (wlr-screencopy) ------------------------------------ */
/* Copies output idx as it is now into a picture named `name`, for rs_draw_image and
 * rs_image_save_png; it stays until rs_image_remove. Blocks until the copy is done (or
 * timeout_ms). 0 ok, -1 failed, -2 the compositor can't. w/h get the size in pixels. */
RS_API int rs_capture_output(rs_display_t *d, int idx, int paint_cursor, const char *name,
                             int timeout_ms, int *w, int *h);
RS_API int rs_image_save_png(const char *name, const char *path);
RS_API void rs_image_remove(const char *name);

/* ---- layer surfaces ---------------------------------------------------- */
RS_API int32_t rs_surface_create(rs_display_t *d, int layer, uint32_t anchor, int width, int height,
                                 int exclusive_zone, int margin_t, int margin_r, int margin_b,
                                 int margin_l, int kb_interactivity, int output_idx, const char *ns);
RS_API void rs_surface_update_config(rs_display_t *d, int32_t sid, int width, int height,
                                     int exclusive_zone, int mt, int mr, int mb, int ml,
                                     int kb_interactivity);
/* Move to another layer and/or anchor edges. Ignored if the current size is invalid for the
 * new anchor: update the size first. */
RS_API void rs_surface_set_layer(rs_display_t *d, int32_t sid, int layer, uint32_t anchor);
/* Showing again is asynchronous: wait for CONFIGURE, then draw. */
RS_API void rs_surface_set_visible(rs_display_t *d, int32_t sid, int visible);
/* rects = n * {x,y,w,h}; n = 0 makes it click-through, n < 0 restores the whole surface. */
RS_API void rs_surface_set_input_rects(rs_display_t *d, int32_t sid, const int32_t *rects, int n);
RS_API void rs_surface_destroy(rs_display_t *d, int32_t sid);
RS_API void rs_surface_get_size(rs_display_t *d, int32_t sid, int *w, int *h, int *configured);
/* Buffer pixels per logical pixel; may be fractional. */
RS_API double rs_surface_get_scale(rs_display_t *d, int32_t sid);

/* ---- offscreen surfaces ------------------------------------------------- */
RS_API int32_t rs_offscreen_create(int w, int h); /* negative id, 0 on failure */
RS_API void rs_offscreen_destroy(int32_t sid);
/* Device pixels per unit, from the next frame on. Default 1. */
RS_API void rs_offscreen_set_scale(int32_t sid, double scale);

/* ---- frames ------------------------------------------------------------- */
/* 1 = draw now; 0 = not drawable yet (unconfigured, hidden, all buffers busy);
 * -1 = no such surface / closed / out of memory. */
RS_API int rs_surface_begin_frame(rs_display_t *d, int32_t sid);
/* Like begin_frame, but only the logical rect x,y,w,h will change: drawing is clipped to it and
 * the rest of the picture is kept. Returns 2 when partial, 1 when everything must be drawn anyway
 * (first frame, resize), so always issue all drawing that touches the rect; on 1, all of it. */
RS_API int rs_surface_begin_frame_damage(rs_display_t *d, int32_t sid, double x, double y, double w,
                                         double h);
/* The same for up to 8 rectangles at once: x, y, w, h of each. */
RS_API int rs_surface_begin_frame_rects(rs_display_t *d, int32_t sid, const double *rects, int count);
/* A whole frame of one color, nearly free at any size: one pixel, stretched by the
 * compositor. Requests a frame callback. 1 done, 0 try later, -1 failed, -2 unsupported. */
RS_API int rs_surface_fill(rs_display_t *d, int32_t sid, double r, double g, double b, double a);
RS_API int rs_surface_end_frame(rs_display_t *d, int32_t sid, int request_frame_callback);
/* Ask for a FRAME event without drawing. -1 if the surface is not on screen yet. */
RS_API int rs_surface_request_frame(rs_display_t *d, int32_t sid);
RS_API int rs_surface_save_png(rs_display_t *d, int32_t sid, const char *path);
/* Premultiplied ARGB of a buffer pixel in the current/last frame; 0 if out of range. */
RS_API uint32_t rs_surface_get_pixel(rs_display_t *d, int32_t sid, int x, int y);

/* ---- drawing (between begin_frame and end_frame) ------------------------- */
RS_API void rs_draw_save(rs_display_t *d, int32_t sid);
RS_API void rs_draw_restore(rs_display_t *d, int32_t sid);
RS_API void rs_draw_translate(rs_display_t *d, int32_t sid, double x, double y);
RS_API void rs_draw_scale(rs_display_t *d, int32_t sid, double sx, double sy);
RS_API void rs_draw_rotate(rs_display_t *d, int32_t sid, double radians);
RS_API void rs_draw_push_opacity(rs_display_t *d, int32_t sid, double alpha);
RS_API void rs_draw_pop_opacity(rs_display_t *d, int32_t sid);
RS_API void rs_draw_clip_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                      double h, double rtl, double rtr, double rbr, double rbl);
/* CSS outer box-shadow of box (x,y,w,h): not painted underneath the box itself. */
/* Draws the last frame of an offscreen surface. */
RS_API void rs_draw_offscreen(rs_display_t *d, int32_t sid, int32_t source, double x, double y,
                              double alpha);
/* Pictures: PNG, and, if librsvg and gdk-pixbuf are installed, SVG, JPEG and others. `path` is a
 * file, or a name given to rs_image_add. Decoded ones are cached; changed files are reloaded.
 * fit: 0 stretches, 1 contains, 2 covers. All return 0, or -1 if there is no such picture. */
RS_API int rs_image_size(const char *path, int *w, int *h);
RS_API int rs_image_add(const char *name, const uint8_t *data, int len);
RS_API int rs_draw_image(rs_display_t *d, int32_t sid, const char *path, double x, double y,
                         double w, double h, double rtl, double rtr, double rbr, double rbl,
                         int fit);
RS_API void rs_draw_shadow(rs_display_t *d, int32_t sid, double x, double y, double w, double h,
                           double radius, double ox, double oy, double blur, double r, double g,
                           double b, double a);
RS_API void rs_draw_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                 double h, double rtl, double rtr, double rbr, double rbl, double r,
                                 double g, double b, double a);
/* CSS angles: 0 = to top, 90 = to right, 180 = to bottom. */
RS_API void rs_draw_linear_gradient(rs_display_t *d, int32_t sid, double x, double y, double w,
                                    double h, double rtl, double rtr, double rbr, double rbl,
                                    double angle_deg, double r1, double g1, double b1, double a1,
                                    double r2, double g2, double b2, double a2);
/* stops = count * {offset, r, g, b, a} */
RS_API void rs_draw_linear_gradient_stops(rs_display_t *d, int32_t sid, double x, double y,
                                          double w, double h, double rtl, double rtr, double rbr,
                                          double rbl, double angle_deg, const double *stops,
                                          int count);
/* Stroke lies fully inside the box, like a CSS border. */
RS_API void rs_draw_stroke_rounded_rect(rs_display_t *d, int32_t sid, double x, double y, double w,
                                        double h, double rtl, double rtr, double rbr, double rbl,
                                        double line_w, double r, double g, double b, double a);
/* font_size in px. max_w <= 0: no wrapping, x is the align anchor. max_h only limits ellipsized
 * text (<= 0 means one line). align: 0 left, 1 center, 2 right.
 * line_height: 0 = font default, <= 4 = multiple of font_size, > 4 = px. */
RS_API void rs_draw_text(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                         double max_w, double max_h, const char *font_family, double font_size,
                         int font_weight, double r, double g, double b, double a, int align,
                         int ellipsize, double line_height);
/* max_lines > 0 ellipsizes after that many lines (needs max_w); letter_spacing in px. */
RS_API void rs_draw_text_ex(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                            double max_w, double max_h, const char *font_family, double font_size,
                            int font_weight, double r, double g, double b, double a, int align,
                            int ellipsize, double line_height, int max_lines,
                            double letter_spacing);
/* rs_draw_text_ex; antialias 0: as REACT_SHELL_TEXT_AA (gray, subpixel or qt), 1 gray, 2 subpixel. */
RS_API void rs_draw_text_aa(rs_display_t *d, int32_t sid, const char *text, double x, double y,
                            double max_w, double max_h, const char *font_family, double font_size,
                            int font_weight, double r, double g, double b, double a, int align,
                            int ellipsize, double line_height, int max_lines,
                            double letter_spacing, int antialias);
/* ops: 0 move(x y), 1 line(x y), 2 curve(x1 y1 x2 y2 x y), 3 arc(cx cy r start end; clockwise),
 * 4 close; len counts doubles. line_w > 0 strokes with round caps and joins, else fills. */
RS_API void rs_draw_path(rs_display_t *d, int32_t sid, const double *ops, int len, double line_w,
                         double r, double g, double b, double a);
RS_API void rs_draw_circle(rs_display_t *d, int32_t sid, double cx, double cy, double radius,
                           double r, double g, double b, double a);
/* Round-capped; runs clockwise when end > start, otherwise counter-clockwise. */
RS_API void rs_draw_arc(rs_display_t *d, int32_t sid, double cx, double cy, double radius,
                        double line_w, double start_rad, double end_rad, double r, double g,
                        double b, double a);

/* ---- text measurement (thread safe; whole pixels, rounded up) ------------- */
RS_API void rs_measure_text(const char *text, const char *font_family, double font_size,
                            int font_weight, double max_w, double *out_w, double *out_h);
/* max_lines > 0 ellipsizes after that many lines. */
RS_API void rs_measure_text_ex(const char *text, const char *font_family, double font_size,
                               int font_weight, double max_w, double line_height, int max_lines,
                               double letter_spacing, double *out_w, double *out_h);
/* Drop this thread's cached layouts and the shared shadow masks. */
RS_API void rs_clear_caches(void);

/* hyprland-global-shortcuts-v1: registers `app_id:id` (what Hyprland's `global` dispatcher
 * names). Returns its index, sent as `a` of RS_EVENT_SHORTCUT, or -1 if the compositor lacks
 * the protocol. */
RS_API int rs_global_shortcut_register(rs_display_t *d, const char *app_id, const char *id,
                                       const char *description);

#endif
