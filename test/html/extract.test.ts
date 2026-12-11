import { describe, expect, it } from 'vitest';
import { createPageExtractor, hasNofollow, hasNoindex } from '../../src/html/extract.ts';

function extract(html: string, url = 'https://acme-cloud.example/docs/intro', collectLinks = true) {
  const extractor = createPageExtractor(url, { collectLinks });
  // Feed in small chunks to exercise streaming.
  for (let i = 0; i < html.length; i += 7) extractor.write(html.slice(i, i + 7));
  return extractor.end();
}

describe('createPageExtractor', () => {
  it('extracts title, first h1, canonical and robots', () => {
    const page = extract(`<!doctype html><html><head>
      <TITLE>  Intro &amp; setup
        | Acme Cloud </TITLE>
      <link rel="alternate canonical" href="/docs/intro/">
      <meta name="ROBOTS" content="noindex">
      <meta name="robots" content="nofollow">
      </head><body>
      <svg><title>Icon</title></svg>
      <h1>Getting <em>started</em></h1><h1>Second</h1>
      </body></html>`);
    expect(page).toMatchObject({
      title: 'Intro & setup | Acme Cloud',
      h1: 'Getting started',
      h1Count: 2,
      canonical: 'https://acme-cloud.example/docs/intro/',
      metaRobots: 'noindex, nofollow',
    });
  });

  it('ignores <title> inside inline SVG', () => {
    expect(extract('<svg><title>Icon</title></svg><p>No title</p>').title).toBeNull();
  });

  it('returns nulls for missing fields', () => {
    expect(extract('<p>hello</p>')).toEqual({
      title: null,
      h1: null,
      h1Count: 0,
      canonical: null,
      metaRobots: null,
      links: [],
    });
  });

  it('resolves links against <base href>, drops fragments and non-http links', () => {
    const page = extract(`<base href="https://acme-cloud.example/en/">
      <a href="pricing#plans">Pricing</a>
      <a href="/about">About</a>
      <a href="mailto:hello@acme-cloud.example">Mail</a>
      <a href="javascript:void(0)">JS</a>
      <area href="https://other.example/x">
      <a>No href</a>`);
    expect(page.links).toEqual([
      'https://acme-cloud.example/en/pricing',
      'https://acme-cloud.example/about',
      'https://other.example/x',
    ]);
  });

  it('skips link collection when not crawling', () => {
    expect(extract('<a href="/a">A</a>', undefined, false).links).toEqual([]);
  });
});

describe('robots directives', () => {
  it('detects noindex in meta values and X-Robots-Tag headers', () => {
    expect(hasNoindex('noindex, follow')).toBe(true);
    expect(hasNoindex('NONE')).toBe(true);
    expect(hasNoindex('googlebot: noindex')).toBe(true);
    expect(hasNoindex('index, follow')).toBe(false);
    expect(hasNoindex(null)).toBe(false);
  });

  it('detects nofollow', () => {
    expect(hasNofollow('noindex,nofollow')).toBe(true);
    expect(hasNofollow('none')).toBe(true);
    expect(hasNofollow('noindex')).toBe(false);
  });
});
