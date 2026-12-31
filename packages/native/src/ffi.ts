// bun:ffi bindings for csrc/react_shell_native.h, one entry per exported function.
import { dlopen } from 'bun:ffi';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
export const libraryPath = join(root, 'build/libreact_shell_native.so');

function isStale(): boolean {
  if (!existsSync(libraryPath)) return true;
  const built = statSync(libraryPath).mtimeMs;
  const sources = [join(root, 'build.ts')];
  for (const dir of ['csrc', 'protocols']) {
    for (const file of readdirSync(join(root, dir))) sources.push(join(root, dir, file));
  }
  return sources.some((file) => statSync(file).mtimeMs > built);
}

if (isStale()) {
  const build = Bun.spawnSync([process.execPath, join(root, 'build.ts')], {
    stdout: 'ignore',
    stderr: 'pipe',
    env: { ...process.env, BUN_BE_BUN: '1' },
  });
  if (build.exitCode !== 0) {
    throw new Error(`@react-shell/native: building ${libraryPath} failed\n${build.stderr}`);
  }
}

// Shorthands: d = display handle, s = surface id.
const d = 'ptr';
const s = 'i32';
const f = 'f64';
const rgba = [f, f, f, f] as const;
const box = [f, f, f, f] as const;
const radii = [f, f, f, f] as const;

