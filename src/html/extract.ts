import { Parser } from 'htmlparser2';

export interface PageData {
  readonly title: string | null;
  /** Text of the first <h1>. */
  readonly h1: string | null;
  readonly h1Count: number;
  /** Absolute URL from <link rel="canonical">. */
  readonly canonical: string | null;
  /** Content of <meta name="robots">; several tags are joined with ", ". */
  readonly metaRobots: string | null;
  /** Absolute http(s) URLs from <a href> and <area href>, without fragments. */
  readonly links: string[];
}

export interface PageExtractor {
  write(text: string): void;
  end(): PageData;
}

export interface ExtractOptions {
  readonly collectLinks: boolean;
  /** Stop collecting after this many links. */
  readonly maxLinks?: number;
}

function collapse(text: string): string | null {
  const value = text.replace(/\s+/g, ' ').trim();
  return value === '' ? null : value;
}

function resolve(href: string, base: string): URL | null {
  try {
    const url = new URL(href.trim(), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * A streaming extractor for the SEO fields of an HTML page. It keeps only
 * what it needs, so large pages are processed in small memory.
 */
export function createPageExtractor(pageUrl: string, options: ExtractOptions): PageExtractor {
  const maxLinks = options.maxLinks ?? 5000;
  let title: string | null = null;
  let titleText = '';
  let inTitle = false;
  let svgDepth = 0;

  let h1Count = 0;
  let h1Depth = 0;
  let h1Text = '';
  let firstH1Done = false;

  let canonicalHref: string | null = null;
  let baseHref: string | null = null;
  const robots: string[] = [];
  const hrefs: string[] = [];

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        switch (name) {
          case 'svg':
            svgDepth++;
            break;
          case 'title':
            if (svgDepth === 0 && title === null && !inTitle) {
              inTitle = true;
              titleText = '';
            }
            break;
          case 'h1':
            h1Count++;
            if (!firstH1Done) h1Depth++;
            break;
          case 'link': {
            const rel = (attribs.rel ?? '').toLowerCase().split(/\s+/);
            if (canonicalHref === null && rel.includes('canonical') && attribs.href)
              canonicalHref = attribs.href;
            break;
          }
          case 'meta':
            if ((attribs.name ?? '').toLowerCase() === 'robots' && attribs.content)
              robots.push(attribs.content.trim());
            break;
          case 'base':
            if (baseHref === null && attribs.href) baseHref = attribs.href;
            break;
          case 'a':
          case 'area':
            if (options.collectLinks && attribs.href !== undefined && hrefs.length < maxLinks)
              hrefs.push(attribs.href);
            break;
          default:
            break;
        }
      },
      ontext(text) {
        if (inTitle) titleText += text;
        if (h1Depth > 0) h1Text += text;
      },
      onclosetag(name) {
        if (name === 'svg' && svgDepth > 0) svgDepth--;
        if (name === 'title' && inTitle) {
          inTitle = false;
          title = collapse(titleText) ?? '';
        }
        if (name === 'h1' && h1Depth > 0) {
          h1Depth--;
          if (h1Depth === 0) firstH1Done = true;
        }
      },
    },
    { decodeEntities: true },
  );

  return {
    write: (text) => {
      parser.write(text);
    },
    end: () => {
      parser.end();
      const base = (baseHref !== null ? resolve(baseHref, pageUrl)?.href : undefined) ?? pageUrl;
      const links: string[] = [];
      for (const href of hrefs) {
        const url = resolve(href, base);
        if (!url) continue;
        url.hash = '';
        links.push(url.href);
      }
      return {
        title: title === '' ? null : title,
        h1: collapse(h1Text),
        h1Count,
        canonical: canonicalHref === null ? null : (resolve(canonicalHref, base)?.href ?? null),
        metaRobots: robots.length === 0 ? null : robots.join(', '),
        links,
      };
    },
  };
}

/** True when a robots directive list (meta or X-Robots-Tag) blocks indexing. */
export function hasNoindex(value: string | null): boolean {
  if (value === null) return false;
  return value
    .toLowerCase()
    .split(/[,\s]+/)
    .some((token) => token === 'noindex' || token === 'none' || token.endsWith(':noindex'));
}

/** True when a robots directive list asks crawlers not to follow links. */
export function hasNofollow(value: string | null): boolean {
  if (value === null) return false;
  return value
    .toLowerCase()
    .split(/[,\s]+/)
    .some((token) => token === 'nofollow' || token === 'none');
}
