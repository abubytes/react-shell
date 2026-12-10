// What an Effect UI `Html` element looks like in ShellStyle terms. Its classes
// go through react-shell's `tw()` on both targets.
import type { ShellStyle } from '@react-shell/style';

/**
 * Element defaults, as Tailwind utilities, after Preflight's resets. Shell nodes
 * are all flex boxes, so inline flow is approximated with wrapping rows.
 */
export const TAG_CLASSES: Readonly<Record<string, string>> = {
  button: 'flex flex-row items-center justify-center cursor-pointer',
  a: 'flex flex-row items-center cursor-pointer',
  label: 'flex flex-row items-center',
  span: 'flex flex-row items-center',
  output: 'flex flex-row items-center',
  p: 'flex flex-row flex-wrap',
  strong: 'flex flex-row font-bold',
  b: 'flex flex-row font-bold',
  input: 'flex flex-row items-center overflow-hidden cursor-text',
};

/** Elements the painter has nothing for. Creating one is an error, not a blank box. */
export const UNSUPPORTED_TAGS: ReadonlySet<string> = new Set([
  'svg', 'img', 'picture', 'canvas', 'video', 'audio', 'iframe', 'select', 'textarea', 'dialog', 'table', 'slot', 'object', 'embed',
]);

/** The classes of an element, its tag's first. Variants are resolved by `tw()`. */
export const classOf = (tag: string, className: string | undefined): string =>
  [TAG_CLASSES[tag], className].filter(Boolean).join(' ');

const LENGTHS: Record<string, readonly (keyof ShellStyle)[]> = {
  width: ['width'], height: ['height'],
  'min-width': ['minWidth'], 'min-height': ['minHeight'], 'max-width': ['maxWidth'], 'max-height': ['maxHeight'],
  top: ['top'], right: ['right'], bottom: ['bottom'], left: ['left'], inset: ['top', 'right', 'bottom', 'left'],
  'inset-inline-start': ['left'], 'inset-inline-end': ['right'],
  padding: ['padding'], 'padding-top': ['paddingTop'], 'padding-right': ['paddingRight'],
  'padding-bottom': ['paddingBottom'], 'padding-left': ['paddingLeft'],
  margin: ['margin'], gap: ['gap'], 'border-radius': ['borderRadius'], 'font-size': ['fontSize'],
};
const NUMBERS: Record<string, keyof ShellStyle> = { opacity: 'opacity', 'z-index': 'zIndex', 'flex-grow': 'flexGrow', 'flex-shrink': 'flexShrink' };
const KEYWORDS: Record<string, readonly [keyof ShellStyle, readonly string[]]> = {
  display: ['display', ['flex', 'none']],
  position: ['position', ['absolute', 'relative']],
  overflow: ['overflow', ['hidden', 'visible', 'scroll']],
  'flex-direction': ['flexDirection', ['row', 'column', 'row-reverse', 'column-reverse']],
};
const COLORS: Record<string, keyof ShellStyle> = { color: 'color', 'background-color': 'backgroundColor', background: 'backgroundColor', 'border-color': 'borderColor' };

/** Inline `style` text to ShellStyle. Declarations with no equivalent are dropped. */
export function parseInlineStyle(text: string | undefined): ShellStyle {
  const style: Record<string, unknown> = {};
  for (const declaration of (text ?? '').split(';')) {
    const colon = declaration.indexOf(':');
    if (colon === -1) continue;
    const name = declaration.slice(0, colon).trim();
    const value = declaration.slice(colon + 1).trim();
    const length = /^(-?[\d.]+)(px|rem|%)?$/.exec(value);
    if (name in LENGTHS && length) {
      const n = Number(length[1]);
      const parsed = length[2] === '%' ? `${n}%` : n * (length[2] === 'rem' ? 16 : 1);
      for (const key of LENGTHS[name]!) style[key] = parsed;
    } else if (name in NUMBERS && Number.isFinite(Number(value))) style[NUMBERS[name]!] = Number(value);
    else if (KEYWORDS[name]?.[1].includes(value)) style[KEYWORDS[name]![0]] = value;
    else if (name in COLORS) style[COLORS[name]!] = value;
  }
  return style as ShellStyle;
}
