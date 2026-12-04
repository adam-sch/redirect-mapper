# 2. One streaming parser for HTML and sitemaps

- Status: accepted
- Date: 2026-12-04

## Context

The tool reads two kinds of markup: HTML pages (for the title, H1, canonical, meta robots and links) and sitemap XML (for `<loc>` and `<lastmod>`). A common setup is a DOM-style HTML parser plus an XML parser such as fast-xml-parser. Both build the whole document in memory, and a sitemap can be 50 MB uncompressed.

## Decision

Use htmlparser2's callback (SAX-style) `Parser` for both: HTML mode for pages and `xmlMode` for sitemaps. Feed it decoded chunks straight from the response stream, after gunzip when the body starts with the gzip magic bytes. Keep only the fields needed.

## Consequences

- One parser dependency instead of two, and memory use does not depend on page or sitemap size.
- The extraction code is a small state machine (`src/html/extract.ts`, `src/sitemap/parse.ts`) instead of selector queries. Tests feed input in small chunks to make sure the state carries across chunk boundaries.
- The sitemap parser does not validate against the sitemap schema. It reads what search engines read and ignores the rest, such as image extensions.
