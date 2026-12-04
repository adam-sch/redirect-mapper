import type { NormalizeConfig } from '../config/schema.ts';
import { normalizePercentEncoding } from './encoding.ts';
import { compileNameMatcher } from './patterns.ts';
import { normalizePath, prepareConfigSegments, removeDotSegments } from './path.ts';
import type { LocaleRewrite, PathOptions } from './path.ts';
import { normalizeQuery } from './query.ts';
import type { QueryOptions } from './query.ts';

export interface NormalizeOptions extends PathOptions {
  readonly query: QueryOptions;
  readonly protocol: 'keep' | 'https' | 'http';
  /** Host (or host:port) aliases mapped to their canonical host. */
  readonly hostAliases: ReadonlyMap<string, string>;
}

function canonicalHost(host: string): string {
  return new URL(`http://${host}`).host;
}

/**
 * Turns the `normalize` section of a validated config into the compiled
 * options used by {@link normalizeUrl}. The config schema has already checked
 * the rules that keep normalization idempotent.
 */
export function compileNormalizeOptions(config: NormalizeConfig): NormalizeOptions {
  const localePrefixes: LocaleRewrite[] = Object.entries(config.localePrefixes)
    .map(([from, to]) => ({
      from: prepareConfigSegments(from, config.lowercase),
      to: prepareConfigSegments(to, config.lowercase),
    }))
    .sort((a, b) => b.from.length - a.from.length);

  return {
    lowercase: config.lowercase,
    trailingSlash: config.trailingSlash,
    indexFiles: new Set(config.indexFiles.map((name) => name.toLowerCase())),
    collapseSlashes: config.collapseSlashes,
    localePrefixes,
    query: {
      allow: config.query.allow ? compileNameMatcher(config.query.allow) : null,
      drop: compileNameMatcher(config.query.drop),
      sort: config.query.sort,
    },
    protocol: config.protocol,
    hostAliases: new Map(
      Object.entries(config.hostAliases).map(([alias, target]) => [
        canonicalHost(alias),
        canonicalHost(target),
      ]),
    ),
  };
}

/**
 * Normalizes an absolute http(s) URL into a comparison key. The fragment and
 * any credentials are always removed. Throws a TypeError for input that is
 * not an absolute http(s) URL.
 */
export function normalizeUrl(input: string | URL, options: NormalizeOptions): string {
  const url = new URL(input);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError(`Unsupported URL scheme: ${url.protocol}`);
  }

  let protocol = url.protocol;
  if (options.protocol !== 'keep') protocol = `${options.protocol}:`;

  let host = url.host;
  const alias = options.hostAliases.get(url.host) ?? options.hostAliases.get(url.hostname);
  if (alias !== undefined) {
    host = alias.includes(':') || url.port === '' ? alias : `${alias}:${url.port}`;
  }
  // Re-parse so a default port left over from a protocol or host change is dropped.
  const origin = new URL(`${protocol}//${host}`).origin;

  const path = normalizePath(url.pathname, options);
  const query = normalizeQuery(url.search, options.query);
  return `${origin}${path}${query === '' ? '' : `?${query}`}`;
}

/** Like {@link normalizeUrl}, but returns `null` instead of throwing. */
export function tryNormalizeUrl(input: string | URL, options: NormalizeOptions): string | null {
  try {
    return normalizeUrl(input, options);
  } catch {
    return null;
  }
}

/** The normalized path and query of a URL, without its origin. */
export function toPathKey(input: string | URL, options: NormalizeOptions): string {
  const normalized = new URL(normalizeUrl(input, options));
  return `${normalized.pathname}${normalized.search}`;
}

/** Removes the fragment from a URL. Used for de-duplicating fetches. */
export function withoutFragment(input: string | URL): string {
  const url = new URL(input);
  url.hash = '';
  return url.href;
}

/**
 * A key for "is this the same resource?" that only applies equivalences every
 * server must honor (RFC 3986): no fragment, normalized percent-encoding and
 * no dot segments.
 * Used to de-duplicate requests and detect redirect loops. Unlike
 * {@link normalizeUrl}, it never changes case, slashes or query parameters.
 */
export function urlIdentity(input: string | URL): string {
  const url = new URL(input);
  url.hash = '';
  url.pathname = removeDotSegments(normalizePercentEncoding(url.pathname));
  url.search = normalizePercentEncoding(url.search);
  return url.href;
}
