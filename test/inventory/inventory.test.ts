import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { beforeAll, describe, expect, it } from 'vitest';
import { OLD_SITE_TRAPS as T } from '../../fixtures/acme-cloud/old-site.ts';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import type { InventoryRecord } from '../../src/inventory/record.ts';
import { runInventory } from '../../src/inventory/run.ts';
import type { InventoryResult } from '../../src/inventory/run.ts';
import type { ConfigInput } from '../../src/config/schema.ts';
import { silentLogger } from '../../src/io.ts';
import { stableOrigin, testConfig, useFixtureServer } from '../helpers/fixture.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

const server = useFixtureServer({ site: 'old', scale: 'small', slowMs: 1500 });
const tempDir = useTempDirs();
const FIXED_TIME = Date.parse('2026-01-15T09:00:00Z');
const OLD_ORIGIN = 'https://old.acme-cloud.example';

interface InventoryFile {
  urls: InventoryRecord[];
  summary: InventoryResult['summary'];
  sitemaps: { url: string; error: string | null }[];
}

async function inventory(
  inputs: string[],
  overrides: ConfigInput = {},
  extra: { inputType?: 'auto' | 'list'; base?: string } = {},
): Promise<{ csv: string; json: InventoryFile; jsonText: string; result: InventoryResult }> {
  const dir = await tempDir();
  const result = await runInventory({
    inputs,
    inputType: extra.inputType ?? 'auto',
    base: extra.base,
    config: testConfig(overrides),
    csvPath: 'out.csv',
    jsonPath: 'out.json',
    io: captureIo(dir),
    logger: silentLogger,
    now: () => FIXED_TIME,
  });
  const csv = await readFile(path.join(dir, 'out.csv'), 'utf8');
  const jsonText = await readFile(path.join(dir, 'out.json'), 'utf8');
  return { csv, jsonText, json: JSON.parse(jsonText) as InventoryFile, result };
}

