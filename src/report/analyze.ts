import type { InventoryFile } from '../inventory/format.ts';
import type { InventoryRecord } from '../inventory/record.ts';
import { SummaryBuilder } from '../inventory/summary.ts';
import type { InventorySummary } from '../inventory/summary.ts';
import { urlIdentity } from '../url/normalize.ts';

export interface DuplicateGroup {
  readonly key: string;
  readonly records: readonly InventoryRecord[];
}

export interface InventoryAnalysis {
  readonly file: InventoryFile;
  readonly summary: InventorySummary;
  /** The origin most URLs share; paths on it are shown without it. */
  readonly origin: string | null;
  readonly contentTypes: readonly (readonly [string, number])[];
  /** URLs that are HTML pages (2xx, no redirect) and may be indexed. */
  readonly indexablePages: number;
  readonly chains: readonly InventoryRecord[];
  readonly temporaryRedirects: readonly InventoryRecord[];
  readonly brokenRedirects: readonly InventoryRecord[];
  readonly externalRedirects: readonly InventoryRecord[];
  readonly clientErrors: readonly InventoryRecord[];
  readonly serverErrors: readonly InventoryRecord[];
  readonly fetchErrors: readonly InventoryRecord[];
  readonly noindex: readonly InventoryRecord[];
  readonly canonicalElsewhere: readonly InventoryRecord[];
  readonly robotsDisallowed: readonly InventoryRecord[];
  readonly sitemapProblems: InventoryFile['sitemaps'];
  readonly sitemapUrlsNotOk: readonly InventoryRecord[];
  readonly notInSitemap: readonly InventoryRecord[];
  readonly missingTitle: readonly InventoryRecord[];
  readonly duplicateTitles: readonly DuplicateGroup[];
  readonly missingH1: readonly InventoryRecord[];
  readonly multipleH1: readonly InventoryRecord[];
  readonly normalizedDuplicates: readonly DuplicateGroup[];
}

const TEMPORARY = new Set([302, 303, 307]);

/**
 * A URL that is itself an HTML page: it answered 2xx without redirecting.
 * Redirected URLs are left out of the content checks, or the page they land
 * on would be counted once per redirect.
 */
function isHtmlPage(record: InventoryRecord): boolean {
  return (
    record.outcome === 'ok' &&
    record.redirects.length === 0 &&
    (record.contentType === 'text/html' || record.contentType === 'application/xhtml+xml')
  );
}

function groupBy(
  records: readonly InventoryRecord[],
  key: (record: InventoryRecord) => string | null,
): DuplicateGroup[] {
  const groups = new Map<string, InventoryRecord[]>();
  for (const record of records) {
    const value = key(record);
    if (value === null) continue;
    const group = groups.get(value);
    if (group) group.push(record);
    else groups.set(value, [record]);
  }
  return [...groups.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([groupKey, group]) => ({ key: groupKey, records: group }))
    .sort((a, b) => b.records.length - a.records.length || (a.key < b.key ? -1 : 1));
}

function primaryOrigin(records: readonly InventoryRecord[]): string | null {
  const counts = new Map<string, number>();
  for (const record of records) {
    const origin = new URL(record.url).origin;
    counts.set(origin, (counts.get(origin) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [origin, count] of counts) {
    if (count > bestCount) {
      best = origin;
      bestCount = count;
    }
  }
  return best;
}

function sameUrl(a: string, b: string): boolean {
  try {
    return urlIdentity(a) === urlIdentity(b);
  } catch {
    return a === b;
  }
}

/** Works out everything the report shows from an inventory file. */
export function analyzeInventory(file: InventoryFile): InventoryAnalysis {
  const records = file.urls;
  const builder = new SummaryBuilder();
  for (const record of records) builder.add(record);

  const contentTypes = new Map<string, number>();
  for (const record of records) {
    if (record.contentType)
      contentTypes.set(record.contentType, (contentTypes.get(record.contentType) ?? 0) + 1);
  }

  const html = records.filter(isHtmlPage);
  return {
    file,
    summary: builder.build(file.sitemaps),
    origin: primaryOrigin(records),
    contentTypes: [...contentTypes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
    indexablePages: html.filter((record) => !record.noindex).length,
    chains: records.filter((record) => record.redirects.length > 1),
    temporaryRedirects: records.filter((record) =>
      record.redirects.some((hop) => TEMPORARY.has(hop.status)),
    ),
    brokenRedirects: records.filter((record) =>
      ['redirect_loop', 'too_many_redirects', 'invalid_redirect'].includes(record.outcome),
    ),
    externalRedirects: records.filter((record) => record.outcome === 'redirect_external'),
    clientErrors: records.filter((record) => record.outcome === 'client_error'),
    serverErrors: records.filter((record) => record.outcome === 'server_error'),
    fetchErrors: records.filter(
      (record) => record.outcome === 'timeout' || record.outcome === 'network_error',
    ),
    noindex: records.filter((record) => record.noindex),
    canonicalElsewhere: html.filter(
      (record) =>
        record.canonical !== null &&
        record.finalUrl !== null &&
        !sameUrl(record.canonical, record.finalUrl),
    ),
    robotsDisallowed: records.filter((record) => record.outcome === 'robots_disallowed'),
    sitemapProblems: file.sitemaps.filter((sitemap) => sitemap.error !== null),
    sitemapUrlsNotOk: records.filter(
      (record) => record.inSitemap && (record.outcome !== 'ok' || record.redirects.length > 0),
    ),
    notInSitemap: records.filter((record) => record.source === 'crawl' && !record.inSitemap),
    missingTitle: html.filter((record) => record.title === null),
    duplicateTitles: groupBy(html, (record) => record.title),
    missingH1: html.filter((record) => record.h1Count === 0),
    multipleH1: html.filter((record) => (record.h1Count ?? 0) > 1),
    normalizedDuplicates: groupBy(records, (record) => record.normalizedUrl),
  };
}
