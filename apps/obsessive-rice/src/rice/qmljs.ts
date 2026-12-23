// Load one of the rice's QML `.pragma library` JS files and use its functions as-is,
// so logic such as workspaceSlots.js is shared with the QML shell instead of copied.
import { readFileSync } from 'node:fs';

export function loadQmlJs<T = Record<string, (...args: any[]) => any>>(path: string): T {
  const src = readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => !/^\s*\.(pragma|import)\b/.test(l))
    .join('\n');
  const names = [...src.matchAll(/^function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  // eslint-disable-next-line no-new-func
  return new Function(`${src}\nreturn { ${names.join(', ')} };`)() as T;
}
