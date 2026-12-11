import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config/load.ts';
import { runInventory } from '../../src/inventory/run.ts';
import { silentLogger } from '../../src/io.ts';
import { compileNormalizeOptions, normalizeUrl } from '../../src/url/normalize.ts';
import { testConfig, useFixtureServer } from '../helpers/fixture.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

const COUNT = 10_000;
const server = useFixtureServer({ site: 'large', count: COUNT });
const tempDir = useTempDirs();

// Budgets are deliberately loose: they catch accidental quadratic behavior or
// buffering, not small regressions, and must pass on a busy 2-core CI runner.
describe(`performance with ${COUNT.toLocaleString('en-US')} URLs`, () => {
  it('inventories every URL with bounded memory', async () => {
    const dir = await tempDir();
    let peakHeap = 0;
    const sampler = setInterval(() => {
      peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
    }, 50);
    const started = performance.now();
    const result = await runInventory({
      inputs: [server().url('/sitemap.xml')],
      inputType: 'auto',
      config: testConfig({ http: { concurrency: 16, timeoutMs: 10_000, retries: 0 } }),
      csvPath: 'large.csv',
      jsonPath: 'large.json',
      io: captureIo(dir),
      logger: silentLogger,
    });
    const elapsed = performance.now() - started;
    clearInterval(sampler);

    expect(result.summary.total).toBe(COUNT);
    expect(result.summary.outcomes.ok).toBe(COUNT);
    expect(result.sitemaps.filter((s) => s.compressed)).toHaveLength(1);

    const csv = await readFile(path.join(dir, 'large.csv'), 'utf8');
    expect(csv.trimEnd().split('\r\n')).toHaveLength(COUNT + 1);
    const json = JSON.parse(await readFile(path.join(dir, 'large.json'), 'utf8')) as {
      urls: unknown[];
    };
    expect(json.urls).toHaveLength(COUNT);

    const csvBytes = (await stat(path.join(dir, 'large.csv'))).size;
    process.stdout.write(
      `[perf] inventory: ${COUNT} URLs in ${(elapsed / 1000).toFixed(1)} s ` +
        `(${Math.round(COUNT / (elapsed / 1000))} URLs/s), peak heap ${(peakHeap / 1024 / 1024).toFixed(0)} MB, ` +
        `CSV ${(csvBytes / 1024 / 1024).toFixed(1)} MB\n`,
    );
    expect(elapsed).toBeLessThan(90_000);
    expect(peakHeap).toBeLessThan(400 * 1024 * 1024);
  });

  it('normalizes 10,000 URLs quickly', () => {
    const options = compileNormalizeOptions(
      parseConfig({ normalize: { localePrefixes: { '/de/': '/de-de/' }, protocol: 'https' } })
        .normalize,
    );
    const urls = Array.from(
      { length: COUNT },
      (_, i) =>
        `http://Acme-Cloud.example/DE/Blog/${2019 + (i % 7)}/${i}/index.html?utm_source=x&page=${i % 3}#top`,
    );
    const started = performance.now();
    const keys = new Set(urls.map((url) => normalizeUrl(url, options)));
    const elapsed = performance.now() - started;
    process.stdout.write(`[perf] normalizeUrl: ${COUNT} URLs in ${elapsed.toFixed(0)} ms\n`);
    expect(keys.size).toBe(COUNT);
    expect(elapsed).toBeLessThan(5_000);
  });
});
