// Load one of the rice's QML `.pragma library` JS files and use its functions as-is,
// so logic such as workspaceSlots.js is shared with the QML shell instead of copied.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const loaded = new Map<string, any>();
export function loadQmlJs<T = Record<string, (...args: any[]) => any>>(path: string): T {
  const hit = loaded.get(path);
  if (hit) return hit;
  const lines = readFileSync(path, 'utf8').split('\n');
  // `.import "other.js" as Name` -> a parameter bound to that library.
  const deps: [string, any][] = [];
  for (const l of lines) {
    const m = /^\s*\.import\s+"([^"]+\.js)"\s+as\s+(\w+)/.exec(l);
    if (m) deps.push([m[2]!, loadQmlJs(resolve(dirname(path), m[1]!))]);
  }
  const src = lines.filter((l) => !/^\s*\.(pragma|import)\b/.test(l)).join('\n');
  const names = [...src.matchAll(/^function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  // eslint-disable-next-line no-new-func
  const lib = new Function(...deps.map((d) => d[0]), `${src}\nreturn { ${names.join(', ')} };`)(...deps.map((d) => d[1])) as T;
  loaded.set(path, lib);
  return lib;
}
