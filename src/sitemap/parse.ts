import { Parser } from 'htmlparser2';

export type SitemapKind = 'urlset' | 'sitemapindex' | 'unknown';

export interface SitemapEntry {
  readonly loc: string;
  readonly lastmod: string | null;
}

export interface ParsedSitemap {
  readonly kind: SitemapKind;
  /** The root element name, useful in error messages for non-sitemaps. */
  readonly root: string | null;
  readonly entries: SitemapEntry[];
}

export interface SitemapParser {
  write(text: string): void;
  end(): ParsedSitemap;
}

function localName(name: string): { prefix: string; local: string } {
  const index = name.indexOf(':');
  return index === -1
    ? { prefix: '', local: name }
    : { prefix: name.slice(0, index), local: name.slice(index + 1) };
}

/**
 * A streaming parser for sitemaps and sitemap indexes. It reads `<loc>` and
 * `<lastmod>` from each `<url>` or `<sitemap>` element and ignores extension
 * elements such as `<image:loc>`. CDATA sections and XML entities are handled.
 */
export function createSitemapParser(): SitemapParser {
  let root: string | null = null;
  let rootPrefix = '';
  let kind: SitemapKind = 'unknown';
  const entries: SitemapEntry[] = [];

  let inItem = false;
  let field: 'loc' | 'lastmod' | null = null;
  let loc = '';
  let lastmod = '';

  const isOwn = (name: string, expected: string): boolean => {
    const { prefix, local } = localName(name);
    return local === expected && prefix === rootPrefix;
  };
  const itemTag = (): string => (kind === 'sitemapindex' ? 'sitemap' : 'url');

  const parser = new Parser(
    {
      onopentag(name) {
        if (root === null) {
          root = name;
          const { prefix, local } = localName(name);
          rootPrefix = prefix;
          kind = local === 'urlset' || local === 'sitemapindex' ? local : 'unknown';
          return;
        }
        if (kind === 'unknown') return;
        if (!inItem && isOwn(name, itemTag())) {
          inItem = true;
          loc = '';
          lastmod = '';
        } else if (inItem && field === null) {
          if (isOwn(name, 'loc')) field = 'loc';
          else if (isOwn(name, 'lastmod')) field = 'lastmod';
        }
      },
      ontext(text) {
        if (field === 'loc') loc += text;
        else if (field === 'lastmod') lastmod += text;
      },
      onclosetag(name) {
        if (!inItem) return;
        if (field !== null && isOwn(name, field)) {
          field = null;
        } else if (isOwn(name, itemTag())) {
          inItem = false;
          const trimmed = loc.trim();
          if (trimmed !== '') entries.push({ loc: trimmed, lastmod: lastmod.trim() || null });
        }
      },
    },
    { xmlMode: true },
  );

  return {
    write: (text) => {
      parser.write(text);
    },
    end: () => {
      parser.end();
      return { kind, root, entries };
    },
  };
}
