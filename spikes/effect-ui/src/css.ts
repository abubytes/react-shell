// What an Effect UI `Html` element looks like in ShellStyle terms. The native
// host and the web style sheet both resolve classes here, so a component is
// styled by the same `tw()` on both targets.
import { tw, type ShellStyle } from '@react-shell/style';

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

/** Interaction state a class variant can test. */
export interface ElementState {
  readonly attrs: Readonly<Record<string, string>>;
  readonly hovered: boolean;
  readonly pressed: boolean;
  readonly focused: boolean;
}

export interface ClassToken {
  readonly utility: string;
  readonly variants: readonly string[];
}

/** Splits `hover:data-[a:b]:bg-x` on colons outside brackets. */
export function parseToken(token: string): ClassToken {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === ':' && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  return { utility: token.slice(start), variants: parts };
}

const tokensOf = (className: string | undefined): ClassToken[] =>
  (className ?? '').split(/\s+/).filter(Boolean).map(parseToken);

type Selector =
  | { readonly kind: 'attr'; readonly name: string; readonly value: string | undefined }
  | { readonly kind: 'state'; readonly state: 'hovered' | 'pressed' | 'focused'; readonly css: string };

const STATES: Record<string, Selector> = {
  hover: { kind: 'state', state: 'hovered', css: ':hover' },
  active: { kind: 'state', state: 'pressed', css: ':active' },
  focus: { kind: 'state', state: 'focused', css: ':focus' },
  'focus-visible': { kind: 'state', state: 'focused', css: ':focus-visible' },
  disabled: { kind: 'attr', name: 'disabled', value: undefined },
};

/** The condition a variant stands for, or undefined if it isn't supported. */
export function selectorOf(variant: string): Selector | undefined {
  const state = STATES[variant];
  if (state) return state;
  const match = /^(data|aria)-(?:\[([^\]=]+)(?:=["']?([^\]"']*)["']?)?\]|([a-z-]+))$/.exec(variant);
  if (!match) return undefined;
  const [, family, bracketName, bracketValue, bareName] = match;
  if (bareName) return { kind: 'attr', name: `${family}-${bareName}`, value: family === 'aria' ? 'true' : undefined };
  return { kind: 'attr', name: `${family}-${bracketName}`, value: bracketValue };
}

const holds = (selector: Selector, state: ElementState): boolean =>
  selector.kind === 'state'
    ? state[selector.state]
    : selector.value === undefined
      ? selector.name in state.attrs
      : state.attrs[selector.name] === selector.value;

/** The plain utilities in effect for an element, variants last so they win. */
export function resolveClass(tag: string, className: string | undefined, state: ElementState): string {
  const base = [TAG_CLASSES[tag] ?? ''];
  const active: string[] = [];
  for (const { utility, variants } of tokensOf(className)) {
    if (variants.length === 0) base.push(utility);
    else {
      const selectors = variants.map(selectorOf);
      if (selectors.every((s) => s !== undefined && holds(s, state))) active.push(utility);
    }
  }
  return [...base, ...active].filter(Boolean).join(' ');
}

/** The rules of a class string for the web: a base style, then one per variant. */
export function classRules(tag: string, className: string): Array<{ selector: string; style: ShellStyle }> {
  const tokens = tokensOf(className);
  const plain = tokens.filter((t) => t.variants.length === 0).map((t) => t.utility).join(' ');
  const rules = [{ selector: '', style: tw(`${TAG_CLASSES[tag] ?? ''} ${plain}`) }];
  for (const { utility, variants } of tokens) {
    if (variants.length === 0) continue;
    const selectors = variants.map(selectorOf);
    if (!selectors.every((s) => s !== undefined)) continue;
    const selector = selectors
      .map((s) => (s!.kind === 'state' ? s!.css : `[${s!.name}${s!.value === undefined ? '' : `="${s!.value}"`}]`))
      .join('');
    rules.push({ selector, style: tw(utility) });
  }
  return rules;
}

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
