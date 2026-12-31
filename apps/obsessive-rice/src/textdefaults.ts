// Text the way Qt draws it for this shell (its surfaces are opaque fills): subpixel
// antialiasing, gray once a Text's glyphs changed (AA=qt, see core painter), and no vertical hinting, so the "--" ligature and thin strokes land
// on the same soft rows as in the QML. The native lib reads these with getenv() on
// its first text draw, and Bun's process.env does not reach the C environment, so
// they are set with libc setenv (overwrite=0: an explicit env value still wins).
import { dlopen, FFIType } from 'bun:ffi';
import { fontsChanged } from '@react-shell/core';

const libc = dlopen('libc.so.6', { setenv: { args: [FFIType.cstring, FFIType.cstring, FFIType.i32], returns: FFIType.i32 } });
const cstr = (s: string) => Buffer.from(s + '\0');
// REACT_SHELL_TEXT_METRICS=qt: Qt Quick's text metrics (fractional widths, unsnapped baselines).
// REACT_SHELL_LAYOUT_CENTER=qt: centred children land where Qt's anchors.centerIn puts them.
// REACT_SHELL_TEXT_ROUND=xy: text boxes snap to the nearest pixel (Qt layouts), not down (Yoga).
for (const [k, v] of [['REACT_SHELL_TEXT_AA', 'qt'], ['REACT_SHELL_TEXT_HINT', 'none'], ['REACT_SHELL_TEXT_METRICS', 'qt'], ['REACT_SHELL_LAYOUT_CENTER', 'qt'], ['REACT_SHELL_TEXT_ROUND', 'xy']] as const) {
  libc.symbols.setenv(cstr(k), cstr(v), 0);
  process.env[k] ??= v;
}

// Quickshell registers Anton (FontLoader) when Overlays.qml is created, after the bars are up;
// every Text drawn by then lays out again and Qt draws it gray from then on (AA=qt).
setTimeout(() => fontsChanged(), Number(process.env.RICE_PORT_FONTS_CHANGED_MS ?? 800));
