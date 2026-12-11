import { buildCatalog } from './catalog.ts';
import type { CatalogEntry, Scale } from './catalog.ts';
import type { Route, Site, SitemapFile } from './site.ts';

const NAV_LINKS = [
  '/',
  '/platform',
  '/industries',
  '/resources',
  '/resources/blog',
  '/docs/getting-started',
  '/about',
  '/pricing',
  '/careers',
];

/**
 * The relaunched Acme Cloud site: new information architecture, flat blog
 * URLs, no trailing slashes (a trailing slash gets a 308, as Next.js does by
 * default) and a /de-de/ locale prefix.
 */
export function buildNewSite(scale: Scale): Site {
  const catalog = buildCatalog(scale).filter(
    (entry): entry is CatalogEntry & { newPath: string } => entry.newPath !== null,
  );
  const routes = new Map<string, Route>();
  const seen = new Set<string>();

  for (const entry of catalog) {
    // Several old pages can map to one new page (for example /company/ and
    // /company/about-us both became /about); the first entry wins.
    if (seen.has(entry.newPath)) continue;
    seen.add(entry.newPath);
    const title = entry.newTitle ?? entry.title;
    const children = catalog
      .filter(
        (child) => child.newPath !== entry.newPath && parentPath(child.newPath) === entry.newPath,
      )
      .map((child) => child.newPath);
    routes.set(entry.newPath, {
      kind: 'page',
      title,
      h1s: [title],
      links: [...NAV_LINKS, ...children],
      lang: entry.newPath.startsWith('/de-de') ? 'de' : 'en',
    });
  }

  const sitemap: SitemapFile = {
    kind: 'urlset',
    delivery: 'plain',
    entries: [...seen].map((loc) => ({ loc })),
  };

  const robots = `# robots.txt for the fictional Acme Cloud demo site (new version).
User-agent: *
Allow: /

Sitemap: {origin}/sitemap.xml
`;

  return {
    name: 'new',
    routes,
    sitemaps: new Map([['/sitemap.xml', sitemap]]),
    robots,
    trailingSlash: 'remove',
  };
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/');
  return index <= 0 ? '/' : path.slice(0, index);
}
