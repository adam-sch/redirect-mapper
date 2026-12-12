import { urlIdentity } from '../url/normalize.ts';
import type { ExportRow } from './load.ts';

export type RedirectStatus = 301 | 302 | 307 | 308;
export const REDIRECT_STATUSES: readonly RedirectStatus[] = [301, 302, 307, 308];

/** One redirect, ready for a host format. */
export interface Redirect {
  /** Old path and query, as requested on the old site (case kept). */
  readonly from: string;
  /** Host of the old URL, for formats that match on host. */
  readonly fromHost: string;
  /** New path and query on the target site, or an absolute URL on another site. */
  readonly to: string;
  /** The target as an absolute URL. */
  readonly toUrl: string;
  readonly status: RedirectStatus;
}

export interface BuildOptions {
  readonly status: RedirectStatus;
  /** Export rows still flagged for review. */
  readonly includeReview: boolean;
  /**
   * Origin of the new site in production, such as https://www.example.com.
   * Targets on the inventoried new origin (often a preview) are rewritten to
   * it. When null, the new URLs' own origin is kept.
   */
  readonly origin: string | null;
}

export interface Conflict {
  readonly from: string;
  readonly kept: string;
  readonly dropped: string;
}

export interface BuildResult {
  readonly redirects: readonly Redirect[];
  /** Rows whose old and new path are the same, so no redirect is needed. */
  readonly unchanged: number;
  /** Those old paths, once each, in input order. */
  readonly unchangedPaths: readonly string[];
  /** Rows left out because they need review. */
  readonly skippedForReview: number;
  /** Rows whose old path already appeared; the first one wins. */
  readonly duplicates: number;
  /** Duplicates that pointed somewhere else than the row kept. */
  readonly conflicts: readonly Conflict[];
  /** Redirects whose target was itself redirected, now pointed at the end of the chain. */
  readonly flattened: number;
  /** Old paths left out because following their targets leads back to them. */
  readonly loops: readonly string[];
}

/** The origin most of the URLs share. */
function primaryOrigin(urls: readonly string[]): string | null {
  const counts = new Map<string, number>();
  let best: string | null = null;
  let bestCount = 0;
  for (const url of urls) {
    const origin = new URL(url).origin;
    const value = (counts.get(origin) ?? 0) + 1;
    counts.set(origin, value);
    if (value > bestCount) {
      best = origin;
      bestCount = value;
    }
  }
  return best;
}

function pathAndQuery(url: string): string {
  const parsed = new URL(urlIdentity(url));
  return `${parsed.pathname}${parsed.search}`;
}

interface Draft {
  from: string;
  fromHost: string;
  /** Path and query when on the target site, else null. */
  toPath: string | null;
  toUrl: string;
}

/**
 * Turns mappings into redirects. Old paths are kept exactly as requested
 * (only RFC 3986 equivalences applied), because a server matches what the
 * browser sends. Rows that need no redirect are dropped, the first row wins
 * for each old path, and chains are flattened so every redirect takes one
 * hop. Order follows the input.
 */
export function buildRedirects(rows: readonly ExportRow[], options: BuildOptions): BuildResult {
  const newOrigin = primaryOrigin(rows.map((row) => row.newUrl));
  const targetOrigin = options.origin ?? newOrigin;

  let unchanged = 0;
  const unchangedPaths = new Set<string>();
  let skippedForReview = 0;
  let duplicates = 0;
  const conflicts: Conflict[] = [];
  const drafts = new Map<string, Draft>();

  for (const row of rows) {
    if (row.needsReview && !options.includeReview) {
      skippedForReview++;
      continue;
    }
    const from = pathAndQuery(row.oldUrl);
    const newUrl = new URL(urlIdentity(row.newUrl));
    const onTargetSite = newUrl.origin === newOrigin;
    const toPath = onTargetSite ? `${newUrl.pathname}${newUrl.search}` : null;
    const toUrl =
      onTargetSite && targetOrigin !== null ? `${targetOrigin}${toPath ?? ''}` : newUrl.href;

    if (toPath === from) {
      unchanged++;
      unchangedPaths.add(from);
      continue;
    }
    const existing = drafts.get(from);
    if (existing) {
      duplicates++;
      if (existing.toUrl !== toUrl) conflicts.push({ from, kept: existing.toUrl, dropped: toUrl });
      continue;
    }
    drafts.set(from, { from, fromHost: new URL(row.oldUrl).host, toPath, toUrl });
  }

  // Flatten chains: when a target path is itself redirected, follow it to the
  // end, so each old URL takes one hop. A cycle means no final page exists.
  let flattened = 0;
  const loops: string[] = [];
  const redirects: Redirect[] = [];
  for (const draft of drafts.values()) {
    let current = draft;
    const seen = new Set([draft.from]);
    let loop = false;
    while (current.toPath !== null) {
      const next = drafts.get(current.toPath);
      if (!next) break;
      if (seen.has(next.from)) {
        loop = true;
        break;
      }
      seen.add(next.from);
      current = next;
    }
    if (loop) {
      loops.push(draft.from);
      continue;
    }
    if (current !== draft) flattened++;
    redirects.push({
      from: draft.from,
      fromHost: draft.fromHost,
      to: current.toPath ?? current.toUrl,
      toUrl: current.toUrl,
      status: options.status,
    });
  }

  return {
    redirects,
    unchanged,
    unchangedPaths: [...unchangedPaths],
    skippedForReview,
    duplicates,
    conflicts,
    flattened,
    loops,
  };
}
