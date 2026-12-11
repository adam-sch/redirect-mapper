import type { Config } from '../config/schema.ts';
import { CliError, ExitCode } from '../errors.ts';
import { HttpClient } from '../http/client.ts';
import type { Logger } from '../io.ts';
import { CsvWriter } from '../output/csv.ts';
import { JsonStreamWriter } from '../output/json.ts';
import { openSink } from '../output/sink.ts';
import type { OutputSink } from '../output/sink.ts';
import type { Io } from '../io.ts';
import { RobotsCache } from '../robots/robots.ts';
import type { RobotsInfo } from '../robots/robots.ts';
import { loadSitemaps } from '../sitemap/load.ts';
import type { SitemapInfo } from '../sitemap/load.ts';
import {
  compileNormalizeOptions,
  normalizeUrl,
  urlIdentity,
  withoutFragment,
} from '../url/normalize.ts';
import type { NormalizeOptions } from '../url/normalize.ts';
import { normalizeQuery } from '../url/query.ts';
import { TOOL_NAME, VERSION } from '../version.ts';
import { inspectUrl } from './inspect.ts';
import type { InspectContext, Inspection } from './inspect.ts';
import { CSV_COLUMNS, INVENTORY_FORMAT_VERSION, toCsvValues } from './record.ts';
import type { InventoryRecord, UrlSource } from './record.ts';
import { classifyInput, readUrlList } from './sources.ts';
import type { InputType } from './sources.ts';
import { SummaryBuilder, errorCount } from './summary.ts';
import type { InventorySummary } from './summary.ts';

export interface InventoryOptions {
  readonly inputs: readonly string[];
  readonly inputType: InputType;
  /** Base URL for paths in URL lists. */
  readonly base?: string | undefined;
  readonly config: Config;
  /** CSV output path, "-" for stdout, or null for none. */
  readonly csvPath: string | null;
  /** JSON output path, "-" for stdout, or null for none. */
  readonly jsonPath: string | null;
  readonly io: Io;
  readonly logger: Logger;
  /** Milliseconds since the epoch. Injected by tests for stable output. */
  readonly now?: () => number;
}

export interface InventoryResult {
  readonly summary: InventorySummary;
  /** Where the CSV and JSON were written. */
  readonly outputs: readonly string[];
  readonly sitemaps: readonly SitemapInfo[];
  readonly robots: readonly RobotsInfo[];
  readonly requests: number;
  readonly durationMs: number;
}

interface QueueItem {
  readonly url: string;
  readonly source: UrlSource;
  readonly depth: number;
  readonly foundOn: string | null;
  readonly lastmod: string | null;
}

function compilePatterns(patterns: readonly string[]): RegExp[] {
  return patterns.map((pattern) => new RegExp(pattern));
}

/** Removes tracking (or non-allowlisted) query parameters from a discovered link. */
function cleanLink(link: string, normalize: NormalizeOptions): string {
  const url = new URL(link);
  const query = normalizeQuery(url.search, { ...normalize.query, sort: false });
  url.search = query === '' ? '' : `?${query}`;
  url.hash = '';
  return url.href;
}

/**
 * Runs work for each item with at most `window` results pending, and hands
 * results to `emit` in input order. Output order therefore does not depend on
 * which request finishes first, and memory stays bounded.
 */
async function processInOrder<T, R>(
  items: readonly T[],
  window: number,
  work: (item: T) => Promise<R>,
  emit: (item: T, result: R) => Promise<void>,
): Promise<void> {
  const pending: { item: T; promise: Promise<R> }[] = [];
  for (const item of items) {
    const promise = work(item);
    // Rejections are handled when the promise is awaited below; this only
    // stops Node from reporting them as unhandled while they wait in line.
    promise.catch(() => undefined);
    pending.push({ item, promise });
    if (pending.length >= window) {
      const head = pending.shift();
      if (head) await emit(head.item, await head.promise);
    }
  }
  for (const head of pending) await emit(head.item, await head.promise);
}

/**
 * Builds a URL inventory: reads the inputs (sitemaps, site, URL lists),
 * optionally follows internal links level by level, requests every URL
 * politely, and streams one record per URL to CSV and JSON.
 */
