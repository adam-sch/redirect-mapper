import { CliError, ExitCode } from '../errors.ts';
import { normalizeUrl, urlIdentity } from '../url/normalize.ts';
import type { NormalizeOptions } from '../url/normalize.ts';
import { normalizePath, pathSegments } from '../url/path.ts';
import type { Override } from './overrides.ts';
import { isTargetCandidate, subjectUrl } from './pages.ts';
import type { Page } from './pages.ts';
import type { PathRule } from './rules.ts';
import {
  comparableText,
  detectTitleSuffix,
  diceSimilarity,
  indexTokens,
  stripTitleSuffix,
} from './similarity.ts';
import { CONFIDENCE, MATCH_TYPES, UNMAPPED_REASONS } from './record.ts';
import type { MatchType, Mapping, Unmapped, UnmappedReason } from './record.ts';
import { foldSlug, isDistinctiveSlug } from './text.ts';

export interface MapOptions {
  readonly normalize: NormalizeOptions;
  /** Mappings below this confidence are flagged for review. */
  readonly reviewThreshold: number;
  /** Suggest the new home page when no parent section maps. */
  readonly fallbackToHome: boolean;
  /** Path-segment rules, tried in order. */
  readonly rules: readonly PathRule[];
  /** Lowest title or H1 similarity (0 to 1) that counts as a match. */
  readonly titleMinSimilarity: number;
  /** Manual mappings. They win over every strategy. */
  readonly overrides: readonly Override[];
}

export interface MapSummary {
  readonly oldUrls: number;
  readonly newPages: number;
  readonly mapped: number;
  readonly needsReview: number;
  readonly unmapped: number;
  readonly withFallback: number;
  readonly byMatchType: Readonly<Record<MatchType, number>>;
  readonly byReason: Readonly<Record<UnmappedReason, number>>;
}

export interface MapResult {
  readonly mappings: readonly Mapping[];
  readonly unmapped: readonly Unmapped[];
  readonly summary: MapSummary;
}

/** The keys one URL is compared by. */
interface UrlKeys {
  /** Path and query after RFC 3986 equivalences only. */
  readonly identity: string;
  /** Path and query after the `normalize` rules. */
  readonly normalized: string;
  /** Non-empty segments of the normalized path. */
  readonly segments: readonly string[];
  /** Folded last segment, or null when it is not distinctive enough to match on. */
  readonly slug: string | null;
}

interface Target {
  readonly page: Page;
  readonly keys: UrlKeys;
}

/**
 * Keys for a URL. The origin is left out on purpose: the new site is usually
 * crawled on a preview host, and a migration may change hosts.
 */
function urlKeys(url: string, normalize: NormalizeOptions): UrlKeys | null {
  try {
    const identity = new URL(urlIdentity(url));
    const normalized = new URL(normalizeUrl(url, normalize));
    const segments = pathSegments(normalized.pathname).filter((segment) => segment !== '');
    const last = segments.at(-1);
    const slug = last === undefined ? null : foldSlug(last);
    return {
      identity: `${identity.pathname}${identity.search}`,
      normalized: `${normalized.pathname}${normalized.search}`,
      segments,
      slug: slug !== null && isDistinctiveSlug(slug) ? slug : null,
    };
  } catch {
    return null;
  }
}

function addFirst<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (!map.has(key)) map.set(key, value);
}

class TargetIndex {
  readonly byIdentity = new Map<string, Target>();
  readonly byNormalized = new Map<string, Target>();
  /** Targets by folded slug, one per normalized key. */
  readonly bySlug = new Map<string, Target[]>();
  /** Targets by normalized path without the query, for fallbacks. */
  readonly byPath = new Map<string, Target>();
  readonly size: number;

  constructor(pages: readonly Page[], normalize: NormalizeOptions) {
    let size = 0;
    for (const page of pages) {
      if (!isTargetCandidate(page)) continue;
      const keys = urlKeys(page.url, normalize);
      if (keys === null) continue;
      const target = { page, keys };
      size++;
      addFirst(this.byIdentity, keys.identity, target);
      addFirst(this.byPath, keys.segments.join('/'), target);
      if (this.byNormalized.has(keys.normalized)) continue;
      this.byNormalized.set(keys.normalized, target);
      if (keys.slug !== null) {
        const list = this.bySlug.get(keys.slug);
        if (list) list.push(target);
        else this.bySlug.set(keys.slug, [target]);
      }
    }
    this.size = size;
  }

