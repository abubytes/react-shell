import { tw } from './tw.ts';
import type { ShellStyle } from './types.ts';
import type { VariantState } from './variants.ts';

export type {
  BoxShadow,
  ColorValue,
  DimensionValue,
  LinearGradient,
  RGBA,
  ShellStyle,
  TransformStyle,
} from './types.ts';
export { parseColor, rgbaToCss } from './colors.ts';
export { tw } from './tw.ts';
export { styleToCss } from './web-css.ts';
export {
  hasVariants,
  parseClassToken,
  resolveVariants,
  usesFlag,
  variantRules,
  type ClassToken,
  type VariantRule,
  type VariantState,
} from './variants.ts';

/** Shorthand key → the more specific keys it replaces when set by a later layer. */
const COVERS: Array<[keyof ShellStyle, Array<keyof ShellStyle>]> = [
  ['padding', ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'paddingHorizontal', 'paddingVertical']],
  ['paddingHorizontal', ['paddingLeft', 'paddingRight']],
  ['paddingVertical', ['paddingTop', 'paddingBottom']],
  ['margin', ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginHorizontal', 'marginVertical']],
  ['marginHorizontal', ['marginLeft', 'marginRight']],
  ['marginVertical', ['marginTop', 'marginBottom']],
  ['gap', ['rowGap', 'columnGap']],
  ['flex', ['flexGrow', 'flexShrink', 'flexBasis']],
  ['borderWidth', ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']],
  ['borderRadius', ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius']],
];

function applyLayer(target: Record<string, unknown>, layer: ShellStyle): void {
  for (const [shorthand, covered] of COVERS) {
    if (layer[shorthand] !== undefined) {
      for (const key of covered) delete target[key];
    }
  }
  for (const [key, value] of Object.entries(layer)) {
    if (value === undefined) continue;
    if (key === 'transform') {
      const next = value as NonNullable<ShellStyle['transform']>;
      const merged = { ...(target.transform as ShellStyle['transform']) };
      if (next.scale !== undefined) {
        delete merged.scaleX;
        delete merged.scaleY;
      }
      target.transform = { ...merged, ...next };
    } else {
      target[key] = value;
    }
  }
}

/**
 * Merges `className` and then each `style` entry into a new object. Later
 * layers win, including a shorthand over an earlier side (`{ padding: 0 }`
 * overrides `px-4`). Transforms merge per field; falsy entries are skipped.
 */
export function mergeStyles(
  className?: string,
  style?: ShellStyle | Array<ShellStyle | false | null | undefined>,
  /** For the variants in `className`. */
  state?: VariantState,
): ShellStyle {
  const result: Record<string, unknown> = {};
  applyLayer(result, tw(className, state));
  for (const layer of Array.isArray(style) ? style : [style]) {
    if (layer) applyLayer(result, layer);
  }
  return result as ShellStyle;
}
