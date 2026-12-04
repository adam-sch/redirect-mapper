import { buildCatalog } from './catalog.ts';
import type { CatalogEntry, Scale, Section } from './catalog.ts';
import type { Route, Site, SitemapEntry, SitemapFile } from './site.ts';

/**
 * Paths on the old site that exercise a specific problem. Tests refer to these
 * by name, and fixtures/acme-cloud/README.md describes each one.
 */
export const OLD_SITE_TRAPS = {
  chain: '/plans',
  chainMiddle: '/pricing-2023',
  loop: '/events',
  loopOther: '/webinars',
  tooManyRedirects: '/campaign/spring',
  caseRedirect: '/Company/About-Us',
  caseNotFound: '/Solutions/Retail',
  gone: '/products/legacy-gateway',
  serverError: '/partners/directory',
  flaky: '/resources/library',
  rateLimited: '/status',
  slow: '/resources/roi-calculator',
  temporaryRedirect: '/promo',
  externalRedirect: '/community',
  missingLocation: '/legacy/download',
  noindexMeta: '/thank-you',
  noindexHeader: '/landing/spring-promo',
  robotsDisallowed: '/internal/preview-pricing',
  trailingSlashRedirect: '/docs/getting-started/quickstart',
  canonicalElsewhere: '/products/edge-cache/overview',
  indexHtml: '/company/index.html',
  missingTitle: '/legal/dpa',
  missingH1: '/legal/cookies',
  multipleH1: '/company/contact',
  nofollow: '/legal/terms',
  pdfInSitemap: '/resources/acme-cloud-brochure.pdf',
  percentEncoded: '/blog/2022/05/caf%C3%A9-launch-notes',
  brokenSitemap: '/sitemaps/legacy.xml',
  sitemapCycle: '/sitemap.xml',
  // Linked from pages but missing from the sitemap:
  leadership: '/company/leadership',
  paginationPage: '/blog/page/2',
  datasheetPdf: '/resources/acme-cloud-datasheet.pdf',
  linkedRedirect: '/jobs',
  searchPage: '/search',
} as const;

const T = OLD_SITE_TRAPS;

const NAV_LINKS = [
  '/',
  '/products/',
  '/solutions/',
  '/blog/',
  '/resources/',
  '/docs/getting-started/',
  '/company/about-us',
  '/pricing?utm_source=nav&utm_medium=header',
  '/search?q=acme',
];
const FOOTER_LINKS = [
  '/legal/privacy',
  '/legal/terms',
  '/legal/cookies',
  T.linkedRedirect,
  '/de/',
  T.externalRedirect,
];

const PDF_BODY = '%PDF-1.4\n% Sample file for the fictional Acme Cloud demo site.\n%%EOF\n';

function pageRoute(
  title: string | null,
  links: readonly string[],
  extra: Partial<Extract<Route, { kind: 'page' }>> = {},
): Route {
  return {
    kind: 'page',
    title,
    h1s: title === null ? [] : [title],
    links: [...NAV_LINKS, ...links, ...FOOTER_LINKS],
    ...extra,
  };
}

function bySection(catalog: readonly CatalogEntry[], ...sections: Section[]): CatalogEntry[] {
  return catalog.filter((entry) => entry.oldPath !== null && sections.includes(entry.section));
}

function paths(entries: readonly CatalogEntry[]): string[] {
  return entries.flatMap((entry) => (entry.oldPath === null ? [] : [entry.oldPath]));
}

