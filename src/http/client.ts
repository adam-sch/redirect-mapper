import { setTimeout as sleep } from 'node:timers/promises';
import pLimit from 'p-limit';
import type { LimitFunction } from 'p-limit';
import type { HttpConfig } from '../config/schema.ts';
import type { Logger } from '../io.ts';
import { HostGate } from './rate-gate.ts';
import { backoffDelay, isRetryableStatus, parseRetryAfter } from './retry.ts';

export type FetchErrorCode = 'timeout' | 'network_error';

/** A request that failed after all retries without an HTTP response. */
export class FetchError extends Error {
  readonly code: FetchErrorCode;
  readonly url: string;

  constructor(code: FetchErrorCode, url: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FetchError';
    this.code = code;
    this.url = url;
  }
}

export interface ResponseContext {
  readonly response: Response;
  /** Aborts when the request times out; pass it on while reading the body. */
  readonly signal: AbortSignal;
}

export interface ClientResult<T> {
  readonly url: string;
  readonly status: number;
  readonly headers: Headers;
  readonly value: T;
  readonly attempts: number;
}

export interface RequestOptions {
  readonly accept?: string;
  /** Extra request headers, such as a preview deployment's bypass token. */
  readonly headers?: Readonly<Record<string, string>>;
}

export const ACCEPT_HTML = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8';
export const ACCEPT_XML = 'application/xml,text/xml;q=0.9,*/*;q=0.8';
export const ACCEPT_TEXT = 'text/plain,*/*;q=0.8';

export type HttpClientOptions = Pick<
  HttpConfig,
  'userAgent' | 'concurrency' | 'delayMs' | 'timeoutMs' | 'retries' | 'retryBaseDelayMs'
>;

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause;
  if (cause instanceof Error) {
    const code = (cause as NodeJS.ErrnoException).code;
    return code ? `${code}: ${cause.message}` : cause.message;
  }
  return error.message;
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * The only way the tool talks to servers. Every request goes through a
 * global concurrency limit and a per-host delay, has a timeout that also
 * covers reading the body, and is retried with backoff after network errors,
 * timeouts, 429 and 5xx responses. Redirects are never followed
 * automatically; callers see each hop.
 */
export class HttpClient {
  readonly gate: HostGate;
  readonly #options: HttpClientOptions;
  readonly #limit: LimitFunction;
  readonly #logger: Logger;
  #requestCount = 0;

  constructor(options: HttpClientOptions, logger: Logger) {
    this.#options = options;
    this.#limit = pLimit(options.concurrency);
    this.gate = new HostGate(options.delayMs);
    this.#logger = logger;
  }

  /** Number of HTTP requests sent so far, retries included. */
  get requestCount(): number {
    return this.#requestCount;
  }

  /**
   * Sends a GET request and hands the response to `handle`, which reads (or
   * cancels) the body. `handle` runs inside the concurrency slot and the
   * timeout. Throws {@link FetchError} when no response arrives.
   */
  async request<T>(
    url: string,
    handle: (context: ResponseContext) => Promise<T>,
    options: RequestOptions = {},
  ): Promise<ClientResult<T>> {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      const canRetry = attempt < this.#options.retries;
      const outcome = await this.#limit(async () => {
        await this.gate.wait(host);
        this.#requestCount++;
        const signal = AbortSignal.timeout(this.#options.timeoutMs);
        try {
          const response = await fetch(url, {
            redirect: 'manual',
            signal,
            headers: {
              ...options.headers,
              'User-Agent': this.#options.userAgent,
              Accept: options.accept ?? ACCEPT_HTML,
            },
          });
          if (canRetry && isRetryableStatus(response.status)) {
            await response.body?.cancel();
            return {
              retry: true as const,
              reason: `HTTP ${response.status}`,
              retryAfter: parseRetryAfter(response.headers.get('retry-after')),
            };
          }
          const value = await handle({ response, signal });
          return {
            retry: false as const,
            result: {
              url,
              status: response.status,
              headers: response.headers,
              value,
              attempts: attempt + 1,
            },
          };
        } catch (error) {
          if (error instanceof FetchError) throw error;
          const code: FetchErrorCode = isTimeout(error) ? 'timeout' : 'network_error';
          const message =
            code === 'timeout'
              ? `timed out after ${this.#options.timeoutMs} ms`
              : describeError(error);
          if (canRetry) return { retry: true as const, reason: message, retryAfter: null };
          throw new FetchError(code, url, message, { cause: error });
        }
      });

      if (!outcome.retry) return outcome.result;
      const wait = outcome.retryAfter ?? backoffDelay(attempt, this.#options.retryBaseDelayMs);
      this.#logger.debug(`retrying ${url} in ${wait} ms (${outcome.reason})`);
      await sleep(wait);
    }
  }
}
