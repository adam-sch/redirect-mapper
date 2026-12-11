/** Bumped when the JSON output changes in a way readers must know about. */
export const MAP_FORMAT_VERSION = 1;

/**
 * How a new URL was chosen, in the order the strategies run.
 *
 * - override: a row in the overrides file
 * - exact: the same path and query on the new site
 * - normalized: the same path after the `normalize` rules
 * - rule: a `map.rules` rewrite whose result exists on the new site
 * - slug: the only new page whose last path segment is the same, or, when
 *   several share it, the one whose parent segments are closest
 * - title: the new page whose title or H1 is clearly the most similar
 */
export type MatchType = 'override' | 'exact' | 'normalized' | 'rule' | 'slug' | 'title';

export const MATCH_TYPES: readonly MatchType[] = [
  'override',
  'exact',
  'normalized',
  'rule',
  'slug',
  'title',
];

/** Confidence given to each strategy. */
export const CONFIDENCE = {
  override: 1,
  exact: 1,
  normalized: 0.95,
  rule: 0.9,
  slug: 0.8,
  /** A slug several new pages share, settled by the closest parent path. */
  slugTieBreak: 0.7,
  /** Title matches get their similarity times this, so even identical titles stay below 0.9. */
  titleScale: 0.85,
} as const;

/**
 * Why an old URL has no mapping.
 *
 * - no_match: no strategy found a new page
 * - ambiguous: a strategy found several new pages and could not choose
 * - external_redirect: the old URL already redirects to another host
 */
export type UnmappedReason = 'no_match' | 'ambiguous' | 'external_redirect';

export const UNMAPPED_REASONS: readonly UnmappedReason[] = [
  'no_match',
  'ambiguous',
  'external_redirect',
];

export interface Mapping {
  readonly oldUrl: string;
  readonly newUrl: string;
  readonly matchType: MatchType;
  /** 0 to 1. */
  readonly confidence: number;
  /** True when the confidence is below `map.reviewThreshold`. */
  readonly needsReview: boolean;
  readonly oldTitle: string | null;
  readonly newTitle: string | null;
  /** Extra context, such as the existing redirect the match went through. */
  readonly note: string | null;
}

export interface Unmapped {
  readonly oldUrl: string;
  readonly oldStatus: number | null;
  readonly oldTitle: string | null;
  readonly reason: UnmappedReason;
  /** New URL of the nearest parent section that maps, or null. */
  readonly suggestedFallback: string | null;
  /** The old path the fallback comes from, for a person to check. */
  readonly fallbackFrom: string | null;
  readonly note: string | null;
}

export const MAP_CSV_COLUMNS = [
  'old_url',
  'new_url',
  'match_type',
  'confidence',
  'needs_review',
  'old_title',
  'new_title',
  'note',
] as const;

export const UNMAPPED_CSV_COLUMNS = [
  'old_url',
  'old_status',
  'old_title',
  'reason',
  'suggested_fallback',
  'fallback_from',
  'note',
] as const;

export function mappingCsvValues(mapping: Mapping): (string | number | boolean | null)[] {
  return [
    mapping.oldUrl,
    mapping.newUrl,
    mapping.matchType,
    mapping.confidence,
    mapping.needsReview,
    mapping.oldTitle,
    mapping.newTitle,
    mapping.note,
  ];
}

export function unmappedCsvValues(row: Unmapped): (string | number | boolean | null)[] {
  return [
    row.oldUrl,
    row.oldStatus,
    row.oldTitle,
    row.reason,
    row.suggestedFallback,
    row.fallbackFrom,
    row.note,
  ];
}
