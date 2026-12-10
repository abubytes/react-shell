// Class variants: `hover:`, `disabled:`, `data-[side=top]:`, `aria-selected:` and so on.

/** What the variants in a class string are tested against. */
export interface VariantState {
  hovered?: boolean | undefined;
  pressed?: boolean | undefined;
  focused?: boolean | undefined;
  disabled?: boolean | undefined;
  /** `data-*` and `aria-*` attributes by name. A `data-` one that is undefined isn't there. */
  attributes?: Readonly<Record<string, string | undefined>> | undefined;
}

export interface ClassToken {
  /** The class without its variants. */
  utility: string;
  /** All of which must hold. */
  variants: readonly string[];
}

type Flag = 'hovered' | 'pressed' | 'focused' | 'disabled';

type Condition =
  | { kind: 'flag'; flag: Flag; css: string }
  /** `value` undefined: the attribute only has to be there. */
  | { kind: 'attribute'; name: string; value: string | undefined };

const FLAGS: Readonly<Record<string, Condition>> = {
  hover: { kind: 'flag', flag: 'hovered', css: ':hover' },
  active: { kind: 'flag', flag: 'pressed', css: ':active' },
  focus: { kind: 'flag', flag: 'focused', css: ':focus' },
  'focus-visible': { kind: 'flag', flag: 'focused', css: ':focus-visible' },
  disabled: { kind: 'flag', flag: 'disabled', css: ':disabled' },
};

const ATTRIBUTE = /^(data|aria)-(?:\[([^\]=]+)(?:=["']?([^\]"']*)["']?)?\]|([a-z][a-z0-9-]*))$/;

const conditions = new Map<string, Condition | null>();

/** What a variant tests, or null if it isn't a supported one. */
function conditionOf(variant: string): Condition | null {
  const flag = FLAGS[variant];
  if (flag) return flag;
  let condition = conditions.get(variant);
  if (condition === undefined) {
    const match = ATTRIBUTE.exec(variant);
    const [, family, bracketed, value, bare] = match ?? [];
    if (!match) condition = null;
    // As in Tailwind: `aria-selected:` is `[aria-selected="true"]`, `data-open:` is `[data-open]`.
    else if (bare) condition = { kind: 'attribute', name: `${family}-${bare}`, value: family === 'aria' ? 'true' : undefined };
    else condition = { kind: 'attribute', name: `${family}-${bracketed}`, value };
    conditions.set(variant, condition);
  }
  return condition;
}

/** Splits `hover:data-[a:b]:bg-x` at the colons outside brackets. */
export function parseClassToken(token: string): ClassToken {
  const variants: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === ':' && depth === 0) {
      variants.push(token.slice(start, i));
      start = i + 1;
    }
  }
  return { utility: token.slice(start), variants };
}

const splits = new Map<string, readonly ClassToken[]>();

/** A class string's tokens. Cached. */
export function parseClasses(className: string): readonly ClassToken[] {
  let tokens = splits.get(className);
  if (!tokens) {
    tokens = className.split(/\s+/).filter(Boolean).map(parseClassToken);
    if (splits.size >= 4096) splits.clear();
    splits.set(className, tokens);
  }
  return tokens;
}

function holds(condition: Condition, state: VariantState): boolean {
  if (condition.kind === 'flag') return state[condition.flag] === true;
  const actual = state.attributes?.[condition.name];
  return condition.value === undefined ? actual !== undefined : actual === condition.value;
}

/** Whether a class string has any variants at all. */
export const hasVariants = (className: string | undefined): boolean => className !== undefined && className.includes(':') &&
  parseClasses(className).some(({ variants }) => variants.length > 0);

/** Whether the variants in a class string depend on `flag`. */
export function usesFlag(className: string | undefined, flag: Flag): boolean {
  if (!className?.includes(':')) return false;
  return parseClasses(className).some(({ variants }) =>
    variants.some((variant) => {
      const condition = conditionOf(variant);
      return condition?.kind === 'flag' && condition.flag === flag;
    }),
  );
}

/**
 * The classes in effect in a given state, without their variants. Those that had some come last,
 * so that they win. Unsupported variants never hold.
 */
export function resolveVariants(className: string, state: VariantState): string {
  if (!className.includes(':')) return className;
  const plain: string[] = [];
  const conditional: string[] = [];
  for (const { utility, variants } of parseClasses(className)) {
    if (variants.length === 0) plain.push(utility);
    else if (variants.every((variant) => {
      const condition = conditionOf(variant);
      return condition !== null && holds(condition, state);
    })) conditional.push(utility);
  }
  return [...plain, ...conditional].join(' ');
}

export interface VariantRule {
  /** To append to a selector: '' for the plain classes, or like `:hover[data-open]`. */
  selector: string;
  classes: string;
}

/** A class string as CSS rules, for a style sheet: the plain classes, then one rule per class with variants. */
export function variantRules(className: string): VariantRule[] {
  const tokens = parseClasses(className);
  const plain = tokens.filter(({ variants }) => variants.length === 0).map(({ utility }) => utility);
  const rules: VariantRule[] = [{ selector: '', classes: plain.join(' ') }];
  for (const { utility, variants } of tokens) {
    if (variants.length === 0) continue;
    const found = variants.map(conditionOf);
    if (!found.every((condition) => condition !== null)) continue;
    const selector = found
      .map((c) => (c.kind === 'flag' ? c.css : c.value === undefined ? `[${c.name}]` : `[${c.name}="${c.value}"]`))
      .join('');
    rules.push({ selector, classes: utility });
  }
  return rules;
}
