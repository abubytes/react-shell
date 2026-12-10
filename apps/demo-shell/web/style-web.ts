// Stands in for `@react-shell/style` in the browser bundle (see server.web.ts).
//
// @react-shell/web runs animated frames through `styleToCss`, which emits a
// *complete* style: every frame would reset flex direction, position and borders,
// and drop `px` units and string transforms. A style that did not come out of
// `mergeStyles` is one of those partial frames, so emit only what it sets.
import { mergeStyles as mergeBase, styleToCss as toCssBase } from '../../../packages/style/src/index.ts';
import type { ShellStyle } from '../../../packages/style/src/index.ts';

export * from '../../../packages/style/src/index.ts';

const complete = new WeakSet<object>();
const DEFAULTS = toCssBase({});
const UNITLESS = new Set(['opacity', 'zIndex', 'flexGrow', 'flexShrink', 'fontWeight', 'aspectRatio']);

export const mergeStyles: typeof mergeBase = (className, style) => {
  const merged = mergeBase(className, style);
  complete.add(merged);
  return merged;
};

export const styleToCss: typeof toCssBase = (style) => {
  if (complete.has(style)) return toCssBase(style);
  const { transform, ...rest } = style as Omit<ShellStyle, 'transform'> & { transform?: unknown };
  const css: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(toCssBase(rest))) {
    if (DEFAULTS[key] === value) continue;
    css[key] = typeof value === 'number' && !UNITLESS.has(key) ? `${value}px` : value;
  }
  if (typeof transform === 'string') css.transform = transform;
  else if (transform) css.transform = toCssBase({ transform } as ShellStyle).transform!;
  return css;
};
