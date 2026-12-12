import { describe, expect, it } from 'vitest';
import type { ExportRow } from '../../src/export/load.ts';
import { buildRedirects } from '../../src/export/redirects.ts';
import type { BuildOptions } from '../../src/export/redirects.ts';

const OLD = 'https://old.acme.example';
const NEW = 'https://preview.acme.example';

function row(from: string, to: string, needsReview = false): ExportRow {
  return {
    oldUrl: from.startsWith('http') ? from : `${OLD}${from}`,
    newUrl: to.startsWith('http') ? to : `${NEW}${to}`,
    needsReview,
    line: 0,
  };
}

const options: BuildOptions = { status: 301, includeReview: false, origin: null };

describe('buildRedirects', () => {
  it('turns mappings into path redirects on the new site', () => {
    const result = buildRedirects(
      [row('/products/', '/platform'), row('/blog/', '/resources/blog')],
      options,
    );
    expect(result.redirects).toEqual([
      {
        from: '/products/',
        fromHost: 'old.acme.example',
        to: '/platform',
        toUrl: `${NEW}/platform`,
        status: 301,
      },
      {
        from: '/blog/',
        fromHost: 'old.acme.example',
        to: '/resources/blog',
        toUrl: `${NEW}/resources/blog`,
        status: 301,
      },
    ]);
  });

  it('keeps the case and query of the old URL, which the server must match', () => {
    const result = buildRedirects([row('/Company/About-Us?ref=nav', '/about')], options);
    expect(result.redirects[0]?.from).toBe('/Company/About-Us?ref=nav');
  });

  it('skips URLs whose path did not change', () => {
    const result = buildRedirects(
      [row('/pricing', '/pricing'), row('/docs/a/', '/docs/a')],
      options,
    );
    expect(result.unchanged).toBe(1);
    expect(result.redirects.map((redirect) => redirect.from)).toEqual(['/docs/a/']);
  });

  it('leaves out mappings that need review unless asked', () => {
    const rows = [row('/a-page', '/b-page', true), row('/c-page', '/d-page')];
    expect(buildRedirects(rows, options).redirects).toHaveLength(1);
    expect(buildRedirects(rows, options).skippedForReview).toBe(1);
    expect(buildRedirects(rows, { ...options, includeReview: true }).redirects).toHaveLength(2);
  });

  it('keeps the first mapping of an old path and reports conflicting duplicates', () => {
    const result = buildRedirects(
      [row('/a-page', '/b-page'), row('/a-page', '/b-page'), row('/a-page', '/c-page')],
      options,
    );
    expect(result.redirects).toHaveLength(1);
    expect(result.duplicates).toBe(2);
    expect(result.conflicts).toEqual([
      { from: '/a-page', kept: `${NEW}/b-page`, dropped: `${NEW}/c-page` },
    ]);
  });

  it('flattens chains so every redirect takes one hop', () => {
    const result = buildRedirects(
      [row('/plans', '/pricing-2023'), row('/pricing-2023', '/pricing'), row('/promo', '/plans')],
      options,
    );
    expect(result.redirects.map((redirect) => [redirect.from, redirect.to])).toEqual([
      ['/plans', '/pricing'],
      ['/pricing-2023', '/pricing'],
      ['/promo', '/pricing'],
    ]);
    expect(result.flattened).toBe(2);
  });

  it('leaves out redirects that loop', () => {
    const result = buildRedirects(
      [row('/events', '/webinars'), row('/webinars', '/events'), row('/talks', '/events')],
      options,
    );
    expect(result.redirects).toEqual([]);
    expect(result.loops).toEqual(['/events', '/webinars', '/talks']);
  });

  it('rewrites targets to the production origin and keeps other hosts absolute', () => {
    const result = buildRedirects(
      [row('/about', '/company'), row('/forum', 'https://community.acme.example/')],
      { ...options, origin: 'https://www.acme.example', status: 308 },
    );
    expect(result.redirects).toEqual([
      expect.objectContaining({
        to: '/company',
        toUrl: 'https://www.acme.example/company',
        status: 308,
      }),
      expect.objectContaining({
        to: 'https://community.acme.example/',
        toUrl: 'https://community.acme.example/',
      }),
    ]);
  });
});
