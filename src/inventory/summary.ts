import type { SitemapInfo } from '../sitemap/load.ts';
import { OUTCOMES } from './record.ts';
import type { InventoryRecord, Outcome, UrlSource } from './record.ts';

export interface InventorySummary {
  readonly total: number;
  readonly outcomes: Record<Outcome, number>;
  readonly sources: Record<UrlSource, number>;
  /** URLs that answered with at least one redirect. */
  readonly redirected: number;
  /** URLs that took two or more redirect hops. */
  readonly chains: number;
  readonly noindex: number;
  /** URLs found by following links that no sitemap lists. */
  readonly notInSitemap: number;
  readonly sitemaps: number;
  readonly sitemapErrors: number;
}

const ERROR_OUTCOMES: readonly Outcome[] = [
  'timeout',
  'network_error',
  'invalid_redirect',
  'too_many_redirects',
  'redirect_loop',
];

export function isErrorOutcome(outcome: Outcome): boolean {
  return ERROR_OUTCOMES.includes(outcome);
}

/** Counts records as they stream past, without keeping them. */
export class SummaryBuilder {
  #total = 0;
  readonly #outcomes = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0])) as Record<
    Outcome,
    number
  >;
  readonly #sources: Record<UrlSource, number> = { sitemap: 0, list: 0, seed: 0, crawl: 0 };
  #redirected = 0;
  #chains = 0;
  #noindex = 0;
  #notInSitemap = 0;

  add(record: InventoryRecord): void {
    this.#total++;
    this.#outcomes[record.outcome]++;
    this.#sources[record.source]++;
    if (record.redirects.length > 0) this.#redirected++;
    if (record.redirects.length > 1) this.#chains++;
    if (record.noindex) this.#noindex++;
    if (record.source === 'crawl' && !record.inSitemap) this.#notInSitemap++;
  }

  build(sitemaps: readonly SitemapInfo[]): InventorySummary {
    return {
      total: this.#total,
      outcomes: { ...this.#outcomes },
      sources: { ...this.#sources },
      redirected: this.#redirected,
      chains: this.#chains,
      noindex: this.#noindex,
      notInSitemap: this.#notInSitemap,
      sitemaps: sitemaps.length,
      sitemapErrors: sitemaps.filter((sitemap) => sitemap.error !== null).length,
    };
  }
}

export function errorCount(summary: InventorySummary): number {
  return ERROR_OUTCOMES.reduce((sum, outcome) => sum + summary.outcomes[outcome], 0);
}
