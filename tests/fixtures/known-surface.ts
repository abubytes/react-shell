#!/usr/bin/env bun
/**
 * A stand-in for a shell that needs only packages/native's C library: a bar across the top of the
 * output with known colours. Its middle block shows which workspace is active.
 *
 *   known-surface.ts [--exit-after ms] [--crash]
 */
import { dlopen, ptr } from 'bun:ffi';
import { Hyprland } from '../../packages/cli/src/hyprland.ts';
import { baseEnv } from '../../packages/cli/src/env.ts';
import { NATIVE_LIB } from '../../packages/cli/src/commands/doctor.ts';
import { BAR_HEIGHT, BLOCKS, NAMESPACE, WORKSPACE_COLORS } from './known-surface-colors.ts';
import { parseHex } from '../lib/image.ts';

if (process.argv.includes('--crash')) {
  console.error('fixture: crashing on request');
  process.exit(3);
}
const exitAfter = Number(process.argv[process.argv.indexOf('--exit-after') + 1]) || 60_000;

const f64 = 'double';
const { symbols: rs } = dlopen(NATIVE_LIB, {
  rs_event_size: { args: [], returns: 'int' },
  rs_display_connect: { args: ['cstring'], returns: 'ptr' },
  rs_display_disconnect: { args: ['ptr'], returns: 'void' },
  rs_display_poll: { args: ['ptr', 'int'], returns: 'int' },
  rs_poll_event: { args: ['ptr', 'ptr'], returns: 'int' },
  rs_surface_create: {
    args: ['ptr', 'int', 'u32', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'int', 'cstring'],
    returns: 'i32',
  },
  rs_surface_get_size: { args: ['ptr', 'i32', 'ptr', 'ptr', 'ptr'], returns: 'void' },
  rs_surface_begin_frame: { args: ['ptr', 'i32'], returns: 'int' },
  rs_surface_end_frame: { args: ['ptr', 'i32', 'int'], returns: 'int' },
  rs_draw_rounded_rect: {
    args: ['ptr', 'i32', f64, f64, f64, f64, f64, f64, f64, f64, f64, f64, f64, f64],
    returns: 'void',
  },
});

const cstr = (text: string) => ptr(Buffer.from(`${text}\0`));
const display = rs.rs_display_connect(null);
if (!display) throw new Error('cannot connect to the Wayland display');

const OVERLAY = 3;
const TOP_LEFT_RIGHT = 1 | 4 | 8;
// Exclusive zone -1: sit at the very top and leave other clients' layout alone.
const name = cstr(NAMESPACE);
const surface = rs.rs_surface_create(display, OVERLAY, TOP_LEFT_RIGHT, 0, BAR_HEIGHT, -1, 0, 0, 0, 0, 0, -1, name);
if (surface < 0) throw new Error('cannot create the surface');

const CONFIGURE = 1;
const CLOSED = 3;
const event = new Uint8Array(rs.rs_event_size());
const eventType = new Int32Array(event.buffer, 0, 1);
const size = new Int32Array(3); // width, height, configured

const hyprland = new Hyprland(baseEnv());
let workspace = 0;
let painted = '';

function paint(): void {
  rs.rs_surface_get_size(display, surface, ptr(size), ptr(size, 4), ptr(size, 8));
  const [width, height, configured] = size;
  const state = `${width}x${height}:${workspace}`;
  if (!configured || !workspace || state === painted || rs.rs_surface_begin_frame(display, surface) !== 1) return;
  const fill = (hex: string, x: number, w: number) => {
    const [r, g, b] = parseHex(hex);
    rs.rs_draw_rounded_rect(display, surface, x, 0, w, height!, 0, 0, 0, 0, r / 255, g / 255, b / 255, 1);
  };
  const third = width! / 3;
  fill(BLOCKS.left, 0, third);
  fill(WORKSPACE_COLORS[(workspace - 1) % WORKSPACE_COLORS.length]!, third, third);
  fill(BLOCKS.right, third * 2, third);
  rs.rs_surface_end_frame(display, surface, 0);
  painted = state;
}

function quit(code: number): never {
  rs.rs_display_disconnect(display);
  process.exit(code);
}
process.on('SIGTERM', () => quit(0));
process.on('SIGINT', () => quit(0));
setTimeout(() => quit(0), exitAfter);

for (;;) {
  workspace = await hyprland.activeWorkspace().catch(() => workspace);
  if (rs.rs_display_poll(display, 0) < 0) quit(1);
  while (rs.rs_poll_event(display, ptr(event))) {
    if (eventType[0] === CLOSED) quit(0);
    if (eventType[0] === CONFIGURE) painted = '';
  }
  paint();
  await Bun.sleep(50);
}
