import { resolve } from 'node:path';
import { integer, UsageError, type ParsedCommand } from '../args.ts';
import { headlessEnv, resolveEntry } from '../env.ts';
import { Hyprland } from '../hyprland.ts';
import { captureScreenshot, exitOnSignals, ShellProcess, sleep, waitForLayers } from '../process.ts';

export async function screenshot({ positionals, values, passthrough }: ParsedCommand): Promise<number> {
  const count = integer('surfaces', values.surfaces, 1);
  const settle = integer('settle', values.settle);
  const timeout = integer('timeout', values.timeout, 1);
  const entry = resolveEntry(positionals[0]!);
  if (!entry) throw new UsageError(`no such file: ${positionals[0]}`);
  const out = resolve(positionals[1]!);
  const env = headlessEnv();
  if (!env) throw new Error('no headless Hyprland running (systemctl --user start headless-hyprland.service)');

  // Nobody's real notifications belong in a screenshot.
  delete env.REACT_SHELL_DBUS_NOTIFICATIONS;

  exitOnSignals();
  const shell = new ShellProcess(entry, { env, args: passthrough });
  try {
    const layers = await waitForLayers(new Hyprland(env), shell, (own) => own.length >= count, timeout);
    await sleep(settle); // let open animations finish
    if (!shell.running) throw new Error(`${entry} exited before the screenshot\n${shell.tail()}`);
    await captureScreenshot(env, out);
    for (const { namespace, level, x, y, width, height } of layers) {
      console.log(`${namespace}  ${level}  ${width}x${height}+${x}+${y}`);
    }
    console.log(out);
    return 0;
  } finally {
    await shell.kill();
  }
}
