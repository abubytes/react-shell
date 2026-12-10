import { oneOf, UsageError, type ParsedCommand } from '../args.ts';
import { currentOrHeadlessEnv, headlessEnv, resolveEntry } from '../env.ts';
import { exitOnSignals, ShellProcess, watchRoots } from '../process.ts';
import { watchSources } from '../watch.ts';

/** Bundles without writing, to catch syntax errors before the running shell is replaced. */
async function buildErrors(entry: string): Promise<string[]> {
  const result = await Bun.build({ entrypoints: [entry], target: 'bun', packages: 'external', throw: false });
  return result.success ? [] : result.logs.map(String);
}

export async function dev({ positionals, values, passthrough }: ParsedCommand): Promise<number> {
  const reload = oneOf('reload', values.reload, ['hot', 'restart', 'off']);
  const entry = resolveEntry(positionals[0]!);
  if (!entry) throw new UsageError(`no such file: ${positionals[0]}`);

  const headless = values.headless ? headlessEnv() : null;
  const target = values.headless ? headless && { env: headless, kind: 'headless' } : currentOrHeadlessEnv();
  if (!target) throw new Error('no Wayland compositor found (see `react-shell doctor`)');
  console.log(`[dev] ${entry} on ${target.kind} compositor ${target.env.WAYLAND_DISPLAY}, reload: ${reload}`);

  // `hot`: bun re-evaluates changed modules and renderShell swaps the tree, keeping the surfaces.
  const bunArgs = reload === 'hot' ? ['--hot', '--no-clear-screen'] : [];
  const start = () => new ShellProcess(entry, { env: target.env, args: passthrough, bunArgs, output: 'inherit' });

  exitOnSignals();
  let shell = start();
  if (reload !== 'restart') return (await shell.exited) ?? 1;

  let queue: Promise<void> = Promise.resolve();
  watchSources(watchRoots(entry), (file) => {
    queue = queue.then(async () => {
      const errors = await buildErrors(entry);
      if (errors.length) {
        console.error(`[dev] ${file} changed, but the build failed; keeping the running shell\n${errors.join('\n')}`);
        return;
      }
      console.log(`[dev] ${file} changed, restarting`);
      await shell.kill();
      shell = start();
      report(shell);
    });
  });

  function report(current: ShellProcess): void {
    void current.exited.then((code) => {
      if (current === shell && code) console.error(`[dev] shell exited with code ${code}; waiting for changes`);
    });
  }
  report(shell);
  return new Promise<never>(() => {}); // until a signal
}