export async function runInventory(options: InventoryOptions): Promise<InventoryResult> {
  const { config, logger } = options;
  const now = options.now ?? Date.now;
  const startedAt = now();
  const normalize = compileNormalizeOptions(config.normalize);
  const client = new HttpClient(config.http, logger);
  const respectRobots = config.inventory.robots === 'respect';
  const robots = new RobotsCache(
    client,
    {
      respect: respectRobots,
      respectCrawlDelay: config.inventory.respectCrawlDelay,
      userAgent: config.http.userAgent,
    },
    logger,
  );
  const include = compilePatterns(config.inventory.include);
  const exclude = compilePatterns(config.inventory.exclude);

  // 1. Inputs.
  const sitemapInputs: string[] = [];
  const level0: QueueItem[] = [];
  const seeds: QueueItem[] = [];
  const siteHosts = new Set<string>(
    config.inventory.allowedHosts.map((host) => new URL(`http://${host}`).host),
  );

  for (const input of options.inputs) {
    const classified = classifyInput(input, options.inputType);
    if (classified.kind === 'sitemap') {
      sitemapInputs.push(classified.location);
    } else if (classified.kind === 'list') {
      const list = await readUrlList(classified.location, options.base);
      if (list.invalid.length > 0) {
        const hint = options.base === undefined ? ' (use --base to resolve paths)' : '';
        logger.warn(
          `${classified.location}: skipped ${list.invalid.length} entries that are not URLs${hint}`,
        );
      }
      for (const url of list.urls) {
        level0.push({ url, source: 'list', depth: 0, foundOn: classified.location, lastmod: null });
      }
    } else {
      const origin = new URL(classified.location).origin;
      const info = await robots.info(origin);
      const discovered = info.sitemaps.length > 0 ? info.sitemaps : [`${origin}/sitemap.xml`];
      logger.info(`Sitemaps for ${origin}: ${discovered.join(', ')}`);
      sitemapInputs.push(...discovered);
      seeds.push({
        url: withoutFragment(classified.location),
        source: 'seed',
        depth: 0,
        foundOn: null,
        lastmod: null,
      });
    }
  }

  const loaded =
    sitemapInputs.length > 0
      ? await loadSitemaps(sitemapInputs, client, logger)
      : { sitemaps: [], urls: [] };
  const sitemapKeys = new Set<string>();
  const sitemapItems: QueueItem[] = loaded.urls.map((entry) => {
    const url = withoutFragment(entry.loc);
    sitemapKeys.add(urlIdentity(url));
    return { url, source: 'sitemap', depth: 0, foundOn: entry.sitemap, lastmod: entry.lastmod };
  });

  // 2. The first level, de-duplicated, filtered and capped.
  const seen = new Set<string>();
  let capped = false;
  const accept = (url: string): boolean => {
    const key = urlIdentity(url);
    if (seen.has(key)) return false;
    const { pathname, search } = new URL(url);
    const target = `${pathname}${search}`;
    if (include.length > 0 && !include.some((pattern) => pattern.test(target))) return false;
    if (exclude.some((pattern) => pattern.test(target))) return false;
    if (seen.size >= config.inventory.maxUrls) {
      if (!capped)
        logger.warn(
          `Reached inventory.maxUrls (${config.inventory.maxUrls}); not adding more URLs.`,
        );
      capped = true;
      return false;
    }
    seen.add(key);
    return true;
  };

  const firstLevel = [...sitemapItems, ...level0, ...seeds].filter((item) => accept(item.url));
  for (const item of firstLevel) siteHosts.add(new URL(item.url).host);
  if (firstLevel.length === 0) {
    throw new CliError('No URLs found in the inputs.', ExitCode.Failure);
  }

  // 3. Fetch level by level, so link discovery (and the output order) is deterministic.
  async function crawl(state: {
    level: QueueItem[];
    csv: CsvWriter | null;
    json: JsonStreamWriter<InventoryRecord> | null;
  }): Promise<Omit<InventoryResult, 'outputs'>> {
    const { csv, json } = state;
    let level = state.level;
    const summary = new SummaryBuilder();
    const context: InspectContext = {
      client,
      robots,
      siteHosts,
      maxRedirects: config.http.maxRedirects,
      maxBodyBytes: config.http.maxBodyBytes,
      now,
    };
    const window = Math.max(64, config.http.concurrency * 32);
    const crawlDepth = config.inventory.crawlDepth;
    let done = 0;
    let lastProgress = Date.now();

    for (let depth = 0; level.length > 0; depth++) {
      const next: QueueItem[] = [];
      const levelSize = level.length;
      if (depth > 0) logger.info(`Following links: ${levelSize} new URLs at depth ${depth}`);
      else logger.info(`Inventorying ${levelSize} URLs`);

      await processInOrder(
        level,
        window,
        (item) => inspectUrl(context, item.url, depth < crawlDepth),
        async (item, inspection: Inspection) => {
          const record = toRecord(item, inspection, sitemapKeys, normalize);
          summary.add(record);
          if (csv) await csv.write(toCsvValues(record));
          if (json) await json.write(record);

          if (depth < crawlDepth && inspection.followLinks && inspection.page) {
            for (const link of inspection.page.links) {
              const url = cleanLink(link, normalize);
              if (!siteHosts.has(new URL(url).host) || !accept(url)) continue;
              next.push({
                url,
                source: 'crawl',
                depth: depth + 1,
                foundOn: item.url,
                lastmod: null,
              });
            }
          }

          done++;
          if (Date.now() - lastProgress > 5000 || done % 1000 === 0) {
            lastProgress = Date.now();
            logger.info(`  ${done} URLs done`);
          }
        },
      );
      level = next;
    }

    // Finish.
    const finishedAt = now();
    const robotsInfo = await robots.all();
    const built = summary.build(loaded.sitemaps);
    if (json) {
      await json.finish({
        finishedAt: new Date(finishedAt).toISOString(),
        durationMs: Math.round(finishedAt - startedAt),
        robots: robotsInfo,
        summary: built,
      });
    }
    logger.info(
      `Done: ${built.total} URLs, ${built.outcomes.ok} ok, ${built.redirected} redirected, ` +
        `${built.outcomes.client_error} 4xx, ${built.outcomes.server_error} 5xx, ${errorCount(built)} errors, ` +
        `${built.outcomes.robots_disallowed} disallowed by robots.txt (${client.requestCount} requests).`,
    );
    return {
      summary: built,
      sitemaps: loaded.sitemaps,
      robots: robotsInfo,
      requests: client.requestCount,
      durationMs: Math.round(finishedAt - startedAt),
    };
  }

  // 4. Outputs. Opened only now, so a failed input leaves no empty files behind.
  const sinks: OutputSink[] = [];
  try {
    const csvSink = options.csvPath === null ? null : await openSink(options.csvPath, options.io);
    if (csvSink) sinks.push(csvSink);
    const jsonSink =
      options.jsonPath === null ? null : await openSink(options.jsonPath, options.io);
    if (jsonSink) sinks.push(jsonSink);
    const csv = csvSink ? new CsvWriter(csvSink.stream, CSV_COLUMNS) : null;
    const json = jsonSink
      ? new JsonStreamWriter<InventoryRecord>(
          jsonSink.stream,
          {
            tool: TOOL_NAME,
            version: VERSION,
            kind: 'inventory',
            formatVersion: INVENTORY_FORMAT_VERSION,
            inputs: options.inputs,
            startedAt: new Date(startedAt).toISOString(),
            // Only the sections that shape an inventory, so the file does not
            // change when settings for other commands do.
            config: { http: config.http, inventory: config.inventory, normalize: config.normalize },
            sitemaps: loaded.sitemaps,
          },
          'urls',
        )
      : null;
    const result = await crawl({ level: firstLevel, csv, json });
    return { ...result, outputs: sinks.map((sink) => sink.label) };
  } finally {
    await Promise.all(sinks.map((sink) => sink.close()));
  }
}

function toRecord(
  item: QueueItem,
  inspection: Inspection,
  sitemapKeys: ReadonlySet<string>,
  normalize: NormalizeOptions,
): InventoryRecord {
  const page = inspection.page;
  return {
    url: item.url,
    normalizedUrl: normalizeUrl(item.url, normalize),
    source: item.source,
    inSitemap: sitemapKeys.has(urlIdentity(item.url)),
    depth: item.depth,
    foundOn: item.foundOn,
    lastmod: item.lastmod,
    outcome: inspection.outcome,
    status: inspection.status,
    finalUrl: inspection.finalUrl,
    finalStatus: inspection.finalStatus,
    redirects: inspection.redirects,
    contentType: inspection.contentType,
    title: page?.title ?? null,
    h1: page?.h1 ?? null,
    h1Count: page ? page.h1Count : null,
    canonical: page?.canonical ?? null,
    metaRobots: page?.metaRobots ?? null,
    xRobotsTag: inspection.xRobotsTag,
    noindex: inspection.noindex,
    responseMs: inspection.responseMs,
    error: inspection.error,
  };
}
