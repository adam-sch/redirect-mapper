import { InvalidArgumentError, Option } from 'commander';
import type { Command } from 'commander';
import { CliError, ExitCode } from '../errors.ts';
import type { RedirectStatus } from '../export/redirects.ts';
import type { Io } from '../io.ts';
import { loadVerifyCases } from '../verify/cases.ts';
import { describeSummary, runVerify, verifyCsv, verifyJson, writeOutput } from '../verify/run.ts';
import {
  createContext,
  loadCommandConfig,
  parseInteger,
  parseOrigin,
  parseStatus,
} from './options.ts';
import type { GlobalOptions } from './options.ts';

interface VerifyCommandOptions extends GlobalOptions {
  readonly redirects: string;
  readonly base: string;
  readonly origin?: string;
  readonly status: RedirectStatus;
  readonly includeReview?: boolean;
  readonly probeQuery?: boolean;
  readonly header: readonly string[];
  readonly csv?: string;
  readonly json?: string;
  readonly failOn: 'error' | 'warning';
  readonly concurrency?: number;
  readonly delay?: number;
  readonly timeout?: number;
  readonly retries?: number;
  readonly userAgent?: string;
}

/** Query parameter added by --probe-query. */
export const PROBE_QUERY = 'redirect_mapper_probe=1';

function parseHeader(value: string, previous: readonly string[]): string[] {
  if (!/^[!#$%&'*+.^`|~\w-]+\s*:/.test(value)) {
    throw new InvalidArgumentError('Expected "Name: value".');
  }
  return [...previous, value];
}

function headerRecord(values: readonly string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const value of values) {
    const index = value.indexOf(':');
    headers[value.slice(0, index).trim()] = value.slice(index + 1).trim();
  }
  return headers;
}

export function registerVerifyCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('verify')
    .description('request every old URL on a live or preview site and check where it ends up')
    .requiredOption(
      '-r, --redirects <file>',
      'map JSON or CSV from `map`, or CSV from `export --format csv`',
    )
    .requiredOption(
      '-b, --base <url>',
      'origin of the site to check, such as a preview URL',
      parseOrigin,
    )
    .option(
      '--origin <url>',
      'production origin of the new site; redirects to it count as on the site',
      parseOrigin,
    )
    .option('--status <code>', 'expected redirect status when the file has none', parseStatus, 301)
    .option('--include-review', 'also check mappings flagged for review')
    .option('--probe-query', `add ?${PROBE_QUERY} to URLs without a query to check it is kept`)
    .option(
      '-H, --header <header>',
      'extra request header, such as a preview bypass token (repeatable)',
      parseHeader,
      [],
    )
    .option('--csv <file>', 'write one row per URL here ("-" for stdout)')
    .option('--json <file>', 'write results and summary as JSON here ("-" for stdout)')
    .addOption(
      new Option('--fail-on <level>', 'exit with 1 when results at this level exist')
        .choices(['error', 'warning'])
        .default('error'),
    )
    .option('--concurrency <n>', 'maximum requests in flight', parseInteger)
    .option('--delay <ms>', 'minimum delay between requests to one host', parseInteger)
    .option('--timeout <ms>', 'request timeout', parseInteger)
    .option('--retries <n>', 'retries after errors, 429 and 5xx', parseInteger)
    .option('--user-agent <ua>', 'User-Agent header (default: redirect-mapper/<version>)')
    .addHelpText(
      'after',
      `
Examples:
  $ redirect-mapper verify --redirects map.json --base https://preview.example.com
  $ redirect-mapper verify -r redirects.csv -b https://staging.example.com --csv verify.csv
  $ redirect-mapper verify -r map.json -b "$PREVIEW_URL" --origin https://www.example.com \\
      -H "x-vercel-protection-bypass: $BYPASS_SECRET" --fail-on warning`,
    )
    .action(async (_options: unknown, command: Command) => {
      const options = command.optsWithGlobals<VerifyCommandOptions>();
      const { logger } = createContext(io, options);
      const { config, source } = await loadCommandConfig(io, options, {
        http: {
          concurrency: options.concurrency,
          delayMs: options.delay,
          timeoutMs: options.timeout,
          retries: options.retries,
          userAgent: options.userAgent,
        },
      });
      if (source) logger.debug(`Config file: ${source}`);

      const { cases, skippedForReview } = await loadVerifyCases(options.redirects, io.cwd, {
        status: options.status,
        includeReview: options.includeReview ?? false,
        origin: options.origin ?? null,
      });
      if (cases.length === 0) {
        throw new CliError(`No URLs to check in ${options.redirects}`, ExitCode.Usage);
      }
      logger.info(
        `Checking ${String(cases.length)} URLs on ${options.base}` +
          (skippedForReview > 0
            ? ` (left out ${String(skippedForReview)} mappings that need review; use --include-review)`
            : '') +
          '.',
      );

      const run = await runVerify({
        cases,
        base: options.base,
        origin: options.origin ?? null,
        headers: headerRecord(options.header),
        probeQuery: options.probeQuery ? PROBE_QUERY : null,
        config,
        logger,
      });

      const written: string[] = [];
      if (options.csv !== undefined) {
        written.push(await writeOutput(io, options.csv, verifyCsv(run.results)));
      }
      if (options.json !== undefined) {
        const inputs = { redirects: options.redirects, base: options.base };
        written.push(await writeOutput(io, options.json, verifyJson(run, inputs)));
      }
      const files = written.filter((label) => label !== 'stdout');
      if (files.length > 0) logger.info(`Wrote ${files.join(' and ')}`);
      for (const line of describeSummary(run.summary)) logger.info(line);

      const failed = run.results.filter((result) => result.findings.includes('request_failed'));
      if (failed.length === run.results.length) {
        throw new CliError(`Could not reach ${options.base}: ${failed[0]?.note ?? ''}`);
      }
      const failing =
        options.failOn === 'warning' ? run.summary.error + run.summary.warning : run.summary.error;
      setExit(failing > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
}
