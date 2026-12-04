import { lowercaseOutsideEscapes, normalizePercentEncoding } from './encoding.ts';

export type TrailingSlashPolicy = 'strip' | 'add' | 'keep';

export interface LocaleRewrite {
  readonly from: readonly string[];
  readonly to: readonly string[];
}

export interface PathOptions {
  readonly lowercase: boolean;
  readonly trailingSlash: TrailingSlashPolicy;
  /** Lowercased file names that are removed from the end of a path. */
  readonly indexFiles: ReadonlySet<string>;
  readonly collapseSlashes: boolean;
  /** Sorted longest `from` first. */
  readonly localePrefixes: readonly LocaleRewrite[];
}

const FILE_LIKE = /\.[A-Za-z0-9]{1,8}$/;

/** Splits a path into segments, ignoring the leading slash. */
export function pathSegments(path: string): string[] {
  const trimmed = path.startsWith('/') ? path.slice(1) : path;
  return trimmed === '' ? [] : trimmed.split('/');
}

/**
 * Prepares a path written by a person (in config) for comparison with
 * normalized paths: resolves it as a URL path, normalizes escapes, applies
 * lowercase when enabled and returns its non-empty segments.
 */
export function prepareConfigSegments(path: string, lowercase: boolean): string[] {
  let pathname = normalizePercentEncoding(new URL(path, 'http://config.invalid').pathname);
  if (lowercase) pathname = lowercaseOutsideEscapes(pathname);
  return pathSegments(pathname).filter((segment) => segment !== '');
}

/**
 * Removes "." and ".." segments from an absolute path (RFC 3986 section
 * 5.2.4). URL parsers normally do this, but some versions miss segments that
 * follow a segment starting with a dot (for example `/x/.a/.`), so the
 * normalizer does not rely on them.
 */
export function removeDotSegments(path: string): string {
  const input = pathSegments(path);
  const output: string[] = [];
  input.forEach((segment, index) => {
    const last = index === input.length - 1;
    if (segment === '.' || segment === '..') {
      if (segment === '..') output.pop();
      if (last) output.push('');
      return;
    }
    output.push(segment);
  });
  return `/${output.join('/')}`;
}

function startsWithSegments(segments: readonly string[], prefix: readonly string[]): boolean {
  if (prefix.length === 0 || prefix.length > segments.length) return false;
  return prefix.every((segment, index) => segments[index] === segment);
}

function popTrailingEmpty(segments: string[]): boolean {
  let popped = false;
  while (segments.length > 0 && segments[segments.length - 1] === '') {
    segments.pop();
    popped = true;
  }
  return popped;
}

/**
 * Normalizes an already-parsed URL pathname (non-ASCII percent-encoded).
 * The steps run in a fixed order so that normalizing twice gives the same
 * result as normalizing once:
 *
 * 1. percent-encoding normalization and dot-segment removal
 * 2. optional lowercase (outside escapes)
 * 3. optional collapse of empty segments (`//`)
 * 4. removal of trailing index files such as `index.html`
 * 5. locale-prefix rewrites
 * 6. the trailing-slash policy
 */
export function normalizePath(pathname: string, options: PathOptions): string {
  let path = removeDotSegments(normalizePercentEncoding(pathname));
  if (options.lowercase) path = lowercaseOutsideEscapes(path);

  let segments = pathSegments(path);
  let trailing = path.length > 1 && path.endsWith('/');
  if (options.collapseSlashes) segments = segments.filter((segment) => segment !== '');
  if (popTrailingEmpty(segments)) trailing = true;

  if (options.indexFiles.size > 0) {
    for (;;) {
      const last = segments.at(-1);
      if (last === undefined || !options.indexFiles.has(last.toLowerCase())) break;
      segments.pop();
      popTrailingEmpty(segments);
      trailing = true;
    }
  }

  // Rewrites repeat until none applies, so removing a prefix ("/en/" to "/")
  // also handles what it exposes. The config schema guarantees this ends: a
  // rewrite to a non-empty target never matches again, and a rewrite to an
  // empty target always makes the path shorter.
  for (let guard = segments.length + 1; guard > 0; guard--) {
    const rewrite = options.localePrefixes.find((candidate) =>
      startsWithSegments(segments, candidate.from),
    );
    if (!rewrite) break;
    segments = [...rewrite.to, ...segments.slice(rewrite.from.length)];
  }

  if (segments.length === 0) return '/';
  const joined = `/${segments.join('/')}`;
  switch (options.trailingSlash) {
    case 'strip':
      return joined;
    case 'add':
      return FILE_LIKE.test(segments.at(-1) ?? '') ? joined : `${joined}/`;
    case 'keep':
      return trailing ? `${joined}/` : joined;
  }
}
