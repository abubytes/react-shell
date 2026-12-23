// Run a QML `Singleton { ... }` service's own logic in the port: its top-level
// `property` declarations become fields (readonly bindings become live getters that
// re-evaluate the same expression), and its top-level `function`s are evaluated
// as-is in that scope. Child objects (FileView, Process, Timer, IpcHandler) are not
// interpreted: the caller supplies them in `env` (e.g. `alarmFile`, `Config`) and
// overrides any function that does I/O. The point is one copy of the rules.
import { readFileSync } from 'node:fs';

/** Read one balanced expression or block starting at `src[i]`, up to a line end at depth 0. */
function readExpr(src: string, i: number): [string, number] {
  let depth = 0, j = i, str: string | null = null;
  for (; j < src.length; j++) {
    const c = src[j]!;
    if (str) { if (c === '\\') { j++; continue; } if (c === str) str = null; continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === '/' && src[j + 1] === '/') { const e = src.indexOf('\n', j); j = (e < 0 ? src.length : e) - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '\n' && depth === 0) {
      // a binding continues when the next line starts with an operator or a dot
      const rest = src.slice(j + 1).trimStart();
      if (/^(\.|&&|\|\||\?|:|\+|-(?!-)|\*|\/(?!\/)|===|!==|==|!=|<|>)/.test(rest)) continue;
      break;
    }
  }
  return [src.slice(i, j).trim(), j];
}

export function qmlSingleton<T = any>(path: string, env: Record<string, any>, overrides: Record<string, any> = {}): T {
  const src = readFileSync(path, 'utf8');
  const root: any = Object.create(null);
  const props: { name: string; readonly: boolean; expr: string }[] = [];
  const fns: string[] = [];
  const re = /^ {4}(?:(readonly )?property (?:var|string|bool|int|real|double|color|list<\w+>) (\w+)\s*:\s*|(?:readonly )?property (?:var|string|bool|int|real|double|color) (\w+)\s*$|function (\w+)\s*\()/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[2]) {
      const [expr, end] = readExpr(src, m.index + m[0].length);
      props.push({ name: m[2], readonly: !!m[1], expr });
      re.lastIndex = end;
    } else if (m[3]) {
      props.push({ name: m[3], readonly: false, expr: 'undefined' });
    } else if (m[4]) {
      // function NAME(args) { body } — strip QML type annotations `x: string` / `): void`
      const open = src.indexOf('{', m.index);
      const [, end] = readExpr(src, open);
      let text = src.slice(m.index, end).trim();
      text = text.replace(/^function (\w+)\(([^)]*)\)(\s*:\s*\w+)?/, (_s, n, args) => `function ${n}(${String(args).replace(/:\s*\w+/g, '')})`);
      if (!(m[4] in overrides)) fns.push(text);
      re.lastIndex = end;
    }
  }
  const names = [...new Set(fns.map((f) => /^function (\w+)/.exec(f)![1]!))];
  for (const k of Object.keys(env)) root[k] = env[k];
  root.root = root;
  // evaluator for binding expressions in the singleton's scope (sloppy `with`, like QML's scope chain)
  // eslint-disable-next-line no-new-func
  const evalIn = new Function('root', 'expr', 'with (root) { return eval("(" + expr + "\\n)"); }') as (r: any, e: string) => any;
  // block bindings `{ ...; return x; }` run as a function body
  // eslint-disable-next-line no-new-func
  const runBlock = new Function('root', 'body', 'with (root) { return (new Function("root", "with (root) {" + body + "}"))(root); }') as (r: any, b: string) => any;
  const valueOf = (expr: string) => (expr.startsWith('{') && !/^\{\s*("|\w+\s*:)/.test(expr) ? runBlock(root, expr.slice(1, -1)) : evalIn(root, expr));
  for (const p of props) {
    if (p.readonly) Object.defineProperty(root, p.name, { get: () => valueOf(p.expr), enumerable: true, configurable: true });
    else root[p.name] = undefined;
  }
  // functions share one scope with `root` (bare names resolve to fields or siblings)
  // eslint-disable-next-line no-new-func
  const lib = new Function('root', `with (root) {\n${fns.join('\n')}\nreturn { ${names.join(', ')} }; }`)(root);
  Object.assign(root, lib, overrides);
  for (const p of props) if (!p.readonly) { try { root[p.name] = valueOf(p.expr); } catch { root[p.name] = undefined; } }
  return root as T;
}
