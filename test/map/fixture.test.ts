import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog } from '../../fixtures/acme-cloud/catalog.ts';
import type { ConfigInput } from '../../src/config/schema.ts';
import { runInventory } from '../../src/inventory/run.ts';
import { silentLogger } from '../../src/io.ts';
import type { MapFile } from '../../src/map/format.ts';
import { runMap } from '../../src/map/run.ts';
import { urlIdentity } from '../../src/url/normalize.ts';
import { testConfig, useFixtureServer } from '../helpers/fixture.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

// Maps the small old fixture site to the small new one with the example
// config and overrides, then scores the result against the catalog, which
// records each page's real new path.

const oldServer = useFixtureServer({ site: 'old', scale: 'small', slowMs: 50 });
const newServer = useFixtureServer({ site: 'new', scale: 'small' });
const tempDir = useTempDirs();
const OLD_ORIGIN = 'https://old.acme-cloud.example';
const NEW_ORIGIN = 'https://www.acme-cloud.example';
const EXAMPLES = path.resolve(import.meta.dirname, '../../examples');

function pathOf(url: string): string {
  const { pathname, search } = new URL(urlIdentity(url));
  return `${pathname}${search}`;
}

describe('map of the Acme Cloud fixture sites', () => {
  let dir: string;
  let map: MapFile;
  let stable: (text: string) => string;

  beforeAll(async () => {
    dir = await tempDir();
    const example = JSON.parse(
      await readFile(path.join(EXAMPLES, 'redirect-mapper.config.json'), 'utf8'),
    ) as ConfigInput;
    const config = testConfig({
      inventory: { crawlDepth: 2 },
      normalize: { localePrefixes: example.normalize?.localePrefixes ?? {} },
      map: example.map ?? {},
    });
    const io = captureIo(dir);
    for (const [server, name] of [
      [oldServer(), 'old.json'],
      [newServer(), 'new.json'],
    ] as const) {
      await runInventory({
        inputs: [server.url('/sitemap.xml')],
        inputType: 'auto',
        base: undefined,
        config,
        csvPath: null,
        jsonPath: name,
        io,
        logger: silentLogger,
      });
    }
    await runMap({
      oldFile: 'old.json',
      newFile: 'new.json',
      overridesFile: path.join(EXAMPLES, 'acme-cloud-overrides.csv'),
      config,
      csvPath: 'map.csv',
      unmappedPath: 'unmapped.csv',
      jsonPath: 'map.json',
      io,
      logger: silentLogger,
    });
    stable = (text) =>
      text
        .replaceAll(oldServer().origin, OLD_ORIGIN)
        .replaceAll(newServer().origin, NEW_ORIGIN)
        .replaceAll(EXAMPLES, 'examples');
    map = JSON.parse(stable(await readFile(path.join(dir, 'map.json'), 'utf8'))) as MapFile;
  }, 60_000);

  it('matches the CSV and JSON snapshots', async () => {
    for (const name of ['map.csv', 'unmapped.csv', 'map.json']) {
      const text = stable(await readFile(path.join(dir, name), 'utf8'));
      await expect(text).toMatchFileSnapshot(`../__snapshots__/${name.replace('.', '-small.')}`);
    }
  });

  it('agrees with the catalog on every mapping that does not need review', () => {
    const catalog = new Map(
      buildCatalog('small')
        .filter((entry) => entry.oldPath !== null)
        .map((entry) => [pathOf(`${OLD_ORIGIN}${entry.oldPath ?? ''}`), entry.newPath]),
    );
    const wrong: string[] = [];
    let checked = 0;
    for (const row of map.mappings) {
      const expected = catalog.get(pathOf(row.oldUrl));
      if (expected === undefined) continue; // a trap URL, not a catalog page
      checked++;
      const actual = pathOf(row.newUrl);
      if (expected !== actual && !row.needsReview) {
        wrong.push(`${pathOf(row.oldUrl)} → ${actual}, expected ${String(expected)}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(50);
  });

  it('maps every catalog page that still exists, apart from known gaps', () => {
    const mapped = new Set(map.mappings.map((row) => pathOf(row.oldUrl)));
    const missing = buildCatalog('small')
      .filter((entry) => entry.oldPath !== null && entry.newPath !== null)
      .map((entry) => pathOf(`${OLD_ORIGIN}${entry.oldPath ?? ''}`))
      .filter((oldPath) => !mapped.has(oldPath));
    expect(missing).toEqual([]);
  });

  it('suggests a fallback, never the home page, for pages that were dropped', () => {
    const fallbacks = new Map(map.unmapped.map((row) => [pathOf(row.oldUrl), row]));
    const post = [...fallbacks.keys()].find((key) => key.startsWith('/blog/2019/'));
    expect(post && fallbacks.get(post)?.suggestedFallback).toBe(`${NEW_ORIGIN}/resources/blog`);
    for (const row of map.unmapped) expect(row.suggestedFallback).not.toBe(`${NEW_ORIGIN}/`);
  });
});
