import { describe, expect, it } from 'vitest';
import { HttpClient } from '../../src/http/client.ts';
import { silentLogger } from '../../src/io.ts';
import { RobotsCache } from '../../src/robots/robots.ts';
import { TEST_USER_AGENT, useFixtureServer } from '../helpers/fixture.ts';

const http = { concurrency: 2, delayMs: 0, timeoutMs: 1000, retries: 0, retryBaseDelayMs: 10 };

function cache(
  userAgent = TEST_USER_AGENT,
  respect = true,
): { robots: RobotsCache; client: HttpClient } {
  const client = new HttpClient({ ...http, userAgent }, silentLogger);
  return {
    client,
    robots: new RobotsCache(client, { respect, respectCrawlDelay: true, userAgent }, silentLogger),
  };
}

describe('RobotsCache with a robots.txt', () => {
  const server = useFixtureServer({ site: 'old', scale: 'small' });

  it('applies the rules for the user agent product token', async () => {
    const { robots } = cache();
    expect(await robots.isAllowed(server().url('/pricing'))).toBe(true);
    expect(await robots.isAllowed(server().url('/internal/preview-pricing'))).toBe(false);
    expect(await robots.isAllowed(server().url('/search?q=x'))).toBe(false);

    const bad = cache('BadBot/2.0').robots;
    expect(await bad.isAllowed(server().url('/pricing'))).toBe(false);
  });

  it('fetches robots.txt once per origin and reports its sitemaps', async () => {
    const { robots } = cache();
    const before = server().requests.filter((r) => r.url === '/robots.txt').length;
    await Promise.all([robots.isAllowed(server().url('/a')), robots.isAllowed(server().url('/b'))]);
    const info = await robots.info(server().origin);
    expect(server().requests.filter((r) => r.url === '/robots.txt').length).toBe(before + 1);
    expect(info).toMatchObject({
      outcome: 'parsed',
      status: 200,
      sitemaps: [server().url('/sitemap.xml')],
    });
  });

  it('allows everything when robots rules are ignored, without fetching robots.txt', async () => {
    const { robots } = cache(TEST_USER_AGENT, false);
    const before = server().requests.length;
    expect(await robots.isAllowed(server().url('/internal/preview-pricing'))).toBe(true);
    expect(server().requests).toHaveLength(before);
  });
});

describe('RobotsCache without a robots.txt (404)', () => {
  const server = useFixtureServer({ site: 'old', scale: 'small', robots: 'missing' });

  it('allows everything', async () => {
    const { robots } = cache();
    expect(await robots.isAllowed(server().url('/internal/preview-pricing'))).toBe(true);
    expect((await robots.info(server().origin)).outcome).toBe('missing');
  });
});

describe('RobotsCache when robots.txt redirects too often', () => {
  const server = useFixtureServer({ site: 'old', scale: 'small', robots: 'redirect-loop' });

  it('treats robots.txt as unavailable after five redirects', async () => {
    const { robots } = cache();
    const before = server().requests.length;
    expect(await robots.isAllowed(server().url('/internal/preview-pricing'))).toBe(true);
    expect((await robots.info(server().origin)).outcome).toBe('missing');
    expect(server().requests.length - before).toBe(6);
  });
});

describe('RobotsCache when robots.txt is unreachable (503)', () => {
  const server = useFixtureServer({ site: 'old', scale: 'small', robots: 'unreachable' });

  it('disallows everything, as RFC 9309 requires', async () => {
    const { robots } = cache();
    expect(await robots.isAllowed(server().url('/pricing'))).toBe(false);
    expect((await robots.info(server().origin)).outcome).toBe('unreachable');
  });
});

describe('RobotsCache with a Crawl-delay', () => {
  const server = useFixtureServer({ site: 'old', scale: 'small', crawlDelay: 0.3 });

  it('raises the per-host delay', async () => {
    const { robots, client } = cache();
    await robots.isAllowed(server().url('/pricing'));
    expect(client.gate.delayFor(new URL(server().origin).host)).toBe(300);
    expect((await robots.info(server().origin)).crawlDelaySeconds).toBe(0.3);
  });
});
