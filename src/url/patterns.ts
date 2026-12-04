export type NameMatcher = (name: string) => boolean;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a list of names into a case-insensitive matcher. A `*` in a pattern
 * matches any run of characters, so `utm_*` matches `utm_source` and
 * `utm_campaign`.
 */
export function compileNameMatcher(patterns: readonly string[]): NameMatcher {
  if (patterns.length === 0) return () => false;
  const source = patterns
    .map((pattern) => pattern.split('*').map(escapeRegExp).join('.*'))
    .join('|');
  const regex = new RegExp(`^(?:${source})$`, 'i');
  return (name) => regex.test(name);
}
