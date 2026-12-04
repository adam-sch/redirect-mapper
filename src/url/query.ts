import { decodeQueryComponent, normalizePercentEncoding } from './encoding.ts';
import type { NameMatcher } from './patterns.ts';

export interface QueryOptions {
  /** When set, only parameters whose name matches are kept. */
  readonly allow: NameMatcher | null;
  /** Parameters whose name matches are removed. Ignored when `allow` is set. */
  readonly drop: NameMatcher;
  /** Sort parameters by name. Repeated names keep their relative order. */
  readonly sort: boolean;
}

interface QueryPair {
  readonly raw: string;
  readonly name: string;
}

/**
 * Normalizes a raw query string (with or without the leading `?`). The raw
 * text of each kept parameter is preserved apart from percent-encoding
 * normalization, so `+`, bare keys and repeated keys survive unchanged.
 * Returns the query without a leading `?`, or an empty string.
 */
export function normalizeQuery(search: string, options: QueryOptions): string {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (raw === '') return '';

  const pairs: QueryPair[] = [];
  for (const piece of raw.split('&')) {
    if (piece === '') continue;
    const eq = piece.indexOf('=');
    const rawName = eq === -1 ? piece : piece.slice(0, eq);
    const name = decodeQueryComponent(rawName);
    const keep = options.allow ? options.allow(name) : !options.drop(name);
    if (keep) pairs.push({ raw: normalizePercentEncoding(piece), name });
  }

  if (options.sort) {
    // Array.prototype.sort is stable, so repeated names keep their order.
    pairs.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  return pairs.map((pair) => pair.raw).join('&');
}