  /** One target per normalized key, in input order. */
  targets(): Iterable<Target> {
    return this.byNormalized.values();
  }
}

interface Match {
  readonly target: Target;
  readonly matchType: MatchType;
  readonly confidence: number;
  readonly note?: string;
}

interface Miss {
  readonly reason: UnmappedReason;
  readonly note: string | null;
}

interface MatchContext {
  readonly index: TargetIndex;
  readonly titles: TitleIndex;
  readonly options: MapOptions;
}

function findMatch(keys: UrlKeys, texts: readonly string[], context: MatchContext): Match | Miss {
  const { index, options } = context;
  const { rules, normalize } = options;
  const exact = index.byIdentity.get(keys.identity);
  if (exact) return { target: exact, matchType: 'exact', confidence: CONFIDENCE.exact };

  const normalized = index.byNormalized.get(keys.normalized);
  if (normalized) {
    return { target: normalized, matchType: 'normalized', confidence: CONFIDENCE.normalized };
  }

  // A rule only counts when its result is a page on the new site: a rule
  // that points at a page that was dropped must not create a broken redirect.
  let ruleMiss: string | null = null;
  for (const rule of rules) {
    const rewritten = rule.match(keys.segments);
    if (rewritten === null) continue;
    const segments = pathSegments(normalizePath(`/${rewritten.join('/')}`, normalize)).filter(
      (segment) => segment !== '',
    );
    const target = index.byPath.get(segments.join('/'));
    if (target) {
      return {
        target,
        matchType: 'rule',
        confidence: CONFIDENCE.rule,
        note: `rule ${rule.from} → ${rule.to}`,
      };
    }
    ruleMiss ??= `rule ${rule.from} gives /${segments.join('/')}, which is not on the new site`;
  }

  let ambiguity: string | null = null;
  if (keys.slug !== null) {
    const candidates = index.bySlug.get(keys.slug) ?? [];
    const [only] = candidates;
    if (candidates.length === 1 && only) {
      return { target: only, matchType: 'slug', confidence: CONFIDENCE.slug };
    }
    if (candidates.length > 1) {
      const best = closestBySegments(keys, candidates);
      if (best) {
        return {
          target: best,
          matchType: 'slug',
          confidence: CONFIDENCE.slugTieBreak,
          note: `slug "${keys.slug}" matches ${String(candidates.length)} new pages; chose the one closest in path`,
        };
      }
      ambiguity = `slug "${keys.slug}" matches ${String(candidates.length)} new pages`;
    }
  }

  const title = context.titles.best(texts, options.titleMinSimilarity);
  if (title?.kind === 'match') {
    return {
      target: title.target,
      matchType: 'title',
      confidence: title.score * CONFIDENCE.titleScale,
      note: `title similarity ${title.score.toFixed(2)}`,
    };
  }
  if (title?.kind === 'tie') {
    ambiguity = joinNotes(
      ambiguity,
      `title matches ${String(title.count)} new pages equally (${title.score.toFixed(2)})`,
    );
  }

  if (ambiguity !== null) return { reason: 'ambiguous', note: joinNotes(ruleMiss, ambiguity) };
  return { reason: 'no_match', note: ruleMiss };
}

/** Largest posting list used to find title candidates; commoner words are skipped. */
const MAX_POSTINGS = 1000;
/** Words used to find title candidates: the rarest few of each title. */
const CANDIDATE_TOKENS = 3;
/** Two titles within this score of each other are a tie. */
const TIE_MARGIN = 0.05;

type TitleResult =
  | { readonly kind: 'match'; readonly target: Target; readonly score: number }
  | { readonly kind: 'tie'; readonly count: number; readonly score: number };

/**
 * New pages indexed by the words of their title (site suffix removed) and
 * H1. Candidates come from the rarest words an old title shares with them,
 * so the comparison stays far below old × new pages on large sites.
 */
class TitleIndex {
  readonly #texts = new Map<Target, string[]>();
  readonly #postings = new Map<string, Target[]>();

