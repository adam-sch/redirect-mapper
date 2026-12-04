/** Statuses that usually mean "try again later". */
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Longest wait accepted from a Retry-After header. */
export const MAX_RETRY_AFTER_MS = 60_000;
/** Longest computed backoff. */
export const MAX_BACKOFF_MS = 30_000;

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

/**
 * Parses a Retry-After header (delay in seconds, or an HTTP date) into
 * milliseconds, capped at {@link MAX_RETRY_AFTER_MS}. Returns null when the
 * header is missing or invalid.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Math.min(Number(trimmed) * 1000, MAX_RETRY_AFTER_MS);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.min(Math.max(date - now, 0), MAX_RETRY_AFTER_MS);
}

/**
 * Exponential backoff with jitter: attempt 0 waits between half and all of
 * `baseMs`, attempt 1 between half and all of `2 * baseMs`, and so on.
 */
export function backoffDelay(
  attempt: number,
  baseMs: number,
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(baseMs * 2 ** attempt, MAX_BACKOFF_MS);
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}
