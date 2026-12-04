import { describe, expect, it } from 'vitest';
import { createSitemapParser } from '../../src/sitemap/parse.ts';

function parse(xml: string, chunkSize = xml.length) {
  const parser = createSitemapParser();
  for (let i = 0; i < xml.length; i += chunkSize) parser.write(xml.slice(i, i + chunkSize));
  return parser.end();
}

const URLSET = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>
      https://acme-cloud.example/
    </loc>
    <lastmod>2026-01-02</lastmod>
    <image:image><image:loc>https://acme-cloud.example/logo.png</image:loc></image:image>
  </url>
  <url><loc><![CDATA[https://acme-cloud.example/pricing?plan=team&term=year]]></loc></url>
  <url><loc>https://acme-cloud.example/search?q=a&amp;page=2</loc></url>
  <url><loc>   </loc></url>
</urlset>`;

describe('createSitemapParser', () => {
  it('reads <loc> and <lastmod> from a urlset', () => {
    expect(parse(URLSET)).toEqual({
      kind: 'urlset',
      root: 'urlset',
      entries: [
        { loc: 'https://acme-cloud.example/', lastmod: '2026-01-02' },
        { loc: 'https://acme-cloud.example/pricing?plan=team&term=year', lastmod: null },
        { loc: 'https://acme-cloud.example/search?q=a&page=2', lastmod: null },
      ],
    });
  });

  it('gives the same result when fed one character at a time', () => {
    expect(parse(URLSET, 1)).toEqual(parse(URLSET));
  });

  it('reads a sitemap index', () => {
    const xml = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>https://acme-cloud.example/a.xml</loc></sitemap>
      <sitemap><loc>https://acme-cloud.example/b.xml.gz</loc><lastmod>2026-02-03</lastmod></sitemap>
    </sitemapindex>`;
    expect(parse(xml)).toMatchObject({
      kind: 'sitemapindex',
      entries: [
        { loc: 'https://acme-cloud.example/a.xml', lastmod: null },
        { loc: 'https://acme-cloud.example/b.xml.gz', lastmod: '2026-02-03' },
      ],
    });
  });

  it('handles a prefixed sitemap namespace', () => {
    const xml = `<sm:urlset xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sm:url><sm:loc>https://acme-cloud.example/x</sm:loc></sm:url>
    </sm:urlset>`;
    expect(parse(xml).entries).toEqual([{ loc: 'https://acme-cloud.example/x', lastmod: null }]);
  });

  it('recognizes documents that are not sitemaps', () => {
    expect(parse('<!doctype html><html><body>Not found</body></html>')).toMatchObject({
      kind: 'unknown',
      root: 'html',
      entries: [],
    });
  });
});
