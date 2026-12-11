const COMBINING_MARKS = /\p{M}+/gu;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Lowercases text and removes accents: "Café" becomes "cafe". */
export function foldText(value: string): string {
  return value.normalize('NFKD').replace(COMBINING_MARKS, '').toLowerCase();
}

/**
 * Turns a path segment into a comparable slug: decoded, accents removed,
 * lowercased, and every run of other characters turned into one hyphen.
 * `caf%C3%A9-launch-notes`, `Cafe_Launch_Notes` and `cafe-launch-notes.html`
 * all become `cafe-launch-notes`.
 */
export function foldSlug(segment: string): string {
  return foldText(safeDecode(segment))
    .replace(/\.[a-z0-9]{1,8}$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

/**
 * A slug specific enough to match on: at least three characters and at least
 * one letter. Page numbers and short codes ("2", "en", "v1") are not.
 */
export function isDistinctiveSlug(slug: string): boolean {
  return slug.length >= 3 && /\p{L}/u.test(slug);
}