const library = dlopen(libraryPath, {
  rs_event_size: { args: [], returns: 'i32' },

  rs_display_connect: { args: ['ptr'], returns: 'ptr' },
  rs_display_disconnect: { args: [d], returns: 'void' },
  rs_display_get_fd: { args: [d], returns: 'i32' },
  rs_display_roundtrip: { args: [d], returns: 'i32' },
  rs_display_poll: { args: [d, 'i32'], returns: 'i32' },
  rs_display_next_timeout: { args: [d], returns: 'i32' },
  rs_display_flush: { args: [d], returns: 'i32' },
  rs_display_hold: { args: [d, 'i32'], returns: 'void' },
  rs_display_get_output_count: { args: [d], returns: 'i32' },
  rs_display_get_output_size: { args: [d, 'i32', 'ptr', 'ptr', 'ptr'], returns: 'i32' },
  rs_display_get_output_refresh: { args: [d, 'i32'], returns: 'i32' },
  rs_display_get_output_name: { args: [d, 'i32', 'ptr', 'i32'], returns: 'i32' },
  rs_display_set_cursor: { args: [d, 'ptr'], returns: 'i32' },
  rs_poll_event: { args: [d, 'ptr'], returns: 'i32' },

  rs_wake_create: { args: [], returns: 'i32' },
  rs_wake_signal: { args: ['i32'], returns: 'void' },
  rs_wake_close: { args: ['i32'], returns: 'void' },
  rs_fd_wait: { args: ['i32', 'i32'], returns: 'i32' },

  rs_surface_create: {
    // layer anchor width height zone mt mr mb ml keyboard output namespace
    args: [d, 'i32', 'u32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'ptr'],
    returns: 'i32',
  },
  rs_surface_update_config: {
    // width height zone mt mr mb ml keyboard
    args: [d, s, 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'],
    returns: 'void',
  },
  rs_surface_set_layer: { args: [d, s, 'i32', 'u32'], returns: 'void' },
  rs_surface_set_visible: { args: [d, s, 'i32'], returns: 'void' },
  rs_surface_set_input_rects: { args: [d, s, 'ptr', 'i32'], returns: 'void' },
  rs_surface_destroy: { args: [d, s], returns: 'void' },
  rs_surface_get_size: { args: [d, s, 'ptr', 'ptr', 'ptr'], returns: 'void' },
  rs_surface_get_scale: { args: [d, s], returns: 'f64' },
  rs_surface_set_render_scale: { args: [d, s, 'f64'], returns: 'i32' },

  rs_offscreen_create: { args: ['i32', 'i32'], returns: 'i32' },
  rs_offscreen_destroy: { args: [s], returns: 'void' },
  rs_offscreen_set_scale: { args: [s, 'f64'], returns: 'void' },
  rs_image_size: { args: ['ptr', 'ptr', 'ptr'], returns: 'i32' },
  rs_image_add: { args: ['ptr', 'ptr', 'i32'], returns: 'i32' },
  rs_draw_image: { args: [d, s, 'ptr', ...box, ...box, 'i32'], returns: 'i32' },
  rs_draw_offscreen: { args: [d, s, s, 'f64', 'f64', 'f64'], returns: 'void' },

  rs_surface_begin_frame: { args: [d, s], returns: 'i32' },
  rs_surface_fill: { args: [d, s, 'f64', 'f64', 'f64', 'f64'], returns: 'i32' },
  rs_surface_begin_frame_rects: { args: [d, s, 'ptr', 'i32'], returns: 'i32' },
  rs_surface_end_frame: { args: [d, s, 'i32'], returns: 'i32' },
  rs_surface_request_frame: { args: [d, s], returns: 'i32' },
  rs_surface_save_png: { args: [d, s, 'ptr'], returns: 'i32' },
  rs_surface_get_pixel: { args: [d, s, 'i32', 'i32'], returns: 'u32' },

  rs_draw_save: { args: [d, s], returns: 'void' },
  rs_draw_restore: { args: [d, s], returns: 'void' },
  rs_draw_translate: { args: [d, s, f, f], returns: 'void' },
  rs_draw_scale: { args: [d, s, f, f], returns: 'void' },
  rs_draw_rotate: { args: [d, s, f], returns: 'void' },
  rs_draw_push_opacity: { args: [d, s, f], returns: 'void' },
  rs_draw_pop_opacity: { args: [d, s], returns: 'void' },
  rs_draw_clip_rounded_rect: { args: [d, s, ...box, ...radii], returns: 'void' },
  rs_draw_shadow: {
    // box radius ox oy blur rgba
    args: [d, s, ...box, f, f, f, f, ...rgba],
    returns: 'void',
  },
  rs_draw_rounded_rect: { args: [d, s, ...box, ...radii, ...rgba], returns: 'void' },
  rs_draw_linear_gradient: {
    args: [d, s, ...box, ...radii, f, ...rgba, ...rgba],
    returns: 'void',
  },
  rs_draw_linear_gradient_stops: {
    args: [d, s, ...box, ...radii, f, 'ptr', 'i32'],
    returns: 'void',
  },
  rs_draw_stroke_rounded_rect: { args: [d, s, ...box, ...radii, f, ...rgba], returns: 'void' },
  rs_draw_text: {
    // text x y max_w max_h family size weight rgba align ellipsize line_height
    args: [d, s, 'ptr', ...box, 'ptr', f, 'i32', ...rgba, 'i32', 'i32', f],
    returns: 'void',
  },
  rs_draw_text_ex: {
    // ... max_lines letter_spacing
    args: [d, s, 'ptr', ...box, 'ptr', f, 'i32', ...rgba, 'i32', 'i32', f, 'i32', f],
    returns: 'void',
  },
  rs_draw_text_aa: {
    // ... max_lines letter_spacing antialias
    args: [d, s, 'ptr', ...box, 'ptr', f, 'i32', ...rgba, 'i32', 'i32', f, 'i32', f, 'i32'],
    returns: 'void',
  },
  rs_draw_path: { args: [d, s, 'ptr', 'i32', f, ...rgba], returns: 'void' },
  rs_draw_circle: { args: [d, s, f, f, f, ...rgba], returns: 'void' },
  rs_draw_arc: { args: [d, s, f, f, f, f, f, f, ...rgba], returns: 'void' },

  rs_measure_text: { args: ['ptr', 'ptr', f, 'i32', f, 'ptr', 'ptr'], returns: 'void' },
  rs_measure_text_ex: {
    // text family size weight max_w line_height max_lines letter_spacing out_w out_h
    args: ['ptr', 'ptr', f, 'i32', f, f, 'i32', f, 'ptr', 'ptr'],
    returns: 'void',
  },
  rs_measure_text_qt: {
    // text family size weight letter_spacing out_w out_shift
    args: ['ptr', 'ptr', f, 'i32', f, 'ptr', 'ptr'],
    returns: 'void',
  },
  rs_clear_caches: { args: [], returns: 'void' },

  rs_session_lock: { args: [d], returns: 'i32' },
  rs_session_unlock: { args: [d], returns: 'i32' },
  rs_session_lock_state: { args: [d], returns: 'i32' },
  rs_global_shortcut_register: { args: [d, 'ptr', 'ptr', 'ptr'], returns: 'i32' },
  rs_capture_output: { args: [d, 'i32', 'i32', 'ptr', 'i32', 'ptr', 'ptr'], returns: 'i32' },
  rs_image_save_png: { args: ['ptr', 'ptr'], returns: 'i32' },
  rs_image_remove: { args: ['ptr'], returns: 'void' },
});

export const symbols = library.symbols;
