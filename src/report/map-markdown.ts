import type { MapFile } from '../map/format.ts';
import { CONFIDENCE, MATCH_TYPES, UNMAPPED_REASONS } from '../map/record.ts';
import type { MatchType, UnmappedReason } from '../map/record.ts';
import { MarkdownBuilder, codeSpan, count } from './markdown.ts';
import type { MarkdownOptions } from './markdown.ts';

const MATCH_LABELS: Record<MatchType, string> = {
  override: 'Manual override',
  exact: 'Exact path',
  normalized: 'Normalized path',
  rule: 'Path-segment rule',
  slug: 'Slug',
  title: 'Title or H1 similarity',
};

const MATCH_CONFIDENCE: Record<MatchType, string> = {
  override: String(CONFIDENCE.override),
  exact: String(CONFIDENCE.exact),
  normalized: String(CONFIDENCE.normalized),
  rule: String(CONFIDENCE.rule),
  slug: `${String(CONFIDENCE.slug)} (${String(CONFIDENCE.slugTieBreak)} when settled by path)`,
  title: `similarity × ${String(CONFIDENCE.titleScale)}`,
};

const REASON_LABELS: Record<UnmappedReason, string> = {
  no_match: 'No match',
  ambiguous: 'Several equally good matches',
  external_redirect: 'Already redirects to another host',
};

/** The origin most of the URLs share, or null. */
function primaryOrigin(urls: readonly string[]): string | null {
  const counts = new Map<string, number>();
  let best: string | null = null;
  let bestCount = 0;
  for (const url of urls) {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      continue;
    }
    const value = (counts.get(origin) ?? 0) + 1;
    counts.set(origin, value);
    if (value > bestCount) {
      best = origin;
      bestCount = value;
    }
  }
  return best;
}

function percent(part: number, whole: number): string {
  return whole === 0 ? '' : `${((part / whole) * 100).toFixed(1)}%`;
}

/**
 * Renders the mapping part of the report from a `map --json` file: counts by
 * match type, rows that need review, and unmapped URLs with their fallbacks.
 */
export function renderMapMarkdown(file: MapFile, options: MarkdownOptions): string {
  const { summary } = file;
  const oldOrigin = primaryOrigin([
    ...file.mappings.map((row) => row.oldUrl),
    ...file.unmapped.map((row) => row.oldUrl),
  ]);
  const newOrigin = primaryOrigin(file.mappings.map((row) => row.newUrl));
  const origins = [oldOrigin, newOrigin].filter((origin): origin is string => origin !== null);
  const md = new MarkdownBuilder(
    origins,
    options.limit,
    'See the map CSV or JSON for the full list.',
  );

  md.heading(1, 'Mapping report');
  md.line(
    `- Inputs: old ${codeSpan(file.inputs.old)}, new ${codeSpan(file.inputs.new)}` +
      (file.inputs.overrides === null ? '' : `, overrides ${codeSpan(file.inputs.overrides)}`),
  );
  if (oldOrigin !== null) md.line(`- Old paths are on ${codeSpan(oldOrigin)}.`);
  if (newOrigin !== null && newOrigin !== oldOrigin) {
    md.line(`- New paths are on ${codeSpan(newOrigin)}.`);
  }
  md.line(`- Mapped by ${file.tool} ${file.version}`);

  md.heading(2, 'Summary');
  md.table(
    ['', 'URLs', 'Share'],
    [
      ['Old URLs', count(summary.oldUrls), ''],
      ['Mapped', count(summary.mapped), percent(summary.mapped, summary.oldUrls)],
      [
        `Mapped, but below the review threshold (${String(file.config.map.reviewThreshold)})`,
        count(summary.needsReview),
        percent(summary.needsReview, summary.oldUrls),
      ],
      ['Unmapped', count(summary.unmapped), percent(summary.unmapped, summary.oldUrls)],
      ['Unmapped, with a suggested fallback', count(summary.withFallback), ''],
      ['New pages available as targets', count(summary.newPages), ''],
    ],
    ['l', 'r', 'r'],
    true,
  );

  md.heading(3, 'By match type');
  md.table(
    ['Match type', 'Confidence', 'URLs'],
    MATCH_TYPES.filter((type) => summary.byMatchType[type] > 0).map((type) => [
      `${MATCH_LABELS[type]} (${codeSpan(type)})`,
      MATCH_CONFIDENCE[type],
      count(summary.byMatchType[type]),
    ]),
    ['l', 'l', 'r'],
    true,
  );

  if (summary.unmapped > 0) {
    md.heading(3, 'Unmapped by reason');
    md.table(
      ['Reason', 'URLs'],
      UNMAPPED_REASONS.filter((reason) => summary.byReason[reason] > 0).map((reason) => [
        `${REASON_LABELS[reason]} (${codeSpan(reason)})`,
        count(summary.byReason[reason]),
      ]),
      ['l', 'r'],
      true,
    );
  }

  const review = file.mappings.filter((row) => row.needsReview);
  md.heading(2, `Needs review (${count(review.length)})`);
  if (review.length === 0) {
    md.line('Every mapping is at or above the review threshold.');
  } else {
    md.line(
      'Check these before exporting. Confirm a row by copying it into the overrides file, or fix its target there.',
    );
    md.line();
    md.table(
      ['Old URL', 'New URL', 'Match', 'Confidence', 'Note'],
      review.map((row) => [
        md.url(row.oldUrl),
        md.url(row.newUrl),
        codeSpan(row.matchType),
        row.confidence.toFixed(2),
        md.text(row.note),
      ]),
      ['l', 'l', 'l', 'r', 'l'],
    );
  }

  md.heading(2, `Unmapped URLs (${count(file.unmapped.length)})`);
  if (file.unmapped.length === 0) {
    md.line('Every old URL has a mapping.');
  } else {
    md.line(
      'Add an override for each URL that should redirect. The suggested fallback is the new home of the nearest parent path; it is never the home page unless `map.fallbackToHome` is set.',
    );
    md.line();
    md.table(
      ['Old URL', 'Status', 'Reason', 'Suggested fallback', 'Note'],
      file.unmapped.map((row) => [
        md.url(row.oldUrl),
        row.oldStatus === null ? '' : String(row.oldStatus),
        codeSpan(row.reason),
        row.suggestedFallback === null
          ? ''
          : `${md.url(row.suggestedFallback)} (from ${codeSpan(row.fallbackFrom ?? '')})`,
        md.text(row.note),
      ]),
    );
  }

  return md.toString();
}
