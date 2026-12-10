// Gives Effect UI's DOM the look `tw()` gives the native scene. One rule set
// per distinct class string, written as elements appear; no Tailwind build.
import { styleToCss, tw, variantRules, type ShellStyle } from '@react-shell/style';
import { classOf, TAG_CLASSES } from './css.ts';

const UNITLESS = new Set(['flexGrow', 'flexShrink', 'opacity', 'zIndex', 'fontWeight', 'aspectRatio', 'WebkitLineClamp', 'order']);
const BASE = styleToCss({});

function cssText(css: Record<string, string | number>): string {
  return Object.entries(css)
    .map(([key, value]) => {
      const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      return `${name}:${typeof value === 'number' && value !== 0 && !UNITLESS.has(key) ? `${value}px` : value}`;
    })
    .join(';');
}

/** Only what `style` changes, so a variant rule doesn't reset the base rule. */
function delta(style: ShellStyle): string {
  const css = styleToCss(style);
  return cssText(Object.fromEntries(Object.entries(css).filter(([key, value]) => BASE[key] !== value)));
}

const SCOPE = '[data-effect-ui]';

export function baseSheet(): string {
  const reset = `font:inherit;color:inherit;background:none;margin:0;padding:0;outline:none`;
  const rules = [`:where(${SCOPE} *){${cssText(BASE)};${reset}}`, `${SCOPE} [hidden],${SCOPE} input[type=hidden]{display:none!important}`];
  for (const [tag, classes] of Object.entries(TAG_CLASSES)) rules.push(`:where(${SCOPE} ${tag}){${delta(tw(classes))}}`);
  return rules.join('\n');
}

export function rulesFor(tag: string, className: string): string[] {
  return variantRules(classOf(tag, className)).map(
    ({ selector, classes }) => `${SCOPE} ${tag}[class=${JSON.stringify(className)}]${selector}{${delta(tw(classes))}}`,
  );
}

/** Styles everything under `container`, now and later. Returns the undo. */
export function installStyles(container: HTMLElement): () => void {
  const document = container.ownerDocument;
  const sheet = document.createElement('style');
  sheet.textContent = baseSheet();
  document.head.append(sheet);
  const seen = new Set<string>();
  const visit = (element: Element) => {
    const className = element.getAttribute('class');
    const key = `${element.localName} ${className}`;
    if (!className || seen.has(key)) return;
    seen.add(key);
    sheet.append(`\n${rulesFor(element.localName, className).join('\n')}`);
  };
  const scan = (node: Node) => {
    if (node.nodeType !== 1) return;
    visit(node as Element);
    (node as Element).querySelectorAll('[class]').forEach(visit);
  };
  scan(container);
  const observer = new (document.defaultView as any).MutationObserver((records: MutationRecord[]) => {
    for (const r of records) {
      if (r.type === 'attributes') visit(r.target as Element);
      else r.addedNodes.forEach(scan);
    }
  });
  observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  return () => {
    observer.disconnect();
    sheet.remove();
  };
}
