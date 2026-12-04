import { Option } from 'commander';
import type { Command } from 'commander';
import { ExitCode } from '../errors.ts';
import { FAIL_ON_HELP, evaluateFailOn, parseFailOn } from '../inventory/fail-on.ts';
import type { FailOnCondition } from '../inventory/fail-on.ts';
import { runInventory } from '../inventory/run.ts';
import { INPUT_TYPES } from '../inventory/sources.ts';
import type { InputType } from '../inventory/sources.ts';
import type { Io } from '../io.ts';
import { createContext, loadCommandConfig, parseInteger } from './options.ts';
import type { GlobalOptions } from './options.ts';

interface InventoryCommandOptions extends GlobalOptions {
  readonly type: InputType;
  readonly base?: string;
  readonly csv?: string;
  readonly json?: string;
  readonly crawlDepth?: number;
  readonly concurrency?: number;
  readonly delay?: number;
  readonly timeout?: number;
  readonly retries?: number;
  readonly userAgent?: string;
  readonly ignoreRobots?: boolean;
  readonly maxUrls?: number;
  readonly include?: string[];
  readonly exclude?: string[];
  readonly failOn?: FailOnCondition[];
}

function collect(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

export function registerInventoryCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('inventory')
    .description('list every URL of a site with its status, redirects and SEO fields')
    .argument('<inputs...>', 'sitemap URLs or files, site URLs, or URL list files (.txt or .csv)')
    .addOption(
      new Option('--type <type>', 'how to read the inputs').choices(INPUT_TYPES).default('auto'),
    )
    .option('--base <url>', 'resolve paths in URL lists against this origin')
    .option('--csv <file>', 'write CSV here ("-" for stdout; default inventory.csv)')
    .option('--json <file>', 'write JSON here ("-" for stdout; default inventory.json)')
    .option('-d, --crawl-depth <n>', 'follow internal links this many levels deep', parseInteger)
    .option('--concurrency <n>', 'maximum requests in flight', parseInteger)
    .option('--delay <ms>', 'minimum delay between requests to one host', parseInteger)
    .option('--timeout <ms>', 'request timeout', parseInteger)
    .option('--retries <n>', 'retries after errors, 429 and 5xx', parseInteger)
    .option('--user-agent <ua>', 'User-Agent header (default: redirect-mapper/<version>)')
    .option('--ignore-robots', 'do not apply robots.txt rules (only for sites you control)')
    .option('--max-urls <n>', 'stop adding URLs after this many', parseInteger)
    .option('--include <regex>', 'only keep URLs whose path matches (repeatable)', collect)
    .option('--exclude <regex>', 'skip URLs whose path matches (repeatable)', collect)
    .option('--fail-on <conditions>', FAIL_ON_HELP, parseFailOn)
    .addHelpText(
      'after',
      `
Examples:
  $ redirect-mapper inventory https://www.example.com/sitemap.xml
  $ redirect-mapper inventory https://www.example.com/ --crawl-depth 2
  $ redirect-mapper inventory top-pages.csv --base https://www.example.com --csv old.csv
  $ redirect-mapper inventory sitemap.xml --fail-on 5xx,loop --json -`,
    )
    .action(async (inputs: string[], _options: unknown, command: Command) => {
      const options = command.optsWithGlobals<InventoryCommandOptions>();
      const { logger } = createContext(io, options);
      const { config, source } = await loadCommandConfig(io, options, {
        http: {
          concurrency: options.concurrency,
          delayMs: options.delay,
          timeoutMs: options.timeout,
          retries: options.retries,
          userAgent: options.userAgent,
        },
        inventory: {
          crawlDepth: options.crawlDepth,
          maxUrls: options.maxUrls,
          include: options.include,
          exclude: options.exclude,
          robots: options.ignoreRobots ? 'ignore' : undefined,
        },
      });
      if (source) logger.debug(`Config file: ${source}`);

      const neither = options.csv === undefined && options.json === undefined;
      const csvPath = options.csv ?? (neither ? 'inventory.csv' : null);
      const jsonPath = options.json ?? (neither ? 'inventory.json' : null);

      const result = await runInventory({
        inputs,
        inputType: options.type,
        base: options.base,
        config,
        csvPath,
        jsonPath,
        io,
        logger,
      });
      const written = result.outputs.filter((label) => label !== 'stdout');
      if (written.length > 0) logger.info(`Wrote ${written.join(' and ')}`);

      const matches = evaluateFailOn(result.summary, options.failOn ?? []);
      for (const match of matches)
        logger.error(`--fail-on ${match.condition}: ${match.count} found`);
      setExit(matches.length > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
}