  constructor(targets: Iterable<Target>) {
    const list = [...targets];
    const suffix = detectTitleSuffix(
      list.map((target) => target.page.title).filter((title): title is string => title !== null),
    );
    for (const target of list) {
      const texts = pageTexts(target.page, suffix);
      if (texts.length === 0) continue;
      this.#texts.set(target, texts);
      for (const token of new Set(texts.flatMap(indexTokens))) {
        const posting = this.#postings.get(token);
        if (posting) posting.push(target);
        else this.#postings.set(token, [target]);
      }
    }
  }

  best(texts: readonly string[], minSimilarity: number): TitleResult | null {
    if (texts.length === 0) return null;
    const all = [...new Set(texts.flatMap(indexTokens))]
      .map((token) => this.#postings.get(token) ?? [])
      .filter((posting) => posting.length > 0)
      .sort((a, b) => a.length - b.length);
    // Common words are skipped, unless a title has nothing rarer to go on.
    const rare = all.filter((posting) => posting.length <= MAX_POSTINGS);
    const postings = (rare.length > 0 ? rare : all.slice(0, 1)).slice(0, CANDIDATE_TOKENS);
    const candidates = new Set(postings.flat());

    const scored: { target: Target; score: number }[] = [];
    for (const target of candidates) {
      const targetTexts = this.#texts.get(target) ?? [];
      let score = 0;
      for (const text of texts) {
        for (const other of targetTexts) score = Math.max(score, diceSimilarity(text, other));
      }
      if (score >= minSimilarity) scored.push({ target, score });
    }
    if (scored.length === 0) return null;
    scored.sort((a, b) => b.score - a.score);
    const [first] = scored;
    if (!first) return null;
    const close = scored.filter((entry) => first.score - entry.score < TIE_MARGIN);
    if (close.length > 1) return { kind: 'tie', count: close.length, score: first.score };
    return { kind: 'match', target: first.target, score: first.score };
  }
}

/** The comparable title (without the site suffix) and H1 of a page, without duplicates. */
function pageTexts(page: Page, suffix: string | null): string[] {
  const texts = [
    page.title === null ? '' : comparableText(stripTitleSuffix(page.title, suffix)),
    page.h1 === null ? '' : comparableText(page.h1),
  ];
  return [...new Set(texts.filter((text) => text !== ''))];
}

/**
 * Whether an old page's title describes its content. Error pages share
 * titles such as "Page not found", which must not match anything.
 */
function hasContentTitle(page: Page): boolean {
  if (page.outcome !== null) return page.outcome === 'ok';
  return page.status === null || (page.status >= 200 && page.status < 300);
}

function parentSlugs(keys: UrlKeys): Set<string> {
  return new Set(keys.segments.slice(0, -1).map(foldSlug));
}

/**
 * Chooses between new pages that share a slug: the one whose parent segments
 * share the most with the old URL's, then the one closest in depth. Returns
 * null when no candidate shares a parent segment or two stay tied.
 */
function closestBySegments(keys: UrlKeys, candidates: readonly Target[]): Target | null {
  const parents = parentSlugs(keys);
  const scored = candidates
    .map((target) => {
      let shared = 0;
      for (const segment of parentSlugs(target.keys)) if (parents.has(segment)) shared++;
      return {
        target,
        shared,
        depth: Math.abs(target.keys.segments.length - keys.segments.length),
      };
    })
    .sort((a, b) => b.shared - a.shared || a.depth - b.depth);
  const [first, second] = scored;
  if (!first || first.shared === 0) return null;
  if (second?.shared === first.shared && second.depth === first.depth) return null;
  return first.target;
}

function isMatch(result: Match | Miss): result is Match {
  return 'target' in result;
}

function joinNotes(...notes: (string | null)[]): string | null {
  const present = notes.filter((note): note is string => note !== null);
  return present.length === 0 ? null : present.join('; ');
}

/** What went wrong with the old URL itself, if anything. */
function oldStatusNote(page: Page): string | null {
  if (page.status !== null && page.status >= 400) {
    return `old URL answered ${String(page.status)}`;
  }
  if (page.outcome !== null && page.outcome !== 'ok' && page.outcome !== 'redirect_external') {
    return `old URL: ${page.outcome.replaceAll('_', ' ')}`;
  }
  return null;
}

function primaryOrigin(pages: readonly Page[]): string | null {
  const counts = new Map<string, number>();
  let best: string | null = null;
  let bestCount = 0;
  for (const page of pages) {
    const origin = new URL(page.url).origin;
    const value = (counts.get(origin) ?? 0) + 1;
    counts.set(origin, value);
    if (value > bestCount) {
      best = origin;
      bestCount = value;
    }
  }
  return best;
}

interface CompiledOverride {
  readonly override: Override;
  readonly oldUrl: string;
  readonly newUrl: string;
  readonly mapping: (page: Page | null) => Mapping;
}

/** Overrides keyed by the normalized path of their old URL. */
class OverrideTable {
  readonly #byKey = new Map<string, CompiledOverride>();
  readonly #used = new Set<CompiledOverride>();
  readonly #normalize: NormalizeOptions;

