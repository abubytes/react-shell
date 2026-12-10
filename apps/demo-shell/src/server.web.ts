#!/usr/bin/env bun
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const entryWeb = resolve(here, 'entry.web.tsx');

const buildOnly = process.argv.includes('--build-only');
const port = Number(process.env.PORT ?? 3456);

const HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>React Shell · Web Preview</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&display=swap"
      rel="stylesheet"
    />
    <style>
      html, body, #root {
        margin: 0;
        width: 100%;
        min-height: 100vh;
        background: #05070f;
        color: #e2e8f0;
        font-family: "IBM Plex Sans", system-ui, sans-serif;
      }
      #root {
        display: flex;
        align-items: stretch;
        justify-content: center;
        padding: 24px 16px 32px;
        box-sizing: border-box;
      }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`;

async function buildBrowserBundle(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [entryWeb],
    target: 'browser',
    format: 'esm',
    sourcemap: 'inline',
    packages: 'bundle',
    plugins: [
      {
        name: 'react-shell-browser-platform',
        setup(build) {
          build.onResolve({ filter: /^@react-shell\/native$/ }, () => ({
            path: '@react-shell/native',
            namespace: 'react-shell-stub',
          }));

          build.onResolve({ filter: /^bun:ffi$/ }, () => ({
            path: 'bun:ffi',
            namespace: 'react-shell-stub',
          }));

          build.onLoad({ filter: /.*/, namespace: 'react-shell-stub' }, () => ({
            contents: 'export default {};\nexport const nativeStub = true;\n',
            loader: 'js',
          }));
        },
      },
    ],
  });

  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    throw new Error('Browser bundle failed');
  }

  const output = result.outputs[0];
  if (!output) throw new Error('Browser bundle produced no output');
  return output.text();
}

let appJs = await buildBrowserBundle();

if (buildOnly) {
  console.log('Browser bundle OK');
  process.exit(0);
}

Bun.serve({
  port,
  async fetch(request) {
    const { pathname } = new URL(request.url);

    if (pathname === '/health') {
      return Response.json({ ok: true });
    }

    if (pathname === '/app.js') {
      return new Response(appJs, {
        headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }

    if (pathname === '/' || pathname === '/index.html') {
      return new Response(HTML, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    return new Response('Not Found', { status: 404 });
  },
});

console.log(`React Shell web preview listening on http://localhost:${port}`);

if (import.meta.hot) {
  import.meta.hot.accept();
}