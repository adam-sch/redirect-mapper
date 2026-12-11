import { describe, expect, it } from 'vitest';
import { FetchError, HttpClient } from '../../src/http/client.ts';
import type { HttpClientOptions } from '../../src/http/client.ts';
import { silentLogger } from '../../src/io.ts';
import { TEST_USER_AGENT, useFixtureServer } from '../helpers/fixture.ts';

const server = useFixtureServer({ site: 'large', count: 200, slowMs: 400 });
const slowServer = useFixtureServer({ site: 'old', scale: 'small', slowMs: 400 });

const base: HttpClientOptions = {
  userAgent: TEST_USER_AGENT,
  concurrency: 4,
  delayMs: 0,
  timeoutMs: 2000,
  retries: 2,
  retryBaseDelayMs: 10,
};

async function status(client: HttpClient, url: string): Promise<number> {
  const result = await client.request(url, async ({ response }) => {
    await response.body?.cancel();
  });
  return result.status;
}

describe('HttpClient', () => {
  it('sends the configured user agent and does not follow redirects', async () => {
    const client = new HttpClient(base, silentLogger);
    const before = slowServer().requests.length;
    expect(await status(client, slowServer().url('/plans'))).toBe(301);
    const request = slowServer().requests.at(before);
    expect(request?.userAgent).toBe(TEST_USER_AGENT);
    expect(slowServer().requests).toHaveLength(before + 1);
  });

  it('never has more than `concurrency` requests in flight', async () => {
    const client = new HttpClient({ ...base, concurrency: 3 }, silentLogger);
    const urls = Array.from({ length: 60 }, (_, i) => server().url(`/p/${i + 1}`));
    const statuses = await Promise.all(urls.map((url) => status(client, url)));
    expect(statuses.every((code) => code === 200)).toBe(true);
    expect(server().maxInFlight()).toBeLessThanOrEqual(3);
  });

  it('spaces requests to the same host by the delay', async () => {
    const client = new HttpClient({ ...base, concurrency: 4, delayMs: 40 }, silentLogger);
    const before = server().requests.length;
    await Promise.all(
      Array.from({ length: 6 }, (_, i) => status(client, server().url(`/p/${i + 1}`))),
    );
    const times = server()
      .requests.slice(before)
      .map((request) => request.at);
    expect(times).toHaveLength(6);
    // Request starts are reserved 40 ms apart; allow some slack for a busy machine.
    expect((times.at(-1) ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(5 * 40 - 25);
  });

  it('retries 503 responses with backoff and returns the eventual success', async () => {
    const client = new HttpClient(base, silentLogger);
    const result = await client.request(
      slowServer().url('/resources/library'),
      async ({ response }) => {
        await response.body?.cancel();
      },
    );
    expect(result.status).toBe(200);
    expect(result.attempts).toBe(3);
  });

  it('honors Retry-After on 429', async () => {
    const client = new HttpClient(base, silentLogger);
    const started = performance.now();
    expect(await status(client, slowServer().url('/status'))).toBe(200);
    expect(performance.now() - started).toBeGreaterThanOrEqual(950);
  });

  it('returns the last response when retries run out', async () => {
    const client = new HttpClient({ ...base, retries: 1 }, silentLogger);
    expect(await status(client, slowServer().url('/partners/directory'))).toBe(500);
  });

  it('times out slow responses and reports a timeout after retries', async () => {
    const client = new HttpClient({ ...base, timeoutMs: 100, retries: 1 }, silentLogger);
    const error = await status(client, slowServer().url('/resources/roi-calculator')).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).code).toBe('timeout');
  });

  it('reports connection failures as network errors', async () => {
    const client = new HttpClient({ ...base, retries: 0 }, silentLogger);
    const error = await status(client, 'http://127.0.0.1:9/').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).code).toBe('network_error');
  });
});