  constructor(
    options: MapOptions,
    index: TargetIndex,
    oldOrigin: string | null,
    newOrigin: string | null,
  ) {
    this.#normalize = options.normalize;
    const problems: string[] = [];
    for (const override of options.overrides) {
      const oldUrl = resolve(override.old, oldOrigin);
      const target = resolve(override.new, newOrigin);
      if (oldUrl === null || target === null) {
        problems.push(
          `line ${String(override.line)}: a path needs inventories to take its origin from`,
        );
        continue;
      }
      const oldKeys = urlKeys(oldUrl, options.normalize);
      if (oldKeys === null) {
        problems.push(`line ${String(override.line)}: ${override.old} is not a valid URL`);
        continue;
      }
      // A path is looked up on the new site. An absolute URL is kept as given,
      // and only looked up (for its title) when it is on the new site's origin.
      const onNewSite = override.new.startsWith('/') || new URL(target).origin === newOrigin;
      const targetKeys = onNewSite ? urlKeys(target, options.normalize) : null;
      const found = targetKeys ? index.byNormalized.get(targetKeys.normalized) : undefined;
      const newUrl = found?.page.url ?? target;
      const missingNote = found || !onNewSite ? null : 'target not in the new inventory';
      const existing = this.#byKey.get(oldKeys.normalized);
      if (existing) {
        problems.push(
          `line ${String(override.line)}: ${override.old} is already overridden on line ${String(existing.override.line)}`,
        );
        continue;
      }
      this.#byKey.set(oldKeys.normalized, {
        override,
        oldUrl,
        newUrl,
        mapping: (page) => ({
          oldUrl: page?.url ?? oldUrl,
          newUrl,
          matchType: 'override',
          confidence: CONFIDENCE.override,
          needsReview: false,
          oldTitle: page?.title ?? null,
          newTitle: found?.page.title ?? null,
          note: joinNotes(
            `overrides line ${String(override.line)}`,
            page ? null : 'not in the old inventory',
            missingNote,
          ),
        }),
      });
    }
    if (problems.length > 0) {
      throw new CliError(`Invalid overrides:\n  ${problems.join('\n  ')}`, ExitCode.Usage);
    }
  }

  /** The override for an old URL, marked as used. Each override applies to every URL with its key. */
  take(url: string): CompiledOverride | undefined {
    const keys = urlKeys(url, this.#normalize);
    const found = keys ? this.#byKey.get(keys.normalized) : undefined;
    if (found) this.#used.add(found);
    return found;
  }

  unused(): CompiledOverride[] {
    return [...this.#byKey.values()].filter((override) => !this.#used.has(override));
  }
}

function resolve(value: string, origin: string | null): string | null {
  if (!value.startsWith('/')) return value;
  return origin === null ? null : new URL(value, origin).href;
}

interface Pending {
  readonly page: Page;
  readonly keys: UrlKeys | null;
  readonly reason: UnmappedReason;
  readonly note: string | null;
}

/**
 * Maps every old URL to a new one. Strategies run in order of certainty and
 * the first that finds exactly one new page wins. Old URLs that already
 * redirect inside the site are matched by the page they land on. Rows keep
 * the order of the old input.
 */
export function mapPages(
  oldPages: readonly Page[],
  newPages: readonly Page[],
  options: MapOptions,
): MapResult {
  const index = new TargetIndex(newPages, options.normalize);
  const overrides = new OverrideTable(
    options,
    index,
    primaryOrigin(oldPages),
    primaryOrigin(newPages),
  );
  const context: MatchContext = { index, titles: new TitleIndex(index.targets()), options };
  const oldSuffix = detectTitleSuffix(
    oldPages.map((page) => page.title).filter((title): title is string => title !== null),
  );
  const mappings: Mapping[] = [];
  const pending: Pending[] = [];
  /** New URL for each mapped old path, for fallbacks. */
  const mappedPaths = new Map<string, string>();

  for (const page of oldPages) {
    if (page.outcome === 'redirect_external') {
      pending.push({
        page,
        keys: urlKeys(page.url, options.normalize),
        reason: 'external_redirect',
        note: page.finalUrl === null ? null : `already redirects to ${page.finalUrl}`,
      });
      continue;
    }

    const subject = subjectUrl(page);
    const keys = urlKeys(subject, options.normalize);
    const viaRedirect = subject === page.url ? null : `follows the existing redirect to ${subject}`;
    const override = keys ? overrides.take(page.url) : undefined;
    if (override) {
      mappings.push(override.mapping(page));
      if (keys) addFirst(mappedPaths, keys.segments.join('/'), override.newUrl);
      continue;
    }
    const result: Match | Miss = keys
      ? findMatch(keys, hasContentTitle(page) ? pageTexts(page, oldSuffix) : [], context)
      : { reason: 'no_match', note: 'not a valid URL' };

    if (!isMatch(result)) {
      pending.push({
        page,
        keys,
        reason: result.reason,
        note: joinNotes(oldStatusNote(page), result.note, viaRedirect),
      });
      continue;
    }
    const confidence = Math.round(result.confidence * 100) / 100;
    mappings.push({
      oldUrl: page.url,
      newUrl: result.target.page.url,
      matchType: result.matchType,
      confidence,
      needsReview: confidence < options.reviewThreshold,
      oldTitle: page.title,
      newTitle: result.target.page.title,
      note: joinNotes(result.note ?? null, viaRedirect, oldStatusNote(page)),
    });
    if (keys) addFirst(mappedPaths, keys.segments.join('/'), result.target.page.url);
  }

  // Overrides for URLs the old inventory does not list still become mappings.
  for (const override of overrides.unused()) mappings.push(override.mapping(null));

  const home = index.byPath.get('');
  const unmapped = pending.map((row): Unmapped => {
    const fallback = findFallback(row.keys, mappedPaths, index);
    const homeFallback =
      fallback === null && options.fallbackToHome && home
        ? { url: home.page.url, from: '/' }
        : null;
    const chosen = fallback ?? homeFallback;
    return {
      oldUrl: row.page.url,
      oldStatus: row.page.status,
      oldTitle: row.page.title,
      reason: row.reason,
      suggestedFallback: chosen?.url ?? null,
      fallbackFrom: chosen?.from ?? null,
      note: row.note,
    };
  });

  return {
    mappings,
    unmapped,
    summary: summarize(oldPages.length, index.size, mappings, unmapped),
  };
}

/**
 * The nearest parent section with a home on the new site: first a parent
 * path that was mapped, then a parent path that exists on the new site as is.
 * The root is never used here.
 */
function findFallback(
  keys: UrlKeys | null,
  mappedPaths: ReadonlyMap<string, string>,
  index: TargetIndex,
): { url: string; from: string } | null {
  if (keys === null) return null;
  for (let length = keys.segments.length - 1; length >= 1; length--) {
    const parent = keys.segments.slice(0, length).join('/');
    const mapped = mappedPaths.get(parent);
    if (mapped !== undefined) return { url: mapped, from: `/${parent}` };
    const existing = index.byPath.get(parent);
    if (existing) return { url: existing.page.url, from: `/${parent}` };
  }
  return null;
}

function summarize(
  oldUrls: number,
  newPages: number,
  mappings: readonly Mapping[],
  unmapped: readonly Unmapped[],
): MapSummary {
  const byMatchType = Object.fromEntries(MATCH_TYPES.map((type) => [type, 0])) as Record<
    MatchType,
    number
  >;
  for (const mapping of mappings) byMatchType[mapping.matchType]++;
  const byReason = Object.fromEntries(UNMAPPED_REASONS.map((reason) => [reason, 0])) as Record<
    UnmappedReason,
    number
  >;
  for (const row of unmapped) byReason[row.reason]++;
  return {
    oldUrls,
    newPages,
    mapped: mappings.length,
    needsReview: mappings.filter((mapping) => mapping.needsReview).length,
    unmapped: unmapped.length,
    withFallback: unmapped.filter((row) => row.suggestedFallback !== null).length,
    byMatchType,
    byReason,
  };
}
