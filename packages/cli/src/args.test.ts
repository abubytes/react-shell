import { describe, expect, test } from 'bun:test';
import { COMMANDS, helpText, integer, oneOf, parseCommand, UsageError } from './args.ts';

describe('parseCommand', () => {
  test('defaults to help', () => {
    for (const argv of [[], ['help'], ['--help'], ['-h']]) expect(parseCommand(argv).command).toBe('help');
    expect(parseCommand(['help', 'dev']).topic).toBe('dev');
    expect(parseCommand(['dev', '--help']).topic).toBe('dev');
  });

  test('rejects unknown commands, including Object.prototype names', () => {
    expect(() => parseCommand(['deploy'])).toThrow(UsageError);
    expect(() => parseCommand(['constructor'])).toThrow(UsageError);
  });

  test('dev: options may follow the entry, and -- forwards the rest', () => {
    const parsed = parseCommand(['dev', 'shell.tsx', '--headless', '--', '--open-launcher', '--query', 'x']);
    expect(parsed).toMatchObject({ command: 'dev', positionals: ['shell.tsx'], passthrough: ['--open-launcher', '--query', 'x'] });
    expect(parsed.values).toMatchObject({ headless: true, reload: 'hot' });
  });

  test('an entry flag without -- is an error rather than silently dropped', () => {
    expect(() => parseCommand(['dev', 'shell.tsx', '--open-launcher'])).toThrow(UsageError);
  });

  test('screenshot: needs both paths', () => {
    expect(() => parseCommand(['screenshot', 'shell.tsx'])).toThrow(/usage: react-shell screenshot/);
    expect(parseCommand(['screenshot', 'a.tsx', 'b.png', '--settle=0']).values).toMatchObject({ settle: '0', timeout: '15000' });
  });

  test('notify: repeated actions, and -- before text that looks like a flag', () => {
    expect(parseCommand(['notify', 'Hi', '--action', 'a=A', '--action', 'b=B']).values.action).toEqual(['a=A', 'b=B']);
    expect(parseCommand(['notify', '--', '-5 degrees', 'cold']).positionals).toEqual(['-5 degrees', 'cold']);
    expect(() => parseCommand(['notify', 'a', 'b', 'c'])).toThrow(/unexpected argument "c"/);
  });

  test('bench forwards everything', () => {
    expect(parseCommand(['bench', '--json', 'x.json', '--help']).passthrough).toEqual(['--json', 'x.json', '--help']);
  });
});

test('integer and oneOf validate', () => {
  expect(integer('port', '80', 0, 65535)).toBe(80);
  for (const bad of ['', ' ', 'x', '1.5', '-1', '70000', undefined]) expect(() => integer('port', bad, 0, 65535)).toThrow(UsageError);
  expect(oneOf('urgency', 'low', ['low', 'normal'])).toBe('low');
  expect(() => oneOf('urgency', 'LOW', ['low', 'normal'])).toThrow(/low, normal/);
});

test('help lists every command', () => {
  for (const name of Object.keys(COMMANDS)) expect(helpText()).toContain(name);
});
