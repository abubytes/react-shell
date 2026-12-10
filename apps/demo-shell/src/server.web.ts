#!/usr/bin/env bun
// Dev server for the web preview: bundles entry.web.tsx for the browser and reloads
// open pages on change. `--build-only` just checks that it bundles. PORT overrides 4747.
import { existsSync, watch } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BunPlugin } from 'bun';

const app = resolve(import.meta.dir, '..');
const repo = resolve(app, '../..');

/** The browser's stand-ins. Every other `@react-shell/x` is packages/x. */
const ALIASES: Record<string, string> = {
  core: join(app, 'web/core-web.tsx'),
  style: join(app, 'web/style-web.ts'),
};

const resolvePackages: BunPlugin = {
  name: 'react-shell-web',
  setup(build) {
    build.onResolve({ filter: /^@react-shell\/[a-z]+$/ }, ({ path }) => {
      const name = path.slice('@react-shell/'.length);
      return { path: ALIASES[name] ?? join(repo, 'packages', name, 'src/index.ts') };
    });
  },
};

async function bundle(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(app, 'src/entry.web.tsx')],
    target: 'browser',
    sourcemap: 'inline',
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [resolvePackages],
    throw: false,
  });
  if (!result.success) throw new Error(result.logs.map(String).join('\n\n'));
  return result.outputs[0]!.text();
}

let build = 0;
let script = '';
let error: string | null = null;
const clients = new Set<(data: string) => void>();

const status = () => JSON.stringify({ build, error });

async function rebuild(): Promise<void> {
  const started = performance.now();
  try {
    script = await bundle();
    error = null;
    build++;
    console.log(`[web] built in ${Math.round(performance.now() - started)}ms`);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
    console.error(`[web] build failed\n${error}`);
  }
  for (const send of clients) send(status());
}

await rebuild();
if (process.argv.includes('--build-only')) process.exit(error ? 1 : 0);

// ---------------------------------------------------------------- watch

let timer: ReturnType<typeof setTimeout> | undefined;
let building = false;

function scheduleRebuild(): void {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (building) return scheduleRebuild();
    building = true;
    await rebuild();
    building = false;
  }, 60);
}

const packages = ['animation', 'core', 'services', 'style', 'web'].map((name) => join(repo, 'packages', name, 'src'));
for (const dir of [join(app, 'src'), join(app, 'web'), ...packages]) {
  if (!existsSync(dir)) continue;
  watch(dir, { recursive: true }, (_event, file) => {
    if (file && /\.(tsx?|js|css|svg)$/.test(file) && !file.includes('.test.')) scheduleRebuild();
  });
}
watch(join(app, 'index.html'), scheduleRebuild);

// ---------------------------------------------------------------- serve

const FILES: Record<string, string> = {
  '/': 'index.html',
  '/preview.css': 'web/preview.css',
  '/wallpaper.svg': 'web/wallpaper.svg',
  '/live-reload.js': 'web/live-reload.js',
};
const HEADERS = { 'cache-control': 'no-store' };

function events(): Response {
  const encoder = new TextEncoder();
  let send: (data: string) => void;
  let ping: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(controller) {
      send = (data) => controller.enqueue(encoder.encode(`data: ${data}\n\n`));
      ping = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 20_000);
      clients.add(send);
      send(status());
    },
    cancel() {
      clients.delete(send);
      clearInterval(ping);
    },
  });
  return new Response(stream, { headers: { ...HEADERS, 'content-type': 'text/event-stream' } });
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.PORT ?? 4747),
  idleTimeout: 60,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/events') return events();
    if (pathname === '/app.js') {
      return new Response(script, { headers: { ...HEADERS, 'content-type': 'text/javascript; charset=utf-8' } });
    }
    const file = FILES[pathname];
    return file
      ? new Response(Bun.file(join(app, file)), { headers: HEADERS })
      : new Response('Not found', { status: 404 });
  },
});

console.log(`[web] React Shell preview: ${server.url}`);
