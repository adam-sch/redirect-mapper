import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { ExitCode } from '../errors.ts';
import { FAIL_ON_HELP, evaluateFailOn, parseFailOn } from '../inventory/fail-on.ts';
import type { FailOnCondition } from '../inventory/fail-on.ts';
import type { Io } from '../io.ts';
import { analyzeInventory } from '../report/analyze.ts';
import { loadReportInput } from '../report/load.ts';
import type { ReportInput } from '../report/load.ts';
import { renderMapMarkdown } from '../report/map-markdown.ts';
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
    .description('write a Markdown summary of an inventory, a mapping, or both')
    .argument(
      '<files...>',
      'inventory JSON from `inventory --json` and/or map JSON from `map --json`',
    )
    .option('-o, --out <file>', 'write the report here instead of stdout')
    .option('--limit <n>', 'most rows shown per table', parseInteger, 50)
    .option('--fail-on <conditions>', `${FAIL_ON_HELP} (needs an inventory)`, parseFailOn)
    .addHelpText(
      'after',
      `
Examples:
  $ redirect-mapper report inventory.json > report.md
  $ redirect-mapper report map.json --out mapping.md
  $ redirect-mapper report old.json map.json --out report.md --fail-on 5xx,loop`,
    )
    .action(async (files: string[], _options: unknown, command: Command) => {
      const options = command.optsWithGlobals<ReportCommandOptions>();
      const { logger } = createContext(io, options);
      if (options.limit < 1) {
        command.error('error: --limit must be at least 1', { exitCode: ExitCode.Usage });
      }

      const inputs = await Promise.all(files.map((file) => loadReportInput(file, io.cwd)));
      const inventories = inputs.filter(
        (input): input is Extract<ReportInput, { kind: 'inventory' }> => input.kind === 'inventory',
      );
      const maps = inputs.filter(
        (input): input is Extract<ReportInput, { kind: 'map' }> => input.kind === 'map',
      );
      if (inventories.length > 1 || maps.length > 1) {
        command.error('error: pass at most one inventory and one map file', {
          exitCode: ExitCode.Usage,
        });
      }
      const [inventory] = inventories;
      const [map] = maps;
      if (options.failOn !== undefined && inventory === undefined) {
        command.error(
          'error: --fail-on needs an inventory file; use `map --fail-on` for mappings',
          {
            exitCode: ExitCode.Usage,
          },
        );
      }

      const analysis = inventory ? analyzeInventory(inventory.data) : null;
      const parts: string[] = [];
      if (analysis) parts.push(renderMarkdown(analysis, { limit: options.limit }));
      if (map) parts.push(renderMapMarkdown(map.data, { limit: options.limit }));
      const markdown = parts.join('\n');

      if (options.out === undefined) {
        io.stdout.write(markdown);
      } else {
        await writeFile(path.resolve(io.cwd, options.out), markdown);
        logger.info(`Wrote ${options.out}`);
      }

      const matches = analysis ? evaluateFailOn(analysis.summary, options.failOn ?? []) : [];
      for (const match of matches)
        logger.error(`--fail-on ${match.condition}: ${match.count} found`);
      setExit(matches.length > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
}
