import { InvalidArgumentError } from 'commander';
import type { Command } from 'commander';
import { ExitCode } from '../errors.ts';
import type { Io } from '../io.ts';
import type { MapSummary } from '../map/match.ts';
import { runMap } from '../map/run.ts';
import { createContext, loadCommandConfig } from './options.ts';
import type { GlobalOptions } from './options.ts';

const MAP_FAIL_ON = ['unmapped', 'review'] as const;
type MapFailOn = (typeof MAP_FAIL_ON)[number];

interface MapCommandOptions extends GlobalOptions {
  readonly old: string;
  readonly new: string;
  readonly overrides?: string;
  readonly csv?: string;
  readonly unmapped?: string;
  readonly json?: string;
  readonly reviewThreshold?: number;
  readonly failOn?: MapFailOn[];
}

function parseFailOn(value: string): MapFailOn[] {
  const conditions = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const condition of conditions) {
    if (!(MAP_FAIL_ON as readonly string[]).includes(condition)) {
      throw new InvalidArgumentError(
        `Unknown condition "${condition}". Use: ${MAP_FAIL_ON.join(', ')}.`,
      );
    }
  }
  return conditions as MapFailOn[];
}

function parseThreshold(value: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) {
    throw new InvalidArgumentError('Expected a number between 0 and 1.');
  }
  return number;
}

function failOnCount(summary: MapSummary, condition: MapFailOn): number {
  return condition === 'unmapped' ? summary.unmapped : summary.needsReview;
}

export function registerMapCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('map')
    .description('map every old URL to a new one')
    .requiredOption('--old <file>', 'inventory of the old site (JSON or CSV)')
    .requiredOption('--new <file>', 'inventory of the new site (JSON or CSV)')
    .option(
      '--overrides <file>',
      'CSV of manual mappings (old and new columns) that win over matching',
    )
    .option('--csv <file>', 'write mappings here ("-" for stdout; default map.csv)')
    .option('--unmapped <file>', 'write unmapped URLs here ("-" for stdout; default unmapped.csv)')
    .option('--json <file>', 'write mappings and unmapped URLs as JSON ("-" for stdout)')
    .option(
      '--review-threshold <n>',
      'flag mappings below this confidence for review (default 0.8)',
      parseThreshold,
    )
    .option(
      '--fail-on <conditions>',
      'comma-separated conditions that make the command exit with code 1: unmapped, review',
      parseFailOn,
    )
    .addHelpText(
      'after',
      `
Examples:
  $ redirect-mapper map --old old.json --new new.json
  $ redirect-mapper map --old old.json --new new.json --overrides overrides.csv
  $ redirect-mapper map --old old.csv --new new.csv --json map.json --fail-on unmapped`,
    )
    .action(async (_options: unknown, command: Command) => {
      const options = command.optsWithGlobals<MapCommandOptions>();
      const { logger } = createContext(io, options);
      const { config, source } = await loadCommandConfig(io, options, {
        map: { reviewThreshold: options.reviewThreshold },
      });
      if (source) logger.debug(`Config file: ${source}`);

      const none =
        options.csv === undefined && options.unmapped === undefined && options.json === undefined;
      const result = await runMap({
        oldFile: options.old,
        newFile: options.new,
        overridesFile: options.overrides ?? null,
        config,
        csvPath: options.csv ?? (none ? 'map.csv' : null),
        unmappedPath: options.unmapped ?? (none ? 'unmapped.csv' : null),
        jsonPath: options.json ?? null,
        io,
        logger,
      });

      const { summary } = result;
      logger.info(
        `Mapped ${String(summary.mapped)} of ${String(summary.oldUrls)} old URLs ` +
          `(${String(summary.needsReview)} need review); ${String(summary.unmapped)} unmapped, ` +
          `${String(summary.withFallback)} of them with a suggested fallback.`,
      );
      const written = result.outputs.filter((label) => label !== 'stdout');
      if (written.length > 0) logger.info(`Wrote ${written.join(', ')}`);

      let failed = false;
      for (const condition of new Set(options.failOn ?? [])) {
        const count = failOnCount(summary, condition);
        if (count > 0) {
          logger.error(`--fail-on ${condition}: ${String(count)} found`);
          failed = true;
        }
      }
      setExit(failed ? ExitCode.Findings : ExitCode.Ok);
    });
}
