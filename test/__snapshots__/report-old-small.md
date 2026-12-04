# Inventory report

- Inputs: `https://old.acme-cloud.example/sitemap.xml`
- Paths below are on `https://old.acme-cloud.example` unless shown in full.
- Run: 2026-01-15T09:00:00.000Z to 2026-01-15T09:00:00.000Z by redirect-mapper 0.1.0
- Settings: user agent `redirect-mapper-test/1.0`, 6 requests in flight, 0 ms between requests, crawl depth 2, robots.txt respected

## Summary

|  | URLs |
| --- | ---: |
| Total | 91 |
| Indexable HTML pages (2xx without redirect, no noindex) | 72 |
| Redirected | 9 |
| Redirect chains (2+ hops) | 3 |
| Errors (timeouts, network, broken redirects) | 4 |
| noindex | 2 |
| Found by following links, missing from sitemaps | 6 |
| Sitemaps loaded / failed | 10 / 2 |

### By outcome

| Outcome | URLs |
| --- | ---: |
| OK (2xx, after redirects) | 81 |
| Client error (4xx) | 2 |
| Server error (5xx) | 1 |
| Redirects to another host | 1 |
| Redirect loop | 1 |
| Too many redirects | 1 |
| Redirect without a valid Location | 1 |
| Disallowed by robots.txt | 2 |
| Timed out | 1 |

### By source

| Source | URLs |
| --- | ---: |
| sitemap | 85 |
| crawl | 6 |

### Content types of final responses

| Content type | URLs |
| --- | ---: |
| `text/html` | 82 |
| `application/pdf` | 2 |

### CI conditions

Counts for `--fail-on`. A non-zero count makes the command exit with code 1 when its condition is passed.

| Condition | Count |
| --- | ---: |
| `error` | 4 |
| `loop` | 1 |
| `4xx` | 2 |
| `5xx` | 1 |
| `redirect` | 9 |
| `chain` | 3 |
| `noindex` | 2 |
| `sitemap` | 2 |

## Redirects

### Redirect chains (3)

Each extra hop costs a round trip and dilutes signals. Point the first URL straight at the last.

| URL | Hops | Final status |
| --- | --- | --- |
| `/plans` | 301 `/pricing-2023` → 301 `/pricing` | 200 |
| `/events` | 301 `/webinars` → 301 `/events` |  |
| `/campaign/spring` | 301 `/campaign/spring/1` → 301 `/campaign/spring/2` → 301 `/campaign/spring/3` → 301 `/campaign/spring/4` → 301 `/campaign/spring/5` → 301 `/campaign/spring/6` → 301 `/campaign/spring/7` → 301 `/campaign/spring/8` → 301 `/campaign/spring/9` → 301 `/campaign/spring/10` → 301 `/campaign/spring/11` |  |

### Temporary redirects (1)

A 302, 303 or 307 tells search engines to keep the old URL. Use 301 or 308 for moved pages.

| URL | Hops |
| --- | --- |
| `/promo` | 302 `/pricing` |

### Broken redirects (3)

| URL | Problem | Hops | Detail |
| --- | --- | --- | --- |
| `/events` | Redirect loop | 2 | redirect loop back to https://old.acme-cloud.example/events |
| `/campaign/spring` | Too many redirects | 11 | more than 10 redirects |
| `/legacy/download` | Redirect without a valid Location | 1 | redirect without a Location header |

### Redirects to other hosts (1)

Not followed. Check that these targets are intended.

| URL | Target |
| --- | --- |
| `/community` | `https://community.acme-cloud.example/` |

## Errors

### 4xx responses (2)

| URL | Status | Found on |
| --- | --- | --- |
| `/Solutions/Retail` | 404 | `/sitemaps/pages.xml` |
| `/products/legacy-gateway` | 410 | `/sitemaps/products.xml` |

### 5xx responses (1)

| URL | Status | Found on |
| --- | --- | --- |
| `/partners/directory` | 500 | `/sitemaps/pages.xml` |

### Timeouts and network errors (1)

| URL | Problem | Detail |
| --- | --- | --- |
| `/resources/roi-calculator` | Timed out | timed out after 500 ms |

## Indexing signals

### noindex (2)

These pages ask not to be indexed. Decide whether they need redirects at all.

