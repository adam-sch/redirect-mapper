import { csvRow } from '../output/csv.ts';
import type { ExportFormat } from './formats.ts';
import type { Redirect } from './redirects.ts';
import { count } from './shared.ts';
import type { Plan } from './shared.ts';

/**
 * Cloudflare Bulk Redirects: a CSV list without a header row, imported into
 * a bulk redirect list. Sources are a host and path without a scheme, so they
 * match http and https; targets are absolute URLs.
 * https://developers.cloudflare.com/rules/url-forwarding/bulk-redirects/reference/csv-file-format/
 * https://developers.cloudflare.com/rules/url-forwarding/#availability
 */

/** URL redirects across all lists in an account, by plan. */
export const CLOUDFLARE_PLAN_LIMITS = [
  ['Free', 10_000],
  ['Pro', 25_000],
  ['Business', 50_000],
  ['Enterprise', 1_000_000],
] as const;

/** Longest source or target URL. */
export const CLOUDFLARE_URL_LIMIT = 32 * 1024;

interface Row {
  readonly source: string;
  readonly target: string;
  readonly status: number;
}

function planCloudflare(redirects: readonly Redirect[]): Plan<Row> {
  const warnings: string[] = [];
  const entries: Row[] = [];
  const sameSiteOrigins = new Set<string>();
  for (const redirect of redirects) {
    if (redirect.from.includes('?')) {
      warnings.push(`${redirect.from}: bulk redirect sources cannot include a query; left out`);
      continue;
    }
    const row = {
      source: `${redirect.fromHost}${redirect.from}`,
      target: redirect.toUrl,
      status: redirect.status,
    };
    if (
      Buffer.byteLength(row.source) > CLOUDFLARE_URL_LIMIT ||
      Buffer.byteLength(row.target) > CLOUDFLARE_URL_LIMIT
    ) {
      warnings.push(`${redirect.from}: bulk redirect URLs are limited to 32 KB; left out`);
      continue;
    }
    if (redirect.to.startsWith('/')) sameSiteOrigins.add(new URL(redirect.toUrl).origin);
    entries.push(row);
  }

  const notes = [...sameSiteOrigins].map(
    (origin) =>
      `Bulk redirects need absolute targets; they point at ${origin}. ` +
      'Pass --origin if that is not the production site.',
  );
  const [, largest] = CLOUDFLARE_PLAN_LIMITS[CLOUDFLARE_PLAN_LIMITS.length - 1] ?? ['', 0];
  const fits = CLOUDFLARE_PLAN_LIMITS.filter(([, limit]) => entries.length <= limit);
  if (entries.length > largest) {
    warnings.push(
      `${count(entries.length, 'redirect')}: Cloudflare allows ` +
        `${largest.toLocaleString('en-US')} bulk redirects per account on Enterprise; ask ` +
        'your account team for more.',
    );
  } else if (fits.length < CLOUDFLARE_PLAN_LIMITS.length) {
    const limits = CLOUDFLARE_PLAN_LIMITS.map(
      ([plan, limit]) => `${plan} ${limit.toLocaleString('en-US')}`,
    ).join(', ');
    warnings.push(
      `${count(entries.length, 'redirect')}: Cloudflare limits bulk redirects across all ` +
        `lists in an account by plan (${limits}); this needs ${fits[0]?.[0] ?? 'Enterprise'} ` +
        'or higher.',
    );
  }
  return { entries, warnings, notes };
}

export const cloudflareFormat: ExportFormat = {
  name: 'cloudflare',
  description: 'CSV for a Cloudflare bulk redirect list (no header row)',
  render: (redirects) =>
    planCloudflare(redirects)
      .entries.map((row) =>
        // Columns: source, target, status, preserve query string.
        csvRow([row.source, row.target, row.status, 'TRUE'], { escapeFormulas: false }),
      )
      .join(''),
  check: (redirects) => {
    const { entries, warnings, notes } = planCloudflare(redirects);
    return { warnings, notes, omitted: redirects.length - entries.length };
  },
};
