import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { ExitCode } from '../errors.ts';
import { FAIL_ON_HELP, evaluateFailOn, parseFailOn } from '../inventory/fail-on.ts';
import type { FailOnCondition } from '../inventory/fail-on.ts';
import type { Io } from '../io.ts';
import { analyzeInventory } from '../report/analyze.ts';
import { loadInventoryFile } from '../report/load.ts';
import { renderMarkdown } from '../report/markdown.ts';
import { createContext, parseInteger } from './options.ts';
import type { GlobalOptions } from './options.ts';

interface ReportCommandOptions extends GlobalOptions {
  readonly out?: string;
  readonly limit: number;
  readonly failOn?: FailOnCondition[];
}

export function registerReportCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('report')
    .description('write a Markdown summary of an inventory')
    .argument('<inventory>', 'inventory JSON file written by `inventory --json`')
    .option('-o, --out <file>', 'write the report here instead of stdout')
    .option('--limit <n>', 'most rows shown per table', parseInteger, 50)
    .option('--fail-on <conditions>', FAIL_ON_HELP, parseFailOn)
    .addHelpText(
      'after',
      `
Examples:
  $ redirect-mapper report inventory.json > report.md
  $ redirect-mapper report inventory.json --out report.md --fail-on 5xx,loop`,
    )
    .action(async (inventory: string, _options: unknown, command: Command) => {
      const options = command.optsWithGlobals<ReportCommandOptions>();
      const { logger } = createContext(io, options);
      if (options.limit < 1) {
        command.error('error: --limit must be at least 1', { exitCode: ExitCode.Usage });
      }

      const file = await loadInventoryFile(inventory, io.cwd);
      const analysis = analyzeInventory(file);
      const markdown = renderMarkdown(analysis, { limit: options.limit });
      if (options.out === undefined) {
        io.stdout.write(markdown);
      } else {
        await writeFile(path.resolve(io.cwd, options.out), markdown);
        logger.info(`Wrote ${options.out}`);
      }

      const matches = evaluateFailOn(analysis.summary, options.failOn ?? []);
      for (const match of matches)
        logger.error(`--fail-on ${match.condition}: ${match.count} found`);
      setExit(matches.length > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
}
