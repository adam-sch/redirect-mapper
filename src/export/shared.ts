/** Helpers shared by the host formats. */

/** Redirects a format will write, and what it found on the way. */
export interface Plan<T> {
  readonly entries: readonly T[];
  readonly warnings: readonly string[];
  readonly notes: readonly string[];
}

export function splitQuery(from: string): { path: string; query: string } {
  const index = from.indexOf('?');
  return index === -1
    ? { path: from, query: '' }
    : { path: from.slice(0, index), query: from.slice(index + 1) };
}

export function pathOf(target: string): string {
  return target.startsWith('/') ? splitQuery(target).path : new URL(target).pathname;
}

export function count(value: number, word: string): string {
  return `${value.toLocaleString('en-US')} ${word}${value === 1 ? '' : 's'}`;
}

export function withoutSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * The path as servers match it after decoding percent escapes, or null when
 * it does not decode.
 */
export function decodePath(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}
