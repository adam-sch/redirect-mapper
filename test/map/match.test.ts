import { describe, expect, it } from 'vitest';
import { mapPages } from '../../src/map/match.ts';
import { mapOptions, newPage, oldPage, paths } from './helpers.ts';

describe('mapPages', () => {
  it('prefers an exact path, then a normalized path, then a unique slug', () => {
    const result = mapPages(
      [oldPage('/pricing'), oldPage('/Docs/Setup/'), oldPage('/solutions/retail')],
      [newPage('/pricing'), newPage('/docs/setup'), newPage('/industries/retail')],
      mapOptions(),
    );
    expect(paths(result.mappings).map((row) => [row.oldUrl, row.newUrl, row.matchType])).toEqual([
      ['/pricing', '/pricing', 'exact'],
      ['/Docs/Setup/', '/docs/setup', 'normalized'],
      ['/solutions/retail', '/industries/retail', 'slug'],
    ]);
    expect(result.mappings.map((row) => row.confidence)).toEqual([1, 0.95, 0.8]);
    expect(result.unmapped).toEqual([]);
  });

  it('ignores the origin, so a preview host maps to production paths', () => {
    const result = mapPages(
      [oldPage('/about')],
      [newPage('/about', { url: 'http://localhost:3000/about' })],
      mapOptions(),
    );
    expect(result.mappings[0]?.newUrl).toBe('http://localhost:3000/about');
    expect(result.mappings[0]?.matchType).toBe('exact');
  });

  it('applies the normalize config, such as locale prefixes', () => {
    const result = mapPages(
      [oldPage('/de/pricing')],
      [newPage('/de-de/pricing')],
      mapOptions({}, { localePrefixes: { '/de/': '/de-de/' } }),
    );
    expect(result.mappings[0]?.matchType).toBe('normalized');
  });

  it('matches slugs across accents and percent-encoding', () => {
    const result = mapPages(
      [oldPage('/blog/2022/05/caf%C3%A9-launch-notes')],
      [newPage('/resources/blog/cafe-launch-notes')],
      mapOptions(),
    );
    expect(paths(result.mappings)[0]?.newUrl).toBe('/resources/blog/cafe-launch-notes');
  });

  it('does not match on short or numeric slugs', () => {
    const result = mapPages(
      [oldPage('/blog/page/2'), oldPage('/old/en')],
      [newPage('/resources/blog/2'), newPage('/site/en')],
      mapOptions(),
    );
    expect(result.mappings).toEqual([]);
    expect(result.unmapped.map((row) => row.reason)).toEqual(['no_match', 'no_match']);
  });

  it('settles a shared slug by the closest parent path and flags it for review', () => {
    const result = mapPages(
      [oldPage('/products/object-storage/features')],
      [
        newPage('/platform/edge-cache/features'),
        newPage('/platform/object-storage/features'),
        newPage('/platform/postgres/features'),
      ],
      mapOptions(),
    );
    const [mapping] = paths(result.mappings);
    expect(mapping?.newUrl).toBe('/platform/object-storage/features');
    expect(mapping?.confidence).toBe(0.7);
    expect(mapping?.needsReview).toBe(true);
    expect(mapping?.note).toContain('matches 3 new pages');
  });

  it('leaves a shared slug unmapped when no candidate is closer', () => {
    const result = mapPages(
      [oldPage('/products/edge-cache/features')],
      [newPage('/platform/cdn/features'), newPage('/platform/postgres/features')],
      mapOptions(),
    );
    expect(result.mappings).toEqual([]);
    expect(result.unmapped[0]?.reason).toBe('ambiguous');
    expect(result.unmapped[0]?.note).toBe('slug "features" matches 2 new pages');
  });

  it('only targets new pages that answered 2xx without redirecting', () => {
    const result = mapPages(
      [oldPage('/a-page'), oldPage('/b-page'), oldPage('/c-page')],
      [
        newPage('/a-page', { outcome: 'client_error', status: 404 }),
        newPage('/b-page', { redirected: true, finalUrl: 'https://preview.acme-cloud.example/' }),
        newPage('/c-page', { outcome: null, status: null }),
      ],
      mapOptions(),
    );
    expect(paths(result.mappings).map((row) => row.oldUrl)).toEqual(['/c-page']);
    expect(result.summary.newPages).toBe(1);
  });

  it('matches an old URL that already redirects by the page it lands on', () => {
    const result = mapPages(
      [
        oldPage('/plans', {
          redirected: true,
          finalUrl: 'https://old.acme-cloud.example/pricing',
          title: 'Pricing',
        }),
      ],
      [newPage('/pricing')],
      mapOptions(),
    );
    const [mapping] = paths(result.mappings);
    expect(mapping?.oldUrl).toBe('/plans');
    expect(mapping?.newUrl).toBe('/pricing');
    expect(mapping?.matchType).toBe('exact');
    expect(mapping?.note).toBe('follows the existing redirect to /pricing');
  });

  it('keeps old URLs that redirect to another host out of the mappings', () => {
    const result = mapPages(
      [
        oldPage('/community', {
          outcome: 'redirect_external',
          redirected: true,
          finalUrl: 'https://community.acme-cloud.example/',
        }),
      ],
      [newPage('/community')],
      mapOptions(),
    );
    expect(result.mappings).toEqual([]);
    expect(result.unmapped[0]?.reason).toBe('external_redirect');
    expect(result.unmapped[0]?.note).toBe(
      'already redirects to https://community.acme-cloud.example/',
    );
  });

  it('notes when the old URL answered with an error', () => {
    const result = mapPages(
      [oldPage('/pricing', { outcome: 'client_error', status: 410 })],
      [newPage('/pricing')],
      mapOptions(),
    );
    expect(result.mappings[0]?.note).toBe('old URL answered 410');
  });

  it('flags mappings below the review threshold', () => {
    const result = mapPages(
      [oldPage('/pricing'), oldPage('/solutions/retail')],
      [newPage('/pricing'), newPage('/industries/retail')],
      mapOptions({ reviewThreshold: 0.9 }),
    );
    expect(result.mappings.map((row) => row.needsReview)).toEqual([false, true]);
    expect(result.summary.needsReview).toBe(1);
  });

  describe('fallbacks for unmapped URLs', () => {
    it('suggests the new home of the nearest mapped parent', () => {
      const result = mapPages(
        [oldPage('/blog/'), oldPage('/blog/2019/03/an-old-post')],
        [newPage('/resources/blog')],
        mapOptions(),
      );
      const [row] = paths(result.unmapped);
      expect(row?.oldUrl).toBe('/blog/2019/03/an-old-post');
      expect(row?.suggestedFallback).toBe('/resources/blog');
      expect(row?.fallbackFrom).toBe('/blog');
    });

    it('falls back to a parent path that exists on the new site as is', () => {
      const result = mapPages(
        [oldPage('/resources/roi-calculator')],
        [newPage('/resources')],
        mapOptions(),
      );
      expect(paths(result.unmapped)[0]?.suggestedFallback).toBe('/resources');
    });

    it('never suggests the home page unless fallbackToHome is set', () => {
      const oldPages = [oldPage('/campaign/spring')];
      const newPages = [newPage('/')];
      expect(mapPages(oldPages, newPages, mapOptions()).unmapped[0]?.suggestedFallback).toBe(null);
      const withHome = mapPages(oldPages, newPages, mapOptions({ fallbackToHome: true }));
      expect(paths(withHome.unmapped)[0]?.suggestedFallback).toBe('/');
      expect(withHome.unmapped[0]?.fallbackFrom).toBe('/');
    });
  });

  it('keeps the order of the old input and counts everything in the summary', () => {
    const result = mapPages(
      [oldPage('/z-page'), oldPage('/gone'), oldPage('/a-page')],
      [newPage('/a-page'), newPage('/z-page')],
      mapOptions(),
    );
    expect(paths(result.mappings).map((row) => row.oldUrl)).toEqual(['/z-page', '/a-page']);
    expect(result.summary).toEqual({
      oldUrls: 3,
      newPages: 2,
      mapped: 2,
      needsReview: 0,
      unmapped: 1,
      withFallback: 0,
      byMatchType: { override: 0, exact: 2, normalized: 0, rule: 0, slug: 0, title: 0 },
      byReason: { no_match: 1, ambiguous: 0, external_redirect: 0 },
    });
  });
});
