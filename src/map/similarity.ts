import { foldText } from './text.ts';

/** Separators sites put between a page title and the site name. */
const SEPARATOR = /\s+(?:[|·•–—-]|::)\s+/;

/**
 * The site-name suffix most titles share ("| Acme Cloud"), or null when no
 * suffix appears in at least `share` of the titles. Detected per site,
 * because the old and new sites may brand titles differently.
 */
export function detectTitleSuffix(titles: readonly string[], share = 0.3): string | null {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const parts = title.split(SEPARATOR);
    if (parts.length < 2) continue;
    const suffix = parts.at(-1)?.trim() ?? '';
    if (suffix !== '') counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [suffix, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && suffix < best)) {
      best = suffix;
      bestCount = count;
    }
  }
  return best !== null && bestCount >= 2 && bestCount >= titles.length * share ? best : null;
}

/** Removes a detected suffix and the separator before it. */
export function stripTitleSuffix(title: string, suffix: string | null): string {
  if (suffix === null) return title;
  const parts = title.split(SEPARATOR);
  if (parts.length < 2 || parts.at(-1)?.trim() !== suffix) return title;
  const match = [...title.matchAll(new RegExp(SEPARATOR, 'g'))].at(-1);
  return match?.index === undefined ? title : title.slice(0, match.index);
}

/** Lowercase, no accents, words separated by single spaces. */
export function comparableText(value: string): string {
  return foldText(value)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Words of comparable text worth indexing: three letters or more, or any number. */
export function indexTokens(text: string): string[] {
  return [...new Set(text.split(' ').filter((word) => word.length >= 3 || /\d/.test(word)))];
}

function bigrams(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const padded = ` ${text} `;
  for (let i = 0; i < padded.length - 1; i++) {
    const gram = padded.slice(i, i + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

/**
 * Sørensen–Dice coefficient over character bigrams, from 0 (nothing shared)
 * to 1 (identical). Tolerant of small edits and word order changes, which
 * is what renamed pages tend to have.
 */
export function diceSimilarity(a: string, b: string): number {
  if (a === b) return a === '' ? 0 : 1;
  if (a === '' || b === '') return 0;
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  let total = 0;
  for (const [gram, count] of left) {
    shared += Math.min(count, right.get(gram) ?? 0);
    total += count;
  }
  for (const count of right.values()) total += count;
  return (2 * shared) / total;
}
