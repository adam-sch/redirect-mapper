import { FAIL_ON_CONDITIONS, countFor } from '../inventory/fail-on.ts';
import type { InventoryRecord, Outcome } from '../inventory/record.ts';
import { errorCount } from '../inventory/summary.ts';
import type { DuplicateGroup, InventoryAnalysis } from './analyze.ts';

export interface MarkdownOptions {
  /** Most rows shown per table; the rest are counted. */
  readonly limit: number;
}

const OUTCOME_LABELS: Record<Outcome, string> = {
  ok: 'OK (2xx, after redirects)',
  client_error: 'Client error (4xx)',
  server_error: 'Server error (5xx)',
  other: 'Other status',
  redirect_external: 'Redirects to another host',
  redirect_loop: 'Redirect loop',
  too_many_redirects: 'Too many redirects',
  invalid_redirect: 'Redirect without a valid Location',
  robots_disallowed: 'Disallowed by robots.txt',
  timeout: 'Timed out',
  network_error: 'Network error',
};

/** Escapes text for a Markdown table cell. */
export function escapeCell(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>|#~]/g, (char) => `\\${char}`);
}

/** Renders text as a code span, choosing a fence the text cannot close. */
export function codeSpan(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  const padded = text.startsWith('`') || text.endsWith('`') ? ` ${text} ` : text;
  return `${fence}${padded.replaceAll('|', '\\|')}${fence}`;
}

export function count(value: number): string {
  return value.toLocaleString('en-US');
}

export class MarkdownBuilder {
  readonly #lines: string[] = [];
  readonly #origins: readonly string[];
  readonly #limit: number;
  readonly #moreHint: string;

  /**
   * URLs on `origins` are shown as paths. `moreHint` follows the count of
   * rows a table leaves out.
   */
  constructor(
    origins: readonly string[],
    limit: number,
    moreHint = 'See the inventory CSV or JSON for the full list.',
  ) {
    this.#origins = origins;
    this.#limit = limit;
    this.#moreHint = moreHint;
  }

  line(text = ''): void {
    this.#lines.push(text);
  }

