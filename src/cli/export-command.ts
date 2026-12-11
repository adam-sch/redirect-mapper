import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { InvalidArgumentError, Option } from 'commander';
import type { Command } from 'commander';
import { ExitCode } from '../errors.ts';
import { FORMATS, findFormat } from '../export/formats.ts';
import { loadExportRows } from '../export/load.ts';
import { REDIRECT_STATUSES, buildRedirects } from '../export/redirects.ts';
import type { RedirectStatus } from '../export/redirects.ts';
import type { Io } from '../io.ts';
import { createContext } from './options.ts';
import type { GlobalOptions } from './options.ts';

interface ExportCommandOptions extends GlobalOptions {
  readonly format: string;
  readonly out?: string;
  readonly status: RedirectStatus;
  readonly includeReview?: boolean;
  readonly origin?: string;
  readonly failOnWarning?: boolean;
}

function parseStatus(value: string): RedirectStatus {
  const status = REDIRECT_STATUSES.find((candidate) => String(candidate) === value.trim());
  if (status === undefined) {
    throw new InvalidArgumentError(`Use one of: ${REDIRECT_STATUSES.join(', ')}.`);
  }
  return status;
}

function parseOrigin(value: string): string {
  try {
    const url = new URL(value);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.pathname === '/') {
      return url.origin;
    }
  } catch {
    // Fall through.
  }
  throw new InvalidArgumentError('Expected an origin such as https://www.example.com.');
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

export function registerExportCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('export')
    .description('write the redirects of a mapping in a host format')
    .argument('<map>', 'map JSON from `map --json`, or map.csv (edited or not)')
    .addOption(
      new Option('-f, --format <format>', 'output format')
        .choices(FORMATS.map((format) => format.name))
        .makeOptionMandatory(),
    )
    .option('-o, --out <file>', 'write here instead of stdout')
    .option('--status <code>', 'redirect status: 301, 302, 307 or 308', parseStatus, 301)
    .option('--include-review', 'also export mappings flagged for review')
    .option(
      '--origin <url>',
      'production origin of the new site, used for absolute targets',
      parseOrigin,
    )
    .option('--fail-on-warning', 'exit with code 1 on any warning: conflicts, loops or host limits')
    .addHelpText(
      'after',
      `
Formats:
${FORMATS.map((format) => `  ${format.name.padEnd(11)} ${format.description}`).join('\n')}

Examples:
  $ redirect-mapper export map.json --format csv
  $ redirect-mapper export map.csv --format csv --out redirects.csv --include-review`,
    )
    .action(async (map: string, _options: unknown, command: Command) => {
      const options = command.optsWithGlobals<ExportCommandOptions>();
      const { logger } = createContext(io, options);
      const format = findFormat(options.format);
      if (!format) {
        command.error(`error: unknown format ${options.format}`, { exitCode: ExitCode.Usage });
        return;
      }

      const rows = await loadExportRows(map, io.cwd);
      const result = buildRedirects(rows, {
        status: options.status,
        includeReview: options.includeReview ?? false,
        origin: options.origin ?? null,
      });
      const output = format.render(result.redirects);
      const { warnings, notes, omitted } = format.check(result.redirects);
      if (options.out === undefined) {
        io.stdout.write(output);
      } else {
        await writeFile(path.resolve(io.cwd, options.out), output);
      }

      const skipped = [
        result.unchanged > 0 ? plural(result.unchanged, 'unchanged URL') : null,
        result.skippedForReview > 0
          ? `${plural(result.skippedForReview, 'mapping')} that need review (use --include-review)`
          : null,
        result.duplicates > 0 ? plural(result.duplicates, 'duplicate') : null,
      ].filter((part): part is string => part !== null);
      logger.info(
        `Exported ${plural(result.redirects.length - omitted, 'redirect')} as ${format.name}` +
          (options.out === undefined ? '' : ` to ${options.out}`) +
          (skipped.length > 0 ? `; skipped ${skipped.join(', ')}` : '') +
          '.',
      );
      if (result.flattened > 0) {
        logger.info(
          `Pointed ${plural(result.flattened, 'redirect')} past a chain to its final target.`,
        );
      }
      for (const conflict of result.conflicts) {
        logger.warn(
          `${conflict.from} is mapped twice: kept ${conflict.kept}, dropped ${conflict.dropped}`,
        );
      }
      for (const loop of result.loops) logger.warn(`${loop} is part of a redirect loop; left out`);

      for (const note of notes) logger.info(note);
      for (const warning of warnings) logger.warn(warning);
      const warned = warnings.length + result.conflicts.length + result.loops.length > 0;
      setExit(options.failOnWarning && warned ? ExitCode.Findings : ExitCode.Ok);
    });
}
