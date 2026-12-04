import { describe, expect, it } from 'vitest';
import {
  MAX_BACKOFF_MS,
  MAX_RETRY_AFTER_MS,
  backoffDelay,
  isRetryableStatus,
  parseRetryAfter,
} from '../../src/http/retry.ts';

describe('retry helpers', () => {
  it('retries throttling and server errors only', () => {
    for (const status of [408, 429, 500, 502, 503, 504])
      expect(isRetryableStatus(status)).toBe(true);
    for (const status of [200, 301, 400, 401, 403, 404, 410, 501])
      expect(isRetryableStatus(status)).toBe(false);
  });

  it('parses Retry-After seconds and dates, with a cap', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('3', now)).toBe(3000);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000);
    expect(parseRetryAfter('Wed, 31 Dec 2025 23:59:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('86400', now)).toBe(MAX_RETRY_AFTER_MS);
    expect(parseRetryAfter('soon', now)).toBeNull();
    expect(parseRetryAfter(null, now)).toBeNull();
  });

  it('backs off exponentially with jitter between half and all of the window', () => {
    expect(backoffDelay(0, 500, () => 0)).toBe(250);
    expect(backoffDelay(0, 500, () => 1)).toBe(500);
    expect(backoffDelay(2, 500, () => 0)).toBe(1000);
    expect(backoffDelay(2, 500, () => 1)).toBe(2000);
    expect(backoffDelay(20, 500, () => 1)).toBe(MAX_BACKOFF_MS);
  });
});