  heading(level: number, text: string): void {
    if (this.#lines.length > 0 && this.#lines.at(-1) !== '') this.line();
    this.line(`${'#'.repeat(level)} ${text}`);
    this.line();
  }

  /** A URL as a code span, shortened to its path when it is on one of the main origins. */
  url(value: string | null): string {
    if (value === null) return '';
    const origin = this.#origins.find((candidate) => value.startsWith(`${candidate}/`));
    return codeSpan(origin === undefined ? value : value.slice(origin.length));
  }

  text(value: string | null): string {
    return value === null ? '' : escapeCell(value);
  }

  /** A table. Pass `all` for summary tables that must never be cut short. */
  table(
    headers: readonly string[],
    rows: readonly (readonly string[])[],
    align?: readonly ('l' | 'r')[],
    all = false,
  ): void {
    const shown = all ? rows : rows.slice(0, this.#limit);
    this.line(`| ${headers.join(' | ')} |`);
    this.line(`| ${headers.map((_, i) => (align?.[i] === 'r' ? '---:' : '---')).join(' | ')} |`);
    for (const row of shown) this.line(`| ${row.join(' | ')} |`);
    if (rows.length > shown.length) {
      this.line();
      this.line(`...and ${count(rows.length - shown.length)} more. ${this.#moreHint}`);
    }
    this.line();
  }

  /** A titled list of URLs, or nothing when there are none. */
  section(
    title: string,
    intro: string,
    records: readonly InventoryRecord[],
    columns: readonly [string, (record: InventoryRecord) => string][],
  ): void {
    if (records.length === 0) return;
    this.heading(3, `${title} (${count(records.length)})`);
    if (intro) {
      this.line(intro);
      this.line();
    }
    this.table(
      columns.map(([header]) => header),
      records.map((record) => columns.map(([, cell]) => cell(record))),
    );
  }

  groups(
    title: string,
    intro: string,
    header: string,
    groups: readonly DuplicateGroup[],
    label: (group: DuplicateGroup) => string,
  ): void {
    if (groups.length === 0) return;
    this.heading(3, `${title} (${count(groups.length)})`);
    this.line(intro);
    this.line();
    this.table(
      [header, 'URLs'],
      groups.map((group) => [
        label(group),
        group.records.map((record) => this.url(record.url)).join('<br>'),
      ]),
    );
  }

  toString(): string {
    return `${this.#lines.join('\n').trimEnd()}\n`;
  }
}

function chainText(md: MarkdownBuilder, record: InventoryRecord): string {
  return record.redirects
    .map((hop) => `${hop.status} ${hop.location === null ? '(none)' : md.url(hop.location)}`)
    .join(' → ');
}

/**
 * Renders the Markdown report. The output depends only on the inventory, so
 * it can be committed or compared between runs.
 */
export function renderMarkdown(analysis: InventoryAnalysis, options: MarkdownOptions): string {
  const { file, summary } = analysis;
  const md = new MarkdownBuilder(analysis.origin === null ? [] : [analysis.origin], options.limit);
  const status = (record: InventoryRecord): string =>
    record.status === null ? '' : String(record.status);
  const finalStatus = (record: InventoryRecord): string =>
    record.finalStatus === null ? '' : String(record.finalStatus);

  md.heading(1, 'Inventory report');
  md.line(`- Inputs: ${file.inputs.map((input) => codeSpan(input)).join(', ')}`);
  if (analysis.origin)
    md.line(`- Paths below are on ${codeSpan(analysis.origin)} unless shown in full.`);
  md.line(`- Run: ${file.startedAt} to ${file.finishedAt} by ${file.tool} ${file.version}`);
  md.line(
    `- Settings: user agent ${codeSpan(file.config.http.userAgent)}, ${file.config.http.concurrency} requests in flight, ` +
      `${file.config.http.delayMs} ms between requests, crawl depth ${file.config.inventory.crawlDepth}, ` +
      `robots.txt ${file.config.inventory.robots === 'respect' ? 'respected' : 'ignored'}`,
  );

  md.heading(2, 'Summary');
  md.table(
    ['', 'URLs'],
    [
      ['Total', count(summary.total)],
      ['Indexable HTML pages (2xx without redirect, no noindex)', count(analysis.indexablePages)],
      ['Redirected', count(summary.redirected)],
      ['Redirect chains (2+ hops)', count(summary.chains)],
      ['Errors (timeouts, network, broken redirects)', count(errorCount(summary))],
      ['noindex', count(summary.noindex)],
      ['Found by following links, missing from sitemaps', count(summary.notInSitemap)],
      [
        'Sitemaps loaded / failed',
        `${count(summary.sitemaps - summary.sitemapErrors)} / ${count(summary.sitemapErrors)}`,
      ],
    ],
    ['l', 'r'],
    true,
  );

  md.heading(3, 'By outcome');
  md.table(
    ['Outcome', 'URLs'],
    (Object.keys(OUTCOME_LABELS) as Outcome[])
      .filter((outcome) => summary.outcomes[outcome] > 0)
      .map((outcome) => [OUTCOME_LABELS[outcome], count(summary.outcomes[outcome])]),
    ['l', 'r'],
    true,
  );

  md.heading(3, 'By source');
  md.table(
    ['Source', 'URLs'],
    (['sitemap', 'list', 'seed', 'crawl'] as const)
      .filter((source) => summary.sources[source] > 0)
      .map((source) => [source, count(summary.sources[source])]),
    ['l', 'r'],
    true,
  );

  if (analysis.contentTypes.length > 0) {
    md.heading(3, 'Content types of final responses');
    md.table(
      ['Content type', 'URLs'],
      analysis.contentTypes.map(([type, n]) => [codeSpan(type), count(n)]),
      ['l', 'r'],
      true,
    );
  }

  md.heading(3, 'CI conditions');
  md.line(
    'Counts for `--fail-on`. A non-zero count makes the command exit with code 1 when its condition is passed.',
  );
  md.line();
  md.table(
    ['Condition', 'Count'],
    FAIL_ON_CONDITIONS.map((condition) => [
      codeSpan(condition),
      count(countFor(summary, condition)),
    ]),
    ['l', 'r'],
    true,
  );

  md.heading(2, 'Redirects');
  if (summary.redirected === 0 && analysis.brokenRedirects.length === 0)
    md.line('No redirects found.');
  md.section(
    'Redirect chains',
    'Each extra hop costs a round trip and dilutes signals. Point the first URL straight at the last.',
    analysis.chains,
    [
      ['URL', (r) => md.url(r.url)],
      ['Hops', (r) => chainText(md, r)],
      ['Final status', finalStatus],
    ],
  );
  md.section(
    'Temporary redirects',
    'A 302, 303 or 307 tells search engines to keep the old URL. Use 301 or 308 for moved pages.',
    analysis.temporaryRedirects,
    [
      ['URL', (r) => md.url(r.url)],
      ['Hops', (r) => chainText(md, r)],
    ],
  );
  md.section('Broken redirects', '', analysis.brokenRedirects, [
    ['URL', (r) => md.url(r.url)],
    ['Problem', (r) => OUTCOME_LABELS[r.outcome]],
    ['Hops', (r) => String(r.redirects.length)],
    ['Detail', (r) => md.text(r.error)],
  ]);
  md.section(
    'Redirects to other hosts',
    'Not followed. Check that these targets are intended.',
    analysis.externalRedirects,
    [
      ['URL', (r) => md.url(r.url)],
      ['Target', (r) => md.url(r.finalUrl)],
    ],
  );

  md.heading(2, 'Errors');
  if (
    analysis.clientErrors.length + analysis.serverErrors.length + analysis.fetchErrors.length ===
    0
  ) {
    md.line('No errors found.');
  }
  const errorColumns: [string, (record: InventoryRecord) => string][] = [
    ['URL', (r) => md.url(r.url)],
    ['Status', finalStatus],
    ['Found on', (r) => md.url(r.foundOn)],
  ];
  md.section('4xx responses', '', analysis.clientErrors, errorColumns);
  md.section('5xx responses', '', analysis.serverErrors, errorColumns);
  md.section('Timeouts and network errors', '', analysis.fetchErrors, [
    ['URL', (r) => md.url(r.url)],
    ['Problem', (r) => OUTCOME_LABELS[r.outcome]],
    ['Detail', (r) => md.text(r.error)],
  ]);

  md.heading(2, 'Indexing signals');
  md.section(
    'noindex',
    'These pages ask not to be indexed. Decide whether they need redirects at all.',
    analysis.noindex,
    [
      ['URL', (r) => md.url(r.url)],
      ['Meta robots', (r) => md.text(r.metaRobots)],
      ['X-Robots-Tag', (r) => md.text(r.xRobotsTag)],
    ],
  );
  md.section(
    'Canonical points elsewhere',
    'Map these to the new home of their canonical URL.',
    analysis.canonicalElsewhere,
    [
      ['URL', (r) => md.url(r.finalUrl)],
      ['Canonical', (r) => md.url(r.canonical)],
    ],
  );
  md.section(
    'Disallowed by robots.txt',
    'Not fetched. They still exist and may still need redirects.',
    analysis.robotsDisallowed,
    [
      ['URL', (r) => md.url(r.url)],
      ['Source', (r) => r.source],
    ],
  );
  if (
    analysis.noindex.length +
      analysis.canonicalElsewhere.length +
      analysis.robotsDisallowed.length ===
    0
  ) {
    md.line('Nothing to report.');
  }

  md.heading(2, 'Sitemaps');
  md.table(
    ['Sitemap', 'Type', 'URLs', 'Problem'],
    file.sitemaps.map((sitemap) => [
      md.url(sitemap.url),
      sitemap.kind === null ? '' : `${sitemap.kind}${sitemap.compressed ? ' (gzip)' : ''}`,
      sitemap.kind === 'sitemapindex'
        ? `${count(sitemap.childCount)} sitemaps`
        : count(sitemap.urlCount),
      md.text(sitemap.error),
    ]),
  );
  md.section(
    'Sitemap URLs that do not answer 200 directly',
    'A sitemap should list only final, working URLs.',
    analysis.sitemapUrlsNotOk,
    [
      ['URL', (r) => md.url(r.url)],
      ['Status', status],
      ['Outcome', (r) => OUTCOME_LABELS[r.outcome]],
    ],
  );
  md.section(
    'Missing from sitemaps',
    'Found by following links. They need redirects too.',
    analysis.notInSitemap,
    [
      ['URL', (r) => md.url(r.url)],
      ['Status', status],
      ['Linked from', (r) => md.url(r.foundOn)],
    ],
  );

  md.heading(2, 'Content');
  md.line('Titles and H1s help match old pages to new ones when the paths change.');
  md.section('Missing title', '', analysis.missingTitle, [['URL', (r) => md.url(r.url)]]);
  md.groups(
    'Duplicate titles',
    'Pages that share a title are harder to match automatically.',
    'Title',
    analysis.duplicateTitles,
    (group) => md.text(group.key),
  );
  md.section('Missing H1', '', analysis.missingH1, [['URL', (r) => md.url(r.url)]]);
  md.section('More than one H1', '', analysis.multipleH1, [
    ['URL', (r) => md.url(r.url)],
    ['H1s', (r) => String(r.h1Count)],
    ['First H1', (r) => md.text(r.h1)],
  ]);

  md.heading(2, 'Duplicates after normalization');
  if (analysis.normalizedDuplicates.length === 0) {
    md.line('No URLs collapse to the same key with the current `normalize` settings.');
  } else {
    md.groups(
      'URL groups',
      'These URLs become the same key under the `normalize` settings, for example by case or an index file. One redirect rule may cover each group.',
      'Normalized URL',
      analysis.normalizedDuplicates,
      (group) => md.url(group.key),
    );
  }

  return md.toString();
}
