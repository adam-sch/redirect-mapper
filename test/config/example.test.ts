import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config/load.ts';
import { compileNormalizeOptions, normalizeUrl } from '../../src/url/normalize.ts';

describe('examples/redirect-mapper.config.json', () => {
  it('is valid and does what the README says', async () => {
    const text = await readFile(
      new URL('../../examples/redirect-mapper.config.json', import.meta.url),
      'utf8',
    );
    const config = parseConfig(JSON.parse(text));
    expect(config.inventory.crawlDepth).toBe(2);
    const normalize = compileNormalizeOptions(config.normalize);
    expect(
      normalizeUrl('http://acme-cloud.example/DE/Products/Edge-Cache/?utm_source=x', normalize),
    ).toBe('https://www.acme-cloud.example/de-de/products/edge-cache');
  });
});