describe('inventory of the old fixture site', () => {
  let csv: string;
  let json: InventoryFile;
  let jsonText: string;
  let byPath: Map<string, InventoryRecord>;

  beforeAll(async () => {
    ({ csv, json, jsonText } = await inventory([server().url('/sitemap.xml')], {
      inventory: { crawlDepth: 2 },
    }));
    byPath = new Map(json.urls.map((record) => [new URL(record.url).pathname, record]));
  });

  it('matches the CSV and JSON snapshots', async () => {
    await expect(stableOrigin(csv, server(), OLD_ORIGIN)).toMatchFileSnapshot(
      '../__snapshots__/inventory-old-small.csv',
    );
    await expect(stableOrigin(jsonText, server(), OLD_ORIGIN)).toMatchFileSnapshot(
      '../__snapshots__/inventory-old-small.json',
    );
  });

  it('writes one CSV row per JSON record', () => {
    const rows = parse<Record<string, string>>(csv, { columns: true });
    expect(rows).toHaveLength(json.urls.length);
    expect(rows.map((row) => row.url)).toEqual(json.urls.map((record) => record.url));
  });

  it('follows redirect chains and records each hop', () => {
    expect(byPath.get(T.chain)).toMatchObject({
      outcome: 'ok',
      status: 301,
      finalUrl: server().url('/pricing'),
      finalStatus: 200,
      redirects: [
        { status: 301, location: server().url(T.chainMiddle) },
        { status: 301, location: server().url('/pricing') },
      ],
    });
    expect(byPath.get(T.temporaryRedirect)?.redirects[0]?.status).toBe(302);
  });

  it('detects loops, long chains and broken redirects', () => {
    expect(byPath.get(T.loop)?.outcome).toBe('redirect_loop');
    expect(byPath.get(T.tooManyRedirects)).toMatchObject({ outcome: 'too_many_redirects' });
    expect(byPath.get(T.tooManyRedirects)?.redirects).toHaveLength(11);
    expect(byPath.get(T.missingLocation)?.outcome).toBe('invalid_redirect');
  });

  it('does not follow redirects off the site', () => {
    expect(byPath.get(T.externalRedirect)).toMatchObject({
      outcome: 'redirect_external',
      finalUrl: 'https://community.acme-cloud.example/',
      finalStatus: null,
    });
  });

  it('records case mismatches as found', () => {
    expect(byPath.get(T.caseRedirect)).toMatchObject({
      outcome: 'ok',
      status: 301,
      finalUrl: server().url('/company/about-us'),
    });
    expect(byPath.get(T.caseNotFound)).toMatchObject({ outcome: 'client_error', status: 404 });
  });

  it('records errors, retries flaky pages and times out slow ones', () => {
    expect(byPath.get(T.gone)).toMatchObject({ outcome: 'client_error', status: 410 });
    expect(byPath.get(T.serverError)).toMatchObject({ outcome: 'server_error', status: 500 });
    expect(byPath.get(T.flaky)).toMatchObject({ outcome: 'ok', status: 200 });
    expect(byPath.get(T.rateLimited)).toMatchObject({ outcome: 'ok', status: 200 });
    expect(byPath.get(T.slow)).toMatchObject({
      outcome: 'timeout',
      error: 'timed out after 500 ms',
    });
  });

  it('flags noindex from meta tags and X-Robots-Tag headers', () => {
    expect(byPath.get(T.noindexMeta)).toMatchObject({
      noindex: true,
      metaRobots: 'noindex, follow',
    });
    expect(byPath.get(T.noindexHeader)).toMatchObject({ noindex: true, xRobotsTag: 'noindex' });
    expect(byPath.get('/pricing')?.noindex).toBe(false);
  });

  it('respects robots.txt and never requests disallowed URLs', () => {
    expect(byPath.get(T.robotsDisallowed)?.outcome).toBe('robots_disallowed');
    expect(server().requests.some((request) => request.url.startsWith('/internal/'))).toBe(false);
    expect(server().requests.some((request) => request.url.startsWith('/search'))).toBe(false);
  });

  it('finds pages missing from the sitemap by following links', () => {
    for (const trap of [T.leadership, T.paginationPage, T.datasheetPdf, T.linkedRedirect]) {
      expect(byPath.get(trap)).toMatchObject({ source: 'crawl', inSitemap: false, depth: 1 });
    }
    expect(byPath.get('/blog/page/3')).toMatchObject({ source: 'crawl', depth: 2 });
    expect(json.summary.notInSitemap).toBeGreaterThanOrEqual(5);
  });

  it('strips tracking parameters from links and skips nofollow pages', () => {
    expect([...byPath.keys()].some((p) => p.includes('utm_'))).toBe(false);
    expect(json.urls.some((record) => record.url.includes('utm_'))).toBe(false);
    expect(byPath.has('/legal/terms/archive')).toBe(false);
  });

  it('treats escapes that differ only in hex case as one URL', () => {
    const cafe = json.urls.filter((record) => record.url.includes('caf'));
    expect(cafe).toHaveLength(1);
    expect(cafe[0]).toMatchObject({ source: 'sitemap', outcome: 'ok' });
  });

  it('records SEO fields', () => {
    expect(byPath.get(T.canonicalElsewhere)?.canonical).toBe(server().url('/products/edge-cache'));
    expect(byPath.get(T.missingTitle)).toMatchObject({
      title: null,
      h1: 'Data Processing Addendum',
    });
    expect(byPath.get(T.missingH1)).toMatchObject({ h1: null, h1Count: 0 });
    expect(byPath.get(T.multipleH1)).toMatchObject({ h1: 'Contact', h1Count: 2 });
    expect(byPath.get(T.pdfInSitemap)).toMatchObject({
      contentType: 'application/pdf',
      title: null,
    });
  });

  it('records sitemap problems', () => {
    expect(json.sitemaps.find((s) => s.url.endsWith(T.brokenSitemap))?.error).toBe('HTTP 404');
    expect(json.summary.sitemapErrors).toBe(2);
  });
});

describe('inventory output order', () => {
  it('does not depend on concurrency', async () => {
    const one = await inventory([server().url('/sitemap.xml')], {
      http: { concurrency: 1, timeoutMs: 200, retries: 0 },
      inventory: { crawlDepth: 1 },
    });
    const many = await inventory([server().url('/sitemap.xml')], {
      http: { concurrency: 8, timeoutMs: 200, retries: 0 },
      inventory: { crawlDepth: 1 },
    });
    expect(many.csv).toBe(one.csv);
  });
});

