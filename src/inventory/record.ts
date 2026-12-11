/** Bumped when the JSON output changes in a way readers must know about. */
export const INVENTORY_FORMAT_VERSION = 1;

export type UrlSource = 'sitemap' | 'list' | 'seed' | 'crawl';

/**
 * What happened when the URL was requested.
 *
 * - ok, client_error, server_error, other: the final response was 2xx, 4xx, 5xx or anything else
 * - redirect_external: a redirect left the site's hosts and was not followed
 * - redirect_loop, too_many_redirects, invalid_redirect: redirects that could not be resolved
 * - robots_disallowed: robots.txt disallows the URL (or a redirect target), so it was not fetched
 * - timeout, network_error: no response after all retries
 */
export type Outcome =
  | 'ok'
  | 'client_error'
  | 'server_error'
  | 'other'
  | 'redirect_external'
  | 'redirect_loop'
  | 'too_many_redirects'
  | 'invalid_redirect'
  | 'robots_disallowed'
  | 'timeout'
  | 'network_error';

export const OUTCOMES: readonly Outcome[] = [
  'ok',
  'client_error',
  'server_error',
  'other',
  'redirect_external',
  'redirect_loop',
  'too_many_redirects',
  'invalid_redirect',
  'robots_disallowed',
  'timeout',
  'network_error',
];

export interface RedirectHop {
  readonly url: string;
  readonly status: number;
  /** Absolute target, or null when the Location header was missing or invalid. */
  readonly location: string | null;
}

export interface InventoryRecord {
  /** The URL as listed or linked, without its fragment. */
  readonly url: string;
  /** Comparison key from the `normalize` rules. */
  readonly normalizedUrl: string;
  readonly source: UrlSource;
  /** True when the URL (exactly) appears in a loaded sitemap. */
  readonly inSitemap: boolean;
  /** 0 for inputs, then one more per followed link. */
  readonly depth: number;
  /** Sitemap, list file or page where the URL was found. */
  readonly foundOn: string | null;
  readonly lastmod: string | null;
  readonly outcome: Outcome;
  /** Status of the first response. */
  readonly status: number | null;
  readonly finalUrl: string | null;
  readonly finalStatus: number | null;
  readonly redirects: readonly RedirectHop[];
  readonly contentType: string | null;
  readonly title: string | null;
  readonly h1: string | null;
  readonly h1Count: number | null;
  readonly canonical: string | null;
  readonly metaRobots: string | null;
  readonly xRobotsTag: string | null;
  readonly noindex: boolean;
  /** Total time spent on requests for this URL, redirects and retries included. */
  readonly responseMs: number | null;
  readonly error: string | null;
}

export const CSV_COLUMNS = [
  'url',
  'normalized_url',
  'source',
  'in_sitemap',
  'depth',
  'found_on',
  'lastmod',
  'outcome',
  'status',
  'final_url',
  'final_status',
  'redirect_count',
  'redirect_chain',
  'content_type',
  'title',
  'h1',
  'h1_count',
  'canonical',
  'meta_robots',
  'x_robots_tag',
  'noindex',
  'response_ms',
  'error',
] as const;

/** One hop per entry: "301 https://example.com/new". */
export function formatRedirectChain(hops: readonly RedirectHop[]): string {
  return hops.map((hop) => `${hop.status} ${hop.location ?? '(no location)'}`).join(' -> ');
}

export function toCsvValues(record: InventoryRecord): (string | number | boolean | null)[] {
  return [
    record.url,
    record.normalizedUrl,
    record.source,
    record.inSitemap,
    record.depth,
    record.foundOn,
    record.lastmod,
    record.outcome,
    record.status,
    record.finalUrl,
    record.finalStatus,
    record.redirects.length,
    formatRedirectChain(record.redirects),
    record.contentType,
    record.title,
    record.h1,
    record.h1Count,
    record.canonical,
    record.metaRobots,
    record.xRobotsTag,
    record.noindex,
    record.responseMs,
    record.error,
  ];
}
