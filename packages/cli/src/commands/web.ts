import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { BunPlugin } from 'bun';
import { integer, UsageError, type ParsedCommand } from '../args.ts';
import { baseEnv, resolveEntry } from '../env.ts';
import { exitOnSignals, ShellProcess, watchRoots } from '../process.ts';
import { watchSources } from '../watch.ts';

/** Native-only modules become inert objects; CommonJS, so any named import resolves. */
const nativeStubs: BunPlugin = {
  name: 'react-shell-native-stubs',
  setup(build) {
    build.onResolve({ filter: /^(@react-shell\/native|bun:ffi)$/ }, ({ path }) => ({ path, namespace: 'native-stub' }));
    // The parts of core that core loads on use, because they need the C library.
    build.onResolve({ filter: /^\.\/(wayland|offscreen)\.ts$/ }, ({ path, importer }) =>
      importer.includes('/packages/core/src/') ? { path, namespace: 'native-stub' } : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: 'native-stub' }, () => ({
      contents: 'module.exports = new Proxy({}, { get: () => undefined });',
      loader: 'js',
    }));
  },
};

/** The bundle, or a script that shows the build errors on the page. */
export async function bundle(entry: string): Promise<{ ok: boolean; js: string; errors: string[] }> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    sourcemap: 'inline',
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [nativeStubs],
    throw: false,
  });
  const output = result.outputs[0];
  if (result.success && output) return { ok: true, js: await output.text(), errors: [] };
  const errors = result.logs.map(String);
  const js = `const pre = document.createElement('pre'); pre.style.cssText = 'color:#f87171;padding:24px;white-space:pre-wrap'; pre.textContent = ${JSON.stringify(errors.join('\n\n'))}; document.body.replaceChildren(pre);`;
  return { ok: false, js, errors };
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>react-shell preview</title>
<style>html,body,#root{margin:0;width:100%;min-height:100vh;background:#05070f;color:#e2e8f0;font-family:Inter,system-ui,sans-serif}</style>
</head>
<body>
<div id="root"></div>
<script type="module" src="/app.js"></script>
<script>new EventSource('/__reload').onmessage = () => location.reload();</script>
</body>
</html>
`;

/**
 * What to serve for an entry: an app's own preview server (`server.web.ts`) if it has one, else the
 * `entry.web.tsx` next to an `entry.wayland.tsx`, else the entry itself.
 */
export function webEntryFor(entry: string): string {
  if (!/\.(wayland|web)\./.test(basename(entry))) return entry;
  const siblings = ['server.web.ts', basename(entry).replace('.wayland.', '.web.')].map((name) => join(dirname(entry), name));
  return siblings.find((path) => existsSync(path)) ?? entry;
}

export async function web({ positionals, values }: ParsedCommand): Promise<number> {
  const port = integer('port', values.port, 0, 65535);
  const resolved = resolveEntry(positionals[0]!);
  if (!resolved) throw new UsageError(`no such file: ${positionals[0]}`);
  const entry = webEntryFor(resolved);

  if (basename(entry).startsWith('server.')) {
    // A server of its own (apps/demo-shell/src/server.web.ts) rather than a page.
    exitOnSignals();
    const args = values['build-only'] ? ['--build-only'] : [];
    const server = new ShellProcess(entry, { env: baseEnv({ PORT: String(port) }), args, output: 'inherit' });
    return (await server.exited) ?? 1;
  }

  let current = await bundle(entry);
  for (const error of current.errors) console.error(error);
  if (values['build-only']) {
    if (current.ok) console.log(`[web] ${entry} bundles (${Math.round(current.js.length / 1024)} KiB)`);
    return current.ok ? 0 : 1;
  }

  const encoder = new TextEncoder();
  const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const server = Bun.serve({
    port,
    hostname: String(values.host),
    idleTimeout: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === '/') return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (pathname === '/app.js') {
        return new Response(current.js, {
          headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
      if (pathname === '/__reload') {
        let self: ReadableStreamDefaultController<Uint8Array>;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            clients.add((self = controller));
            controller.enqueue(encoder.encode(': connected\n\n'));
          },
          cancel: () => void clients.delete(self),
        });
        return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
      }
      return new Response('Not found', { status: 404 });
    },
  });
  watchSources(watchRoots(entry), async (file) => {
    current = await bundle(entry);
    console.log(`[web] ${file} changed: ${current.ok ? 'rebuilt' : `build failed\n${current.errors.join('\n')}`}`);
    for (const client of clients) {
      try {
        client.enqueue(encoder.encode('data: reload\n\n'));
      } catch {
        clients.delete(client);
      }
    }
  });
  console.log(`[web] ${entry}\n[web] http://${server.hostname}:${server.port}`);
  exitOnSignals();
  return new Promise<never>(() => {});
}
