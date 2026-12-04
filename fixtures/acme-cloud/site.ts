/** Shared types and HTML rendering for the fixture sites. */

export type Route =
  | {
      readonly kind: 'page';
      readonly title: string | null;
      readonly h1s: readonly string[];
      /** Canonical path. Defaults to the page's own path; null omits the tag. */
      readonly canonical?: string | null;
      readonly metaRobots?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly links: readonly string[];
      readonly lang?: string;
    }
  | {
      readonly kind: 'redirect';
      readonly status: 301 | 302 | 307 | 308;
      readonly location: string | null;
    }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'file'; readonly contentType: string; readonly body: string }
  | {
      readonly kind: 'flaky';
      readonly status: 429 | 503;
      readonly failures: number;
      readonly retryAfter?: string;
      readonly then: Route;
    }
  | { readonly kind: 'slow'; readonly then: Route };

export interface SitemapEntry {
  /** A path on this site or an absolute URL. */
  readonly loc: string;
  readonly lastmod?: string;
  /** How the <loc> text is written, to exercise parser edge cases. */
  readonly style?: 'plain' | 'cdata' | 'whitespace' | 'lowercase-escapes';
}

export interface SitemapFile {
  readonly kind: 'urlset' | 'index';
  readonly entries: readonly SitemapEntry[];
  /**
   * plain: XML as is. gzip-file: gzip bytes served as application/gzip
   * (like a static .xml.gz). content-encoding: XML compressed on the wire.
   */
  readonly delivery: 'plain' | 'gzip-file' | 'content-encoding';
  /** Serve this status instead of the sitemap (a broken child sitemap). */
  readonly status?: number;
}

export interface Site {
  readonly name: string;
  readonly routes: ReadonlyMap<string, Route>;
  readonly sitemaps: ReadonlyMap<string, SitemapFile>;
  /** robots.txt body; `{origin}` is replaced with the server origin. */
  readonly robots: string;
  /**
   * add: a missing path is redirected (301) to the same path with a slash
   * when that exists (old CMS behavior). remove: a path with a trailing
   * slash is redirected (308) to the path without one (new site behavior).
   */
  readonly trailingSlash: 'add' | 'remove' | 'none';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderPage(
  route: Extract<Route, { kind: 'page' }>,
  path: string,
  origin: string,
  siteName: string,
): string {
  const canonical = route.canonical === undefined ? path : route.canonical;
  const head = [
    '<meta charset="utf-8">',
    route.title === null ? '' : `<title>${escapeHtml(route.title)} | Acme Cloud</title>`,
    canonical === null ? '' : `<link rel="canonical" href="${escapeHtml(origin + canonical)}">`,
    '<meta name="description" content="Sample page on the fictional Acme Cloud demo site.">',
    route.metaRobots ? `<meta name="robots" content="${escapeHtml(route.metaRobots)}">` : '',
  ]
    .filter(Boolean)
    .join('\n    ');
  const h1s = route.h1s.map((h1) => `<h1>${escapeHtml(h1)}</h1>`).join('\n      ');
  const links = route.links
    .map((href) => `<li><a href="${escapeHtml(href)}">${escapeHtml(href)}</a></li>`)
    .join('\n        ');
  return `<!doctype html>
<html lang="${route.lang ?? 'en'}">
  <head>
    ${head}
  </head>
  <body>
    <main>
      ${h1s}
      <p>Sample content for the fictional Acme Cloud ${siteName} site. Not a real company.</p>
      <ul>
        ${links}
      </ul>
    </main>
  </body>
</html>
`;
}

export function renderSitemap(file: SitemapFile, origin: string): string {
  const absolute = (loc: string): string => (/^https?:\/\//.test(loc) ? loc : origin + loc);
  const locText = (entry: SitemapEntry): string => {
    const url = absolute(entry.loc);
    switch (entry.style) {
      case 'cdata':
        return `<![CDATA[${url}]]>`;
      case 'whitespace':
        return `\n      ${escapeHtml(url)}\n    `;
      case 'lowercase-escapes':
        return escapeHtml(url.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase()));
      default:
        return escapeHtml(url);
    }
  };
  const tag = file.kind === 'index' ? 'sitemap' : 'url';
  const root = file.kind === 'index' ? 'sitemapindex' : 'urlset';
  const items = file.entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : '';
      return `  <${tag}>\n    <loc>${locText(entry)}</loc>${lastmod}\n  </${tag}>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items}
</${root}>
`;
}