export function buildOldSite(scale: Scale): Site {
  const catalog = buildCatalog(scale);
  const routes = new Map<string, Route>();
  const postsPerPage = scale === 'small' ? 5 : 20;

  const products = bySection(catalog, 'product');
  const posts = bySection(catalog, 'blog').filter((entry) => entry.oldPath !== '/blog/');
  const categories = bySection(catalog, 'blog-category');
  const docs = bySection(catalog, 'docs');
  const careers = bySection(catalog, 'career');
  const press = bySection(catalog, 'press');

  // Child links for index pages, so a crawl can reach every page.
  const childLinks = (entry: CatalogEntry): string[] => {
    const path = entry.oldPath ?? '';
    switch (path) {
      case '/':
        return [
          '/products/',
          '/solutions/',
          '/blog/',
          '/resources/',
          '/company/',
          '/pricing',
          T.chain,
          T.temporaryRedirect,
        ];
      case '/products/':
        return [
          ...paths(products.filter((p) => p.oldPath?.split('/').length === 3)),
          T.datasheetPdf,
        ];
      case '/solutions/':
        return paths(bySection(catalog, 'solution'));
      case '/blog/':
        return [
          ...paths(categories),
          ...paths(posts.slice(0, postsPerPage)),
          ...(posts.length > postsPerPage ? [T.paginationPage] : []),
        ];
      case '/resources/':
        return paths(bySection(catalog, 'whitepaper', 'webinar', 'case-study'));
      case '/company/':
        return ['/company/about-us', '/company/careers', ...paths(press)];
      case '/company/about-us':
        return [T.leadership, '/company/careers', '/company/contact'];
      case '/company/careers':
        return paths(careers);
      case '/de/':
        return paths(bySection(catalog, 'locale'));
      default:
        break;
    }
    if (entry.section === 'product' && path.split('/').length === 3) {
      return [`${path}/features`, `${path}/integrations`, `${path}/faq`];
    }
    if (entry.section === 'blog-category') {
      const index = categories.indexOf(entry);
      return paths(posts.filter((_post, i) => i % categories.length === index));
    }
    if (entry.section === 'blog') {
      const category = categories[posts.indexOf(entry) % categories.length]?.oldPath;
      return category ? ['/blog/', category] : ['/blog/'];
    }
    if (entry.section === 'docs') {
      const section = path.split('/')[2] ?? '';
      return paths(docs.filter((doc) => doc.oldPath?.startsWith(`/docs/${section}/`)));
    }
    return [];
  };

  for (const entry of catalog) {
    if (entry.oldPath === null) continue;
    routes.set(entry.oldPath, pageRoute(entry.title, childLinks(entry)));
  }

  // Blog pagination: linked from the blog index, never listed in the sitemap.
  for (let page = 2; (page - 1) * postsPerPage < posts.length; page++) {
    const pagePosts = posts.slice((page - 1) * postsPerPage, page * postsPerPage);
    const next = page * postsPerPage < posts.length ? [`/blog/page/${page + 1}`] : [];
    routes.set(
      `/blog/page/${page}`,
      pageRoute(`Blog, page ${page}`, [...paths(pagePosts), ...next]),
    );
  }

  // Traps.
  routes.set(T.chain, { kind: 'redirect', status: 301, location: T.chainMiddle });
  routes.set(T.chainMiddle, { kind: 'redirect', status: 301, location: '/pricing' });
  routes.set(T.loop, { kind: 'redirect', status: 301, location: T.loopOther });
  routes.set(T.loopOther, { kind: 'redirect', status: 301, location: T.loop });
  for (let hop = 0; hop < 12; hop++) {
    const from = hop === 0 ? T.tooManyRedirects : `${T.tooManyRedirects}/${hop}`;
    routes.set(from, {
      kind: 'redirect',
      status: 301,
      location: `${T.tooManyRedirects}/${hop + 1}`,
    });
  }
  routes.set(`${T.tooManyRedirects}/12`, pageRoute('Spring campaign', []));
  routes.set(T.caseRedirect, { kind: 'redirect', status: 301, location: '/company/about-us' });
  routes.set(T.gone, { kind: 'status', status: 410 });
  routes.set(T.serverError, { kind: 'status', status: 500 });
  routes.set(T.flaky, {
    kind: 'flaky',
    status: 503,
    failures: 2,
    then: pageRoute('Resource library', []),
  });
  routes.set(T.rateLimited, {
    kind: 'flaky',
    status: 429,
    failures: 1,
    retryAfter: '1',
    then: pageRoute('System status', []),
  });
  routes.set(T.slow, { kind: 'slow', then: pageRoute('ROI calculator', []) });
  routes.set(T.temporaryRedirect, { kind: 'redirect', status: 302, location: '/pricing' });
  routes.set(T.externalRedirect, {
    kind: 'redirect',
    status: 301,
    location: 'https://community.acme-cloud.example/',
  });
  routes.set(T.missingLocation, { kind: 'redirect', status: 301, location: null });
  routes.set(
    T.noindexMeta,
    pageRoute('Thanks for signing up', [], { metaRobots: 'noindex, follow' }),
  );
  routes.set(
    T.noindexHeader,
    pageRoute('Spring promotion', [], { headers: { 'X-Robots-Tag': 'noindex' } }),
  );
  routes.set(T.robotsDisallowed, pageRoute('Pricing preview', []));
  routes.set(T.searchPage, pageRoute('Search', [], { metaRobots: 'noindex' }));
  routes.set(
    T.canonicalElsewhere,
    pageRoute('Edge Cache', [], { canonical: '/products/edge-cache' }),
  );
  routes.set(
    T.indexHtml,
    pageRoute(
      'Company',
      childLinks({ section: 'company', title: '', oldPath: '/company/', newPath: null }),
      { canonical: '/company/' },
    ),
  );
  routes.set(T.missingTitle, pageRoute(null, [], { h1s: ['Data Processing Addendum'] }));
  routes.set(T.missingH1, pageRoute('Cookie Policy', [], { h1s: [] }));
  routes.set(T.multipleH1, pageRoute('Contact', [], { h1s: ['Contact', 'Sales'] }));
  routes.set(
    T.nofollow,
    pageRoute('Terms of Service', ['/legal/terms/archive'], { metaRobots: 'nofollow' }),
  );
  routes.set('/legal/terms/archive', pageRoute('Terms archive', []));
  routes.set(T.pdfInSitemap, { kind: 'file', contentType: 'application/pdf', body: PDF_BODY });
  routes.set(T.datasheetPdf, { kind: 'file', contentType: 'application/pdf', body: PDF_BODY });
  routes.set(T.linkedRedirect, { kind: 'redirect', status: 301, location: '/company/careers' });

  // Sitemaps.
  const entry = (loc: string, lastmod?: string, style?: SitemapEntry['style']): SitemapEntry => ({
    loc,
    ...(lastmod ? { lastmod } : {}),
    ...(style ? { style } : {}),
  });
  const fromCatalog = (entries: readonly CatalogEntry[]): SitemapEntry[] =>
    entries.flatMap((e) => (e.oldPath === null ? [] : [entry(e.oldPath, e.lastmod)]));

  const pagesEntries: SitemapEntry[] = [
    entry('/', undefined, 'whitespace'),
    entry('/pricing', undefined, 'cdata'),
    ...fromCatalog(bySection(catalog, 'misc').filter((e) => e.oldPath !== '/pricing')),
    ...fromCatalog(bySection(catalog, 'solution', 'legal', 'locale')),
    ...[
      T.chain,
      T.loop,
      T.tooManyRedirects,
      T.caseRedirect,
      T.caseNotFound,
      T.serverError,
      T.flaky,
      T.rateLimited,
      T.slow,
      T.temporaryRedirect,
      T.externalRedirect,
      T.missingLocation,
      T.noindexMeta,
      T.noindexHeader,
      T.robotsDisallowed,
      T.pdfInSitemap,
    ].map((loc) => entry(loc)),
  ];
  const blogEntries = fromCatalog(bySection(catalog, 'blog', 'blog-category')).map((e) =>
    e.loc === T.percentEncoded ? { ...e, style: 'lowercase-escapes' as const } : e,
  );

  const sitemaps = new Map<string, SitemapFile>([
    [
      '/sitemap.xml',
      {
        kind: 'index',
        delivery: 'plain',
        entries: [
          '/sitemaps/pages.xml',
          '/sitemaps/products.xml',
          '/sitemaps/blog.xml.gz',
          '/sitemaps/resources-index.xml',
          '/sitemaps/docs.xml',
          '/sitemaps/company.xml',
          T.brokenSitemap,
        ].map((loc) => entry(loc)),
      },
    ],
    [
      '/sitemaps/resources-index.xml',
      {
        kind: 'index',
        delivery: 'plain',
        entries: [
          '/sitemaps/whitepapers.xml',
          '/sitemaps/webinars.xml',
          '/sitemaps/case-studies.xml.gz',
          T.sitemapCycle,
        ].map((loc) => entry(loc)),
      },
    ],
    ['/sitemaps/pages.xml', { kind: 'urlset', delivery: 'plain', entries: pagesEntries }],
    [
      '/sitemaps/products.xml',
      {
        kind: 'urlset',
        delivery: 'plain',
        entries: [...fromCatalog(products), entry(T.gone), entry(T.canonicalElsewhere)],
      },
    ],
    ['/sitemaps/blog.xml.gz', { kind: 'urlset', delivery: 'gzip-file', entries: blogEntries }],
    [
      '/sitemaps/whitepapers.xml',
      { kind: 'urlset', delivery: 'plain', entries: fromCatalog(bySection(catalog, 'whitepaper')) },
    ],
    [
      '/sitemaps/webinars.xml',
      { kind: 'urlset', delivery: 'plain', entries: fromCatalog(bySection(catalog, 'webinar')) },
    ],
    [
      '/sitemaps/case-studies.xml.gz',
      {
        kind: 'urlset',
        delivery: 'gzip-file',
        entries: fromCatalog(bySection(catalog, 'case-study')),
      },
    ],
    [
      '/sitemaps/docs.xml',
      {
        kind: 'urlset',
        delivery: 'content-encoding',
        entries: [...fromCatalog(docs), entry(T.trailingSlashRedirect)],
      },
    ],
    [
      '/sitemaps/company.xml',
      {
        kind: 'urlset',
        delivery: 'plain',
        entries: [
          ...fromCatalog(bySection(catalog, 'company').filter((e) => e.oldPath !== T.leadership)),
          entry(T.indexHtml),
          ...fromCatalog(careers),
          ...fromCatalog(press),
        ],
      },
    ],
    [T.brokenSitemap, { kind: 'urlset', delivery: 'plain', entries: [], status: 404 }],
  ]);

  const robots = `# robots.txt for the fictional Acme Cloud demo site (old version).
User-agent: *
Disallow: /internal/
Disallow: /search
Allow: /

User-agent: BadBot
Disallow: /

Sitemap: {origin}/sitemap.xml
`;

  return { name: 'old', routes, sitemaps, robots, trailingSlash: 'add' };
}
