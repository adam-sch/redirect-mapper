import robotsParser from 'robots-parser';
import { ACCEPT_TEXT, FetchError } from '../http/client.ts';
import type { HttpClient } from '../http/client.ts';
import { readBody } from '../http/body.ts';
import type { Logger } from '../io.ts';

/** robots.txt files larger than this are cut off (RFC 9309 asks for at least 500 KiB). */
const MAX_ROBOTS_BYTES = 512 * 1024;
const MAX_ROBOTS_REDIRECTS = 5;

export type RobotsOutcome = 'parsed' | 'missing' | 'unreachable';

export interface RobotsInfo {
  readonly origin: string;
  readonly url: string;
  readonly status: number | null;
  /**
   * parsed: rules apply. missing: 4xx or too many redirects, everything
   * allowed. unreachable: 5xx, 429 or network error, everything disallowed
   * (RFC 9309).
   */
  readonly outcome: RobotsOutcome;
  readonly crawlDelaySeconds: number | null;
  readonly sitemaps: readonly string[];
  readonly error: string | null;
  /** False when robots.txt was read (for its Sitemap lines) but its rules were ignored. */
  readonly respected: boolean;
}

interface RobotsEntry {
  readonly info: RobotsInfo;
  readonly isAllowed: (url: string) => boolean;
}

export interface RobotsOptions {
  readonly respect: boolean;
  readonly respectCrawlDelay: boolean;
  readonly userAgent: string;
}

/**
 * Loads robots.txt once per origin and answers whether a URL may be fetched.
 * Follows RFC 9309: a 4xx means no restrictions, while a 5xx or network
 * failure means the whole origin is treated as disallowed. With `respect`
 * off, robots.txt is only read when its Sitemap lines are needed.
 */
export class RobotsCache {
  readonly #client: HttpClient;
  readonly #options: RobotsOptions;
  readonly #logger: Logger;
  readonly #entries = new Map<string, Promise<RobotsEntry>>();

  constructor(client: HttpClient, options: RobotsOptions, logger: Logger) {
    this.#client = client;
    this.#options = options;
    this.#logger = logger;
  }

  async isAllowed(url: string): Promise<boolean> {
    if (!this.#options.respect) return true;
    const entry = await this.#entry(new URL(url).origin);
    return entry.isAllowed(url);
  }

  /** robots.txt details for an origin, loading it if needed. */
  async info(origin: string): Promise<RobotsInfo> {
    return (await this.#entry(origin)).info;
  }

  /** Details for every origin loaded so far. */
  async all(): Promise<RobotsInfo[]> {
    const entries = await Promise.all(this.#entries.values());
    return entries.map((entry) => entry.info);
  }

  #entry(origin: string): Promise<RobotsEntry> {
    let entry = this.#entries.get(origin);
    if (!entry) {
      entry = this.#load(origin);
      this.#entries.set(origin, entry);
    }
    return entry;
  }

  async #load(origin: string): Promise<RobotsEntry> {
    const url = `${origin}/robots.txt`;
    let target = url;
    try {
      for (let hop = 0; ; hop++) {
        const result = await this.#client.request(
          target,
          async ({ response }) => {
            if (response.status >= 200 && response.status < 300) {
              return (await readBody(response, MAX_ROBOTS_BYTES)).bytes.toString('utf8');
            }
            await response.body?.cancel();
            return '';
          },
          { accept: ACCEPT_TEXT },
        );
        const location = result.headers.get('location');
        if (result.status >= 300 && result.status < 400 && location && hop < MAX_ROBOTS_REDIRECTS) {
          target = new URL(location, target).href;
          continue;
        }
        if (result.status >= 200 && result.status < 300)
          return this.#parsed(origin, url, result.status, result.value);
        // RFC 9309: a 4xx (or more than five redirects) means robots.txt is
        // unavailable and everything may be fetched. A 429 asks us to slow
        // down, so it is not taken as permission.
        const unavailable =
          (result.status >= 300 && result.status < 400) ||
          (result.status >= 400 && result.status < 500 && result.status !== 429);
        if (unavailable) {
          return {
            info: this.#info(origin, url, result.status, 'missing', null, [], null),
            isAllowed: () => true,
          };
        }
        return this.#unreachable(origin, url, result.status, `HTTP ${result.status}`);
      }
    } catch (error) {
      if (!(error instanceof FetchError)) throw error;
      return this.#unreachable(origin, url, null, error.message);
    }
  }

  #parsed(origin: string, url: string, status: number, body: string): RobotsEntry {
    const robots = robotsParser(url, body);
    const crawlDelay = robots.getCrawlDelay(this.#options.userAgent) ?? null;
    const host = new URL(origin).host;
    if (crawlDelay !== null && this.#options.respect && this.#options.respectCrawlDelay) {
      const delayMs = Math.round(crawlDelay * 1000);
      if (delayMs > this.#client.gate.delayFor(host)) {
        this.#client.gate.setDelay(host, delayMs);
        this.#logger.info(
          `${origin}/robots.txt asks for a ${crawlDelay}s crawl delay; honoring it.`,
        );
      }
    }
    return {
      info: this.#info(origin, url, status, 'parsed', crawlDelay, robots.getSitemaps(), null),
      // isAllowed returns undefined for URLs on another origin; those never reach this entry.
      isAllowed: (target) => robots.isAllowed(target, this.#options.userAgent) !== false,
    };
  }

  #unreachable(origin: string, url: string, status: number | null, error: string): RobotsEntry {
    if (this.#options.respect) {
      this.#logger.warn(
        `${url} could not be fetched (${error}). Treating ${origin} as disallowed, as RFC 9309 requires. ` +
          'Use --ignore-robots only for sites you control.',
      );
    }
    return {
      info: this.#info(origin, url, status, 'unreachable', null, [], error),
      isAllowed: () => false,
    };
  }

  #info(
    origin: string,
    url: string,
    status: number | null,
    outcome: RobotsOutcome,
    crawlDelaySeconds: number | null,
    sitemaps: readonly string[],
    error: string | null,
  ): RobotsInfo {
    return {
      origin,
      url,
      status,
      outcome,
      crawlDelaySeconds,
      sitemaps,
      error,
      respected: this.#options.respect,
    };
  }
}
