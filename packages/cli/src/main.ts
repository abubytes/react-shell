#!/usr/bin/env bun
import { helpText, parseCommand, UsageError, type ParsedCommand } from './args.ts';
import { REPO_ROOT } from './env.ts';
import { exitCodeFor } from './process.ts';

async function run(parsed: ParsedCommand): Promise<number> {
  switch (parsed.command) {
    case 'help':
      console.log(helpText(parsed.topic));
      return 0;
    case 'dev':
      return (await import('./commands/dev.ts')).dev(parsed);
    case 'web':
      return (await import('./commands/web.ts')).web(parsed);
    case 'screenshot':
      return (await import('./commands/screenshot.ts')).screenshot(parsed);
    case 'notify':
      return (await import('./commands/notify.ts')).notify(parsed);
    case 'doctor':
      return (await import('./commands/doctor.ts')).doctor(parsed);
    case 'bench':
      return Bun.spawn([process.execPath, 'run', 'packages/perf/src/bench.ts', ...parsed.passthrough], {
        cwd: REPO_ROOT,
        stdio: ['inherit', 'inherit', 'inherit'],
      }).exited;
  }
}

try {
  const code = await run(parseCommand(process.argv.slice(2)));
  process.exit(exitCodeFor(code));
} catch (error) {
  console.error(`react-shell: ${error instanceof Error ? error.message : error}`);
  process.exit(error instanceof UsageError ? 2 : 1);
}
