import { parseArgs, type ParseArgsConfig } from 'node:util';

export class UsageError extends Error {}

type Options = NonNullable<ParseArgsConfig['options']>;

interface CommandSpec {
  usage: string;
  summary: string;
  options: Options;
  positionals: { min: number; max: number };
  /** Whether arguments after `--` are handed to the shell entry. */
  passthrough?: boolean;
  /** Every argument is forwarded untouched. */
  raw?: boolean;
}

export const COMMANDS = {
  dev: {
    usage: 'dev <entry> [--headless] [--reload hot|restart|off] [-- entry args]',
    summary: 'Run a shell natively, reloading it when sources change',
    options: { headless: { type: 'boolean' }, reload: { type: 'string', default: 'hot' } },
    positionals: { min: 1, max: 1 },
    passthrough: true,
  },
  web: {
    usage: 'web <entry> [--port 3456] [--host 127.0.0.1] [--build-only]',
    summary: 'Preview a shell in the browser',
    options: {
      port: { type: 'string', default: '3456' },
      host: { type: 'string', default: '127.0.0.1' },
      'build-only': { type: 'boolean' },
    },
    positionals: { min: 1, max: 1 },
  },
  screenshot: {
    usage: 'screenshot <entry> <out.png> [--surfaces 1] [--settle ms] [--timeout ms] [-- entry args]',
    summary: 'Run a shell on the headless compositor, capture the output, exit',
    options: {
      surfaces: { type: 'string', default: '1' },
      settle: { type: 'string', default: '1000' },
      timeout: { type: 'string', default: '15000' },
    },
    positionals: { min: 2, max: 2 },
    passthrough: true,
  },
  notify: {
    usage:
      'notify <summary> [body] [--app name] [--urgency low|normal|critical] [--timeout ms] [--icon name] [--progress 0-100] [--action key=label]... [--socket path]',
    summary: 'Send a test notification to a running shell',
    options: {
      app: { type: 'string', default: 'react-shell' },
      urgency: { type: 'string', default: 'normal' },
      timeout: { type: 'string' },
      icon: { type: 'string' },
      progress: { type: 'string' },
      action: { type: 'string', multiple: true },
      socket: { type: 'string' },
    },
    positionals: { min: 1, max: 2 },
  },
  doctor: {
    usage: 'doctor [--json]',
    summary: 'Check that this machine can build and run shells',
    options: { json: { type: 'boolean' } },
    positionals: { min: 0, max: 0 },
  },
  bench: {
    usage: 'bench [packages/perf args]',
    summary: 'Run the benchmark suite',
    options: {},
    positionals: { min: 0, max: Infinity },
    raw: true,
  },
} satisfies Record<string, CommandSpec>;

export type CommandName = keyof typeof COMMANDS;

export interface ParsedCommand {
  command: CommandName | 'help';
  /** For `help`: the command to describe, if one was named. */
  topic?: CommandName;
  positionals: string[];
  values: Record<string, string | boolean | string[] | undefined>;
  passthrough: string[];
}

const isCommand = (name: string | undefined): name is CommandName => name !== undefined && Object.hasOwn(COMMANDS, name);

/** @throws UsageError */
export function parseCommand(argv: readonly string[]): ParsedCommand {
  const [name, ...rest] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
    return { command: 'help', topic: isCommand(rest[0]) ? rest[0] : undefined, positionals: [], values: {}, passthrough: [] };
  }
  if (!isCommand(name)) throw new UsageError(`unknown command "${name}"`);

  const spec: CommandSpec = COMMANDS[name];
  if (spec.raw) return { command: name, positionals: [], values: {}, passthrough: rest };

  // Where `--` has no special meaning it still ends option parsing, as usual.
  const split = spec.passthrough ? rest.indexOf('--') : -1;
  const own = split < 0 ? rest : rest.slice(0, split);
  const passthrough = split < 0 ? [] : rest.slice(split + 1);

  let parsed;
  try {
    parsed = parseArgs({
      args: own,
      options: { ...spec.options, help: { type: 'boolean', short: 'h' } },
      allowPositionals: true,
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  if (parsed.values.help) return { command: 'help', topic: name, positionals: [], values: {}, passthrough: [] };

  const { min, max } = spec.positionals;
  const count = parsed.positionals.length;
  if (count < min) throw new UsageError(`missing argument\nusage: react-shell ${spec.usage}`);
  if (count > max) {
    throw new UsageError(`unexpected argument "${parsed.positionals[max]}"\nusage: react-shell ${spec.usage}`);
  }
  return {
    command: name,
    positionals: parsed.positionals,
    values: parsed.values as ParsedCommand['values'],
    passthrough,
  };
}

/** @throws UsageError unless `value` is an integer within the bounds. */
export function integer(name: string, value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(value);
  if (typeof value !== 'string' || value.trim() === '' || !Number.isInteger(n) || n < min || n > max) {
    throw new UsageError(`--${name} must be an integer ${max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `from ${min} to ${max}`}`);
  }
  return n;
}

/** @throws UsageError unless `value` is one of `choices`. */
export function oneOf<T extends string>(name: string, value: unknown, choices: readonly T[]): T {
  if (!choices.includes(value as T)) throw new UsageError(`--${name} must be one of: ${choices.join(', ')}`);
  return value as T;
}

export function helpText(topic?: CommandName): string {
  if (topic) return `${COMMANDS[topic].summary}\n\nusage: react-shell ${COMMANDS[topic].usage}`;
  const lines = Object.entries(COMMANDS).map(([name, spec]) => `  ${name.padEnd(12)}${spec.summary}`);
  return `usage: react-shell <command>\n\n${lines.join('\n')}\n\nreact-shell help <command> for details.`;
}
