import { watch, type FSWatcher } from 'node:fs';

const SOURCE = /\.(tsx?|jsx?|mjs|css|json)$/;
const IGNORED = /(^|\/)(node_modules|\.git|build|dist)\/|\.test\.tsx?$/;

export const isWatchedSource = (path: string) => SOURCE.test(path) && !IGNORED.test(path);

/** Calls `onChange` once per burst of source edits. Returns a stop function. */
export function watchSources(roots: string[], onChange: (path: string) => void, debounceMs = 80): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watchers: FSWatcher[] = roots.map((root) =>
    watch(root, { recursive: true }, (_event, file) => {
      if (!file || !isWatchedSource(String(file))) return;
      clearTimeout(timer);
      timer = setTimeout(() => onChange(String(file)), debounceMs);
    }),
  );
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}
