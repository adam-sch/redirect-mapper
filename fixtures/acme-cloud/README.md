# Acme Cloud fixture sites

Local HTTP servers for the fictional "Acme Cloud" company, used by the tests and for trying the CLI without touching a real site. All names, products, customers and posts are invented sample data.

```sh
pnpm fixtures --site old --port 4100     # the site before the relaunch (~1,200 URLs)
pnpm fixtures --site new --port 4200     # the relaunched site
pnpm fixtures --site large --count 10000 # generated pages for performance tests
pnpm fixtures --site old --scale small   # ~90 URLs, every trap included
pnpm fixtures --site new --redirects redirects.csv  # with an `export --format csv` file installed
```

Then, for example:

```sh
pnpm build
node dist/cli.js inventory http://127.0.0.1:4100/sitemap.xml --crawl-depth 2 --delay 0
```

## Sites

Both sites are generated from one catalog (`catalog.ts`). Every entry has its old path and its new path (or `null` when the page was dropped), which gives later mapping tests a ground truth.

| Content      | Old site                         | New site                                                           |
| ------------ | -------------------------------- | ------------------------------------------------------------------ |
| Products     | `/products/<slug>` + sub-pages   | `/platform/<slug>` (one renamed, one dropped, FAQ pages folded in) |
| Solutions    | `/solutions/<slug>`              | `/industries/<slug>`, `/use-cases/<slug>`                          |
| Blog         | `/blog/YYYY/MM/<slug>`           | `/resources/blog/<slug>` (2019 posts dropped)                      |
| Whitepapers  | `/resources/whitepapers/<slug>`  | `/resources/guides/<slug>`                                         |
| Webinars     | `/resources/webinars/<slug>`     | unchanged                                                          |
| Case studies | `/resources/case-studies/<slug>` | `/customers/<slug>`                                                |
| Docs         | `/docs/<section>/<page>/`        | same, without trailing slash                                       |
| Company      | `/company/...`                   | `/about`, `/careers`, `/newsroom`                                  |
| German pages | `/de/...`                        | `/de-de/...`                                                       |

The old site redirects a missing path to the same path with a trailing slash when that exists (301). The new site redirects a trailing slash away (308), like Next.js does by default.

## Traps on the old site

`OLD_SITE_TRAPS` in `old-site.ts` names each one so tests can refer to it.

| Trap                | Path                                   | Behavior                                            |
| ------------------- | -------------------------------------- | --------------------------------------------------- |
| Redirect chain      | `/plans`                               | 301 to `/pricing-2023`, 301 to `/pricing`           |
| Redirect loop       | `/events`                              | 301 to `/webinars`, 301 back to `/events`           |
| Too many redirects  | `/campaign/spring`                     | 12 hops                                             |
| Case mismatch       | `/Company/About-Us`                    | 301 to `/company/about-us`                          |
| Case mismatch (404) | `/Solutions/Retail`                    | 404: the server is case-sensitive                   |
| Gone                | `/products/legacy-gateway`             | 410, still in the sitemap                           |
| Server error        | `/partners/directory`                  | 500                                                 |
| Flaky page          | `/resources/library`                   | 503 twice, then 200                                 |
| Rate limited        | `/status`                              | 429 with `Retry-After: 1` once, then 200            |
| Slow page           | `/resources/roi-calculator`            | answers after `slowMs` (default 2 s)                |
| Temporary redirect  | `/promo`                               | 302 to `/pricing`                                   |
| External redirect   | `/community`                           | 301 to another host                                 |
| Broken redirect     | `/legacy/download`                     | 301 without a `Location` header                     |
| noindex (meta)      | `/thank-you`                           | `<meta name="robots" content="noindex, follow">`    |
| noindex (header)    | `/landing/spring-promo`                | `X-Robots-Tag: noindex`                             |
| Disallowed          | `/internal/preview-pricing`            | in the sitemap, disallowed by robots.txt            |
| Trailing slash      | `/docs/getting-started/quickstart`     | listed without the slash; 301 to add it             |
| Canonical elsewhere | `/products/edge-cache/overview`        | canonical points to `/products/edge-cache`          |
| Index file          | `/company/index.html`                  | duplicate of `/company/`                            |
| Missing title / H1  | `/legal/dpa`, `/legal/cookies`         |                                                     |
| Two H1s             | `/company/contact`                     |                                                     |
| nofollow            | `/legal/terms`                         | its links must not be followed                      |
| Non-HTML            | `/resources/acme-cloud-brochure.pdf`   | a PDF in the sitemap                                |
| Percent-encoding    | `/blog/2022/05/caf%C3%A9-launch-notes` | the sitemap uses lowercase hex, links use uppercase |

Pages missing from the sitemap, found only by following links: `/company/leadership`, `/blog/page/2` and later pages, `/resources/acme-cloud-datasheet.pdf`, `/jobs` (a redirect) and `/search` (disallowed by robots.txt).

Sitemap traps: `/sitemap.xml` is an index that points to plain, gzipped (`.xml.gz` served as `application/gzip`) and on-the-wire compressed (`Content-Encoding: gzip`) sitemaps, a nested index that lists the root index again (a cycle), and a child sitemap that returns 404. Entries use CDATA and surrounding whitespace.

## Server options

`startFixtureServer()` in `server.ts` also accepts `robots: 'missing' | 'unreachable' | 'disallow-all' | 'redirect-loop'` and `crawlDelay` to test robots.txt handling, and records every request (`requests`) and the highest number of requests in flight (`maxInFlight()`), so tests can check that the CLI stays polite.

`redirects` installs redirects in front of the site's own routes, as a host serves an export: a map of path (or path and query) to status and `Location`. The request's query is passed on unless the `Location` has its own. `loadRedirectRules()` in `redirects.ts` reads them from the CSV that `export --format csv` writes, which is what `--redirects` does. The `verify` tests use this to install redirects that are right and wrong on purpose.