| URL | Meta robots | X-Robots-Tag |
| --- | --- | --- |
| `/thank-you` | noindex, follow |  |
| `/landing/spring-promo` |  | noindex |

### Canonical points elsewhere (2)

Map these to the new home of their canonical URL.

| URL | Canonical |
| --- | --- |
| `/products/edge-cache/overview` | `/products/edge-cache` |
| `/company/index.html` | `/company/` |

### Disallowed by robots.txt (2)

Not fetched. They still exist and may still need redirects.

| URL | Source |
| --- | --- |
| `/internal/preview-pricing` | sitemap |
| `/search?q=acme` | crawl |

## Sitemaps

| Sitemap | Type | URLs | Problem |
| --- | --- | --- | --- |
| `/sitemap.xml` | sitemapindex | 7 sitemaps |  |
| `/sitemaps/pages.xml` | urlset | 32 |  |
| `/sitemaps/products.xml` | urlset | 15 |  |
| `/sitemaps/blog.xml.gz` | urlset (gzip) | 16 |  |
| `/sitemaps/resources-index.xml` | sitemapindex | 4 sitemaps |  |
| `/sitemaps/docs.xml` | urlset | 7 |  |
| `/sitemaps/company.xml` | urlset | 8 |  |
| `/sitemaps/legacy.xml` |  | 0 | HTTP 404 |
| `/sitemaps/whitepapers.xml` | urlset | 2 |  |
| `/sitemaps/webinars.xml` | urlset | 3 |  |
| `/sitemaps/case-studies.xml.gz` | urlset (gzip) | 2 |  |
| `/sitemap.xml` |  | 0 | listed more than once; skipped |

### Sitemap URLs that do not answer 200 directly (13)

A sitemap should list only final, working URLs.

| URL | Status | Outcome |
| --- | --- | --- |
| `/plans` | 301 | OK (2xx, after redirects) |
| `/events` | 301 | Redirect loop |
| `/campaign/spring` | 301 | Too many redirects |
| `/Company/About-Us` | 301 | OK (2xx, after redirects) |
| `/Solutions/Retail` | 404 | Client error (4xx) |
| `/partners/directory` | 500 | Server error (5xx) |
| `/resources/roi-calculator` |  | Timed out |
| `/promo` | 302 | OK (2xx, after redirects) |
| `/community` | 301 | Redirects to another host |
| `/legacy/download` | 301 | Redirect without a valid Location |
| `/internal/preview-pricing` |  | Disallowed by robots.txt |
| `/products/legacy-gateway` | 410 | Client error (4xx) |
| `/docs/getting-started/quickstart` | 301 | OK (2xx, after redirects) |

### Missing from sitemaps (6)

Found by following links. They need redirects too.

| URL | Status | Linked from |
| --- | --- | --- |
| `/search?q=acme` |  | `/` |
| `/jobs` | 301 | `/` |
| `/company/leadership` | 200 | `/Company/About-Us` |
| `/resources/acme-cloud-datasheet.pdf` | 200 | `/products/` |
| `/blog/page/2` | 200 | `/blog/` |
| `/blog/page/3` | 200 | `/blog/page/2` |

## Content

Titles and H1s help match old pages to new ones when the paths change.

### Missing title (1)

| URL |
| --- |
| `/legal/dpa` |

### Duplicate titles (2)

Pages that share a title are harder to match automatically.

| Title | URLs |
| --- | --- |
| Company \| Acme Cloud | `/company/`<br>`/company/index.html` |
| Edge Cache \| Acme Cloud | `/products/edge-cache`<br>`/products/edge-cache/overview` |

### Missing H1 (1)

| URL |
| --- |
| `/legal/cookies` |

### More than one H1 (1)

| URL | H1s | First H1 |
| --- | --- | --- |
| `/company/contact` | 2 | Contact |

## Duplicates after normalization

### URL groups (3)

These URLs become the same key under the `normalize` settings, for example by case or an index file. One redirect rule may cover each group.

| Normalized URL | URLs |
| --- | --- |
| `/company` | `/company/`<br>`/company/index.html` |
| `/company/about-us` | `/Company/About-Us`<br>`/company/about-us` |
| `/docs/getting-started/quickstart` | `/docs/getting-started/quickstart/`<br>`/docs/getting-started/quickstart` |
