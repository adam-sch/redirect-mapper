import type { Route, Site, SitemapFile } from './site.ts';

const CHUNK = 5000;

/**
 * A plain generated site for performance tests: `count` pages listed in a
 * sitemap index whose child sitemaps hold 5,000 URLs each. Every other child
 * sitemap is gzipped.
 */
export function buildLargeSite(count: number): Site {
  const routes = new Map<string, Route>();
  for (let i = 1; i <= count; i++) {
    routes.set(`/p/${i}`, {
      kind: 'page',
      title: `Generated page ${i}`,
      h1s: [`Generated page ${i}`],
      links: [`/p/${(i % count) + 1}`],
    });
  }

  const sitemaps = new Map<string, SitemapFile>();
  const children: string[] = [];
  for (let start = 1, chunk = 1; start <= count; start += CHUNK, chunk++) {
    const gzip = chunk % 2 === 0;
    const path = `/sitemaps/large-${chunk}.xml${gzip ? '.gz' : ''}`;
    children.push(path);
    const entries = [];
    for (let i = start; i < start + CHUNK && i <= count; i++) entries.push({ loc: `/p/${i}` });
    sitemaps.set(path, { kind: 'urlset', delivery: gzip ? 'gzip-file' : 'plain', entries });
  }
  sitemaps.set('/sitemap.xml', {
    kind: 'index',
    delivery: 'plain',
    entries: children.map((loc) => ({ loc })),
  });

  return {
    name: 'large',
    routes,
    sitemaps,
    robots: 'User-agent: *\nAllow: /\n\nSitemap: {origin}/sitemap.xml\n',
    trailingSlash: 'none',
  };
}