describe('inventory inputs', () => {
  it('discovers sitemaps through robots.txt when given a site URL', async () => {
    const { json } = await inventory([server().url('/')], {
      inventory: { exclude: ['^/(resources|partners)/'] },
    });
    expect(json.sitemaps[0]?.url).toBe(server().url('/sitemap.xml'));
    expect(json.urls.length).toBeGreaterThan(40);
  });

  it('reads URL lists and resolves paths with a base URL', async () => {
    const file = path.join(await tempDir(), 'top-pages.csv');
    await writeFile(file, 'Page path,Views\n/pricing,10\n/company/about-us,5\n/never-linked,1\n');
    const { json } = await inventory([file], {}, { base: server().origin });
    expect(json.urls.map((r) => [new URL(r.url).pathname, r.source, r.outcome])).toEqual([
      ['/pricing', 'list', 'ok'],
      ['/company/about-us', 'list', 'ok'],
      ['/never-linked', 'list', 'client_error'],
    ]);
  });

  it('applies include and exclude patterns and the URL cap', async () => {
    const { json } = await inventory([server().url('/sitemap.xml')], {
      inventory: { include: ['^/blog/'], exclude: ['/category/'], maxUrls: 5 },
    });
    expect(json.urls).toHaveLength(5);
    expect(json.urls.every((r) => r.url.includes('/blog/') && !r.url.includes('/category/'))).toBe(
      true,
    );
  });

  it('fails clearly when no URLs are found', async () => {
    await expect(
      inventory([server().url('/sitemap.xml')], { inventory: { include: ['^/nothing-matches$'] } }),
    ).rejects.toThrow('No URLs found');
  });
});

describe('inventory command', () => {
  it('exits with 1 when --fail-on conditions match, and 0 otherwise', async () => {
    const dir = await tempDir();
    const io = captureIo(dir);
    const args = [
      'inventory',
      server().url('/sitemap.xml'),
      '--delay',
      '0',
      '--timeout',
      '300',
      '--retries',
      '0',
      '-q',
    ];
    expect(await run([...args, '--fail-on', 'loop,5xx'], io)).toBe(ExitCode.Findings);
    expect(io.err()).toContain('--fail-on loop: 1 found');
    expect(
      await run([...args, '--fail-on', 'noindex', '--exclude', '^/(thank-you|landing/)'], io),
    ).toBe(ExitCode.Ok);
    expect(await run([...args], io)).toBe(ExitCode.Ok);
    const csv = await readFile(path.join(dir, 'inventory.csv'), 'utf8');
    expect(csv.startsWith('url,normalized_url,source')).toBe(true);
  });

  it('exits with 3 when the output cannot be written', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'blocker'), '');
    const io = captureIo(dir);
    const args = [
      'inventory',
      server().url('/sitemap.xml'),
      '--csv',
      'blocker/out.csv',
      '--include',
      '^/legal/',
      '-q',
    ];
    expect(await run(args, io)).toBe(ExitCode.Failure);
    expect(io.err()).toMatch(/error: Cannot write blocker\/out\.csv/);
  });

  it('rejects unknown --fail-on conditions as a usage error', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['inventory', server().url('/sitemap.xml'), '--fail-on', 'typo'], io)).toBe(
      ExitCode.Usage,
    );
    expect(io.err()).toContain('Unknown condition "typo"');
  });

  it('can stream CSV to stdout', async () => {
    const io = captureIo(await tempDir());
    const code = await run(
      [
        'inventory',
        server().url('/sitemap.xml'),
        '--csv',
        '-',
        '--delay',
        '0',
        '--timeout',
        '300',
        '-q',
        '--include',
        '^/legal/',
      ],
      io,
    );
    expect(code).toBe(ExitCode.Ok);
    expect(io.out().trimEnd().split('\r\n')).toHaveLength(5);
  });
});

describe('inventory with robots.txt unreachable', () => {
  const unreachable = useFixtureServer({ site: 'old', scale: 'small', robots: 'unreachable' });

  it('fetches nothing but the sitemaps, unless robots.txt is ignored', async () => {
    const respectful = await inventory([unreachable().url('/sitemap.xml')]);
    expect(respectful.json.summary.outcomes.robots_disallowed).toBe(respectful.json.summary.total);

    const ignoring = await inventory([unreachable().url('/sitemap.xml')], {
      inventory: { robots: 'ignore', include: ['^/legal/'] },
    });
    expect(ignoring.json.urls.every((r) => r.outcome === 'ok')).toBe(true);
  });
});
