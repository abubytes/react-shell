/* Test helper: fakes a mouse and keyboard through wlr-virtual-pointer and
 * virtual-keyboard, as a headless compositor has no input devices.
 * Reads one command per line:
 *   move X Y W H | button CODE 0/1 | scroll DX DY | key CODE 0/1 | mods MASK | sleep MS */
#define _GNU_SOURCE
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>
#include <wayland-client.h>
#include <xkbcommon/xkbcommon.h>

#include "virtual-keyboard-unstable-v1-client-protocol.h"
#include "wlr-virtual-pointer-unstable-v1-client-protocol.h"

static struct wl_seat *seat;
static struct zwlr_virtual_pointer_manager_v1 *pm;
static struct zwp_virtual_keyboard_manager_v1 *km;

static void global(void *d, struct wl_registry *r, uint32_t n, const char *i, uint32_t v) {
  (void)d, (void)v;
  if (!strcmp(i, wl_seat_interface.name)) seat = wl_registry_bind(r, n, &wl_seat_interface, 1);
  if (!strcmp(i, zwlr_virtual_pointer_manager_v1_interface.name))
    pm = wl_registry_bind(r, n, &zwlr_virtual_pointer_manager_v1_interface, 1);
  if (!strcmp(i, zwp_virtual_keyboard_manager_v1_interface.name))
    km = wl_registry_bind(r, n, &zwp_virtual_keyboard_manager_v1_interface, 1);
}
static void removed(void *d, struct wl_registry *r, uint32_t n) { (void)d, (void)r, (void)n; }

static uint32_t now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000);
}

int main(void) {
  struct wl_display *d = wl_display_connect(NULL);
  if (!d) return 1;
  struct wl_registry *r = wl_display_get_registry(d);
  wl_registry_add_listener(r, &(struct wl_registry_listener){global, removed}, NULL);
  wl_display_roundtrip(d);
  if (!seat || !pm || !km) return 1;
  struct zwlr_virtual_pointer_v1 *p = zwlr_virtual_pointer_manager_v1_create_virtual_pointer(pm, seat);
  struct zwp_virtual_keyboard_v1 *k = zwp_virtual_keyboard_manager_v1_create_virtual_keyboard(km, seat);

  struct xkb_context *x = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  struct xkb_rule_names names = {.layout = "us"};
  struct xkb_keymap *map = xkb_keymap_new_from_names(x, &names, XKB_KEYMAP_COMPILE_NO_FLAGS);
  char *str = xkb_keymap_get_as_string(map, XKB_KEYMAP_FORMAT_TEXT_V1);
  size_t size = strlen(str) + 1;
  int fd = memfd_create("keymap", MFD_CLOEXEC);
  if (write(fd, str, size) != (ssize_t)size) return 1;
  zwp_virtual_keyboard_v1_keymap(k, WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1, fd, (uint32_t)size);
  wl_display_roundtrip(d);

  char line[256];
  unsigned a, b, w, h;
  double dx, dy;
  while (fgets(line, sizeof line, stdin)) {
    if (sscanf(line, "move %u %u %u %u", &a, &b, &w, &h) == 4) {
      zwlr_virtual_pointer_v1_motion_absolute(p, now(), a, b, w, h);
      zwlr_virtual_pointer_v1_frame(p);
    } else if (sscanf(line, "button %u %u", &a, &b) == 2) {
      zwlr_virtual_pointer_v1_button(p, now(), a, b);
      zwlr_virtual_pointer_v1_frame(p);
    } else if (sscanf(line, "scroll %lf %lf", &dx, &dy) == 2) {
      zwlr_virtual_pointer_v1_axis_source(p, WL_POINTER_AXIS_SOURCE_WHEEL);
      if (dy) zwlr_virtual_pointer_v1_axis(p, now(), 0, wl_fixed_from_double(dy));
      if (dx) zwlr_virtual_pointer_v1_axis(p, now(), 1, wl_fixed_from_double(dx));
      zwlr_virtual_pointer_v1_frame(p);
    } else if (sscanf(line, "key %u %u", &a, &b) == 2) {
      zwp_virtual_keyboard_v1_key(k, now(), a, b);
    } else if (sscanf(line, "mods %u", &a) == 1) {
      zwp_virtual_keyboard_v1_modifiers(k, a, 0, 0, 0);
    } else if (sscanf(line, "sleep %u", &a) == 1) {
      usleep(a * 1000);
    }
    if (wl_display_roundtrip(d) < 0) return 1;
  }
  zwp_virtual_keyboard_v1_destroy(k);
  zwlr_virtual_pointer_v1_destroy(p);
  wl_display_roundtrip(d);
  wl_display_disconnect(d);
  return 0;
}
