import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { mapPages } from '../../src/map/match.ts';
import {
  comparableText,
  detectTitleSuffix,
  diceSimilarity,
  indexTokens,
  stripTitleSuffix,
} from '../../src/map/similarity.ts';
import { mapOptions, newPage, oldPage, paths } from './helpers.ts';

describe('detectTitleSuffix', () => {
  it('finds the site name most titles end with', () => {
    expect(
      detectTitleSuffix(['Pricing | Acme Cloud', 'Blog | Acme Cloud', 'Docs - Acme', 'Home']),
    ).toBe('Acme Cloud');
  });

  it('returns null when too few titles share a suffix', () => {
    expect(detectTitleSuffix(['Pricing | Acme Cloud', 'Blog', 'Docs', 'Home', 'About'])).toBeNull();
    expect(detectTitleSuffix([])).toBeNull();
  });
});

describe('stripTitleSuffix', () => {
  it.each([
    ['Pricing | Acme Cloud', 'Pricing'],
    ['Plans – Pricing — Acme Cloud', 'Plans – Pricing'],
    ['Acme Cloud | Acme Cloud', 'Acme Cloud'],
    ['Pricing | Acme', 'Pricing | Acme'],
    ['Acme Cloud', 'Acme Cloud'],
    ['Docs-Acme Cloud', 'Docs-Acme Cloud'],
  ])('%s becomes %s', (title, expected) => {
    expect(stripTitleSuffix(title, 'Acme Cloud')).toBe(expected);
  });
});

describe('comparableText', () => {
  it('folds case, accents and punctuation', () => {
    expect(comparableText('Café: Launch Notes (2022)!')).toBe('cafe launch notes 2022');
  });
});

describe('indexTokens', () => {
  it('keeps words of three letters or more and every number', () => {
    expect(indexTokens('safer deploys in practice part 2 v2 2')).toEqual([
      'safer',
      'deploys',
      'practice',
      'part',
      '2',
      'v2',
    ]);
  });
});

describe('diceSimilarity', () => {
  it('scores identical text 1 and unrelated text near 0', () => {
    expect(diceSimilarity('edge cache features', 'edge cache features')).toBe(1);
    expect(diceSimilarity('edge cache', 'billing')).toBeLessThan(0.2);
    expect(diceSimilarity('', '')).toBe(0);
  });

  it('tolerates small edits and reordering', () => {
    expect(diceSimilarity('edge cache features', 'features of edge cache')).toBeGreaterThan(0.8);
    expect(diceSimilarity('acme cloud for retail', 'acme cloud for retailers')).toBeGreaterThan(
      0.85,
    );
  });

  it('is symmetric and between 0 and 1', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const score = diceSimilarity(a, b);
        expect(score).toBe(diceSimilarity(b, a));
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe('mapPages by title', () => {
  it('matches a renamed URL by its title, ignoring each site suffix', () => {
    const result = mapPages(
      [
        oldPage('/products/', { title: 'Products | Acme Cloud' }),
        oldPage('/pricing', { title: 'Pricing | Acme Cloud' }),
      ],
      [
        newPage('/platform', { title: 'Products — Acme' }),
        newPage('/plans', { title: 'Pricing — Acme' }),
      ],
      mapOptions(),
    );
    expect(paths(result.mappings)).toEqual([
      expect.objectContaining({
        oldUrl: '/products/',
        newUrl: '/platform',
        matchType: 'title',
        confidence: 0.85,
        needsReview: false,
        note: 'title similarity 1.00',
      }),
      expect.objectContaining({ oldUrl: '/pricing', newUrl: '/plans', matchType: 'title' }),
    ]);
  });

  it('compares H1s too', () => {
    const result = mapPages(
      [oldPage('/company/team', { title: null, h1: 'Our leadership team' })],
      [newPage('/about/people', { title: 'People', h1: 'Our leadership team' })],
      mapOptions(),
    );
    expect(result.mappings[0]?.matchType).toBe('title');
  });

  it('flags weaker matches for review and ignores those below titleMinSimilarity', () => {
    const oldPages = [oldPage('/products/edge-cache/faq', { title: 'Edge Cache FAQ' })];
    const newPages = [newPage('/platform/edge-cache', { title: 'Edge Cache' })];
    const result = mapPages(oldPages, newPages, mapOptions());
    expect(result.mappings[0]?.needsReview).toBe(true);
    expect(result.mappings[0]?.confidence).toBeLessThan(0.8);
    expect(mapPages(oldPages, newPages, mapOptions({ titleMinSimilarity: 0.95 })).mappings).toEqual(
      [],
    );
  });

  it('leaves the URL unmapped when titles tie', () => {
    const result = mapPages(
      [oldPage('/events/live', { title: 'Acme Cloud Live' })],
      [
        newPage('/webinars/live-1', { title: 'Acme Cloud Live' }),
        newPage('/webinars/live-6', { title: 'Acme Cloud Live' }),
      ],
      mapOptions(),
    );
    expect(result.unmapped[0]?.reason).toBe('ambiguous');
    expect(result.unmapped[0]?.note).toBe('title matches 2 new pages equally (1.00)');
  });

  it('does not use the titles of old error pages', () => {
    const result = mapPages(
      [oldPage('/missing', { outcome: 'client_error', status: 404, title: 'Page not found' })],
      [newPage('/help/not-found', { title: 'Page not found' })],
      mapOptions(),
    );
    expect(result.mappings).toEqual([]);
  });

  it('finds a title whose only distinctive word is a number', () => {
    const newPages = Array.from({ length: 1200 }, (_, i) =>
      newPage(`/posts/${String(i)}`, { title: `Safer Deploys in Practice, part ${String(i)}` }),
    );
    const result = mapPages(
      [oldPage('/blog/safer', { title: 'Safer Deploys in Practice, part 7' })],
      newPages,
      mapOptions(),
    );
    expect(paths(result.mappings)[0]?.newUrl).toBe('/posts/7');
  });

  it('runs after every path-based strategy', () => {
    const result = mapPages(
      [oldPage('/pricing', { title: 'Contact us' })],
      [newPage('/pricing', { title: 'Pricing' }), newPage('/contact', { title: 'Contact us' })],
      mapOptions(),
    );
    expect(result.mappings[0]?.matchType).toBe('exact');
  });
});
