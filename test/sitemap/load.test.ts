import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { HttpClient } from '../../src/http/client.ts';
import { silentLogger } from '../../src/io.ts';
import { loadSitemaps } from '../../src/sitemap/load.ts';
import { TEST_USER_AGENT, useFixtureServer } from '../helpers/fixture.ts';
import { useTempDirs } from '../helpers/temp.ts';

const server = useFixtureServer({ site: 'old', scale: 'full' });
const tempDir = useTempDirs();
const client = (): HttpClient =>
  new HttpClient(
    {
      userAgent: TEST_USER_AGENT,
      concurrency: 4,
      delayMs: 0,
      timeoutMs: 2000,
      retries: 0,
      retryBaseDelayMs: 10,
    },
    silentLogger,
  );

describe('loadSitemaps', () => {
  it('walks nested and gzipped sitemaps and records failures', async () => {
    const { sitemaps, urls } = await loadSitemaps(
      [server().url('/sitemap.xml')],
      client(),
      silentLogger,
    );
    const byPath = new Map(
      sitemaps.map((s) => [new URL(s.url).pathname + (s.parent ? '' : ' (root)'), s]),
    );

    expect(byPath.get('/sitemap.xml (root)')).toMatchObject({
      kind: 'sitemapindex',
      childCount: 7,
      error: null,
    });
    expect(byPath.get('/sitemaps/resources-index.xml')).toMatchObject({
      kind: 'sitemapindex',
      childCount: 4,
    });
    // Served as application/gzip: detected from the magic bytes.
    expect(byPath.get('/sitemaps/blog.xml.gz')).toMatchObject({
      kind: 'urlset',
      compressed: true,
      error: null,
    });
    // Served with Content-Encoding: gzip: fetch decompresses it on the wire.
    expect(byPath.get('/sitemaps/docs.xml')).toMatchObject({
      kind: 'urlset',
      compressed: false,
      error: null,
    });
    expect(byPath.get('/sitemaps/legacy.xml')).toMatchObject({ status: 404, error: 'HTTP 404' });

    // The nested index lists the root index again; it is not loaded twice.
    const cycle = sitemaps.filter((s) => s.url === server().url('/sitemap.xml'));
    expect(cycle).toHaveLength(2);
    expect(cycle[1]?.error).toMatch(/more than once/);

    expect(urls.length).toBeGreaterThan(1150);
    expect(urls.length).toBeLessThan(1250);
    expect(urls.some((u) => u.loc === server().url('/pricing'))).toBe(true);
    expect(urls.some((u) => u.loc === server().url('/'))).toBe(true);
  });

  it('reads local sitemap files, gzipped or not', async () => {
    const dir = await tempDir();
    const xml = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://acme-cloud.example/a</loc></url>
      <url><loc>/relative-is-skipped</loc></url>
      <url><loc>mailto:hello@acme-cloud.example</loc></url>
    </urlset>`;
    await writeFile(path.join(dir, 'sitemap.xml.gz'), gzipSync(xml));
    await writeFile(path.join(dir, 'plain.xml'), xml);
    const { sitemaps, urls } = await loadSitemaps(
      [path.join(dir, 'sitemap.xml.gz'), path.join(dir, 'plain.xml')],
      client(),
      silentLogger,
    );
    expect(sitemaps.map((s) => [s.compressed, s.urlCount])).toEqual([
      [true, 1],
      [false, 1],
    ]);
    expect(urls.map((u) => u.loc)).toEqual([
      'https://acme-cloud.example/a',
      'https://acme-cloud.example/a',
    ]);
  });

  it('reports files that are not sitemaps', async () => {
    const { sitemaps, urls } = await loadSitemaps(
      [server().url('/company/about-us')],
      client(),
      silentLogger,
    );
    expect(urls).toEqual([]);
    expect(sitemaps[0]?.error).toBe('not a sitemap (root element: html)');
  });
});
