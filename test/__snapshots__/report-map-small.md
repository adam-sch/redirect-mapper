# Mapping report

- Inputs: old `old.json`, new `new.json`, overrides `examples/acme-cloud-overrides.csv`
- Old paths are on `https://old.acme-cloud.example`.
- New paths are on `https://www.acme-cloud.example`.
- Mapped by redirect-mapper 0.1.0

## Summary

|  | URLs | Share |
| --- | ---: | ---: |
| Old URLs | 91 |  |
| Mapped | 69 | 75.8% |
| Mapped, but below the review threshold (0.8) | 3 | 3.3% |
| Unmapped | 22 | 24.2% |
| Unmapped, with a suggested fallback | 12 |  |
| New pages available as targets | 62 |  |

### By match type

| Match type | Confidence | URLs |
| --- | --- | ---: |
| Manual override (`override`) | 1 | 5 |
| Exact path (`exact`) | 1 | 11 |
| Normalized path (`normalized`) | 0.95 | 9 |
| Path-segment rule (`rule`) | 0.9 | 18 |
| Slug (`slug`) | 0.8 (0.7 when settled by path) | 18 |
| Title or H1 similarity (`title`) | similarity × 0.85 | 8 |

### Unmapped by reason

| Reason | URLs |
| --- | ---: |
| No match (`no_match`) | 19 |
| Several equally good matches (`ambiguous`) | 2 |
| Already redirects to another host (`external_redirect`) | 1 |

## Needs review (3)

Check these before exporting. Confirm a row by copying it into the overrides file, or fix its target there.

| Old URL | New URL | Match | Confidence | Note |
| --- | --- | --- | ---: | --- |
| `/de/products/object-storage` | `/de-de/platform/object-storage` | `slug` | 0.70 | slug "object-storage" matches 2 new pages; chose the one closest in path |
| `/products/object-storage/faq` | `/platform/object-storage` | `title` | 0.75 | title similarity 0.88 |
| `/products/managed-postgres/faq` | `/platform/managed-postgres` | `title` | 0.76 | title similarity 0.89 |

## Unmapped URLs (22)

Add an override for each URL that should redirect. The suggested fallback is the new home of the nearest parent path; it is never the home page unless `map.fallbackToHome` is set.

| Old URL | Status | Reason | Suggested fallback | Note |
| --- | --- | --- | --- | --- |
| `/events` | 301 | `no_match` |  | old URL: redirect loop |
| `/campaign/spring` | 301 | `no_match` |  | old URL: too many redirects |
| `/Solutions/Retail` | 404 | `no_match` | `/industries` (from `/solutions`) | old URL answered 404 |
| `/partners/directory` | 500 | `no_match` |  | old URL answered 500 |
| `/resources/library` | 200 | `no_match` | `/resources` (from `/resources`) |  |
| `/status` | 200 | `no_match` |  |  |
| `/resources/roi-calculator` | 200 | `no_match` | `/resources` (from `/resources`) |  |
| `/community` | 301 | `external_redirect` |  | already redirects to https://community.acme-cloud.example/ |
| `/legacy/download` | 301 | `no_match` |  | old URL: invalid redirect |
| `/thank-you` | 200 | `no_match` |  |  |
| `/landing/spring-promo` | 200 | `no_match` |  |  |
| `/internal/preview-pricing` |  | `no_match` |  | old URL: robots disallowed |
| `/resources/acme-cloud-brochure.pdf` | 200 | `no_match` | `/resources` (from `/resources`) |  |
| `/products/edge-cache/faq` | 200 | `no_match` | `/platform/content-delivery` (from `/products/edge-cache`) | rule /products/:product/:rest\* gives /platform/edge-cache/faq, which is not on the new site |
| `/products/legacy-gateway` | 410 | `no_match` | `/platform` (from `/products`) | old URL answered 410; rule /products/:product/:rest\* gives /platform/legacy-gateway, which is not on the new site |
| `/products/edge-cache/overview` | 200 | `no_match` | `/platform/content-delivery` (from `/products/edge-cache`) | rule /products/:product/:rest\* gives /platform/edge-cache/overview, which is not on the new site |
| `/blog/2019/01/faster-deploys-what-we-learned` | 200 | `ambiguous` | `/resources/blog` (from `/blog`) | rule /blog/:year/:month/:slug gives /resources/blog/faster-deploys-what-we-learned, which is not on the new site; title matches 8 new pages equally (0.86) |
| `/blog/2019/08/simpler-deploys-what-we-learned` | 200 | `ambiguous` | `/resources/blog` (from `/blog`) | rule /blog/:year/:month/:slug gives /resources/blog/simpler-deploys-what-we-learned, which is not on the new site; title matches 6 new pages equally (0.87) |
| `/search?q=acme` |  | `no_match` |  | old URL: robots disallowed |
| `/resources/acme-cloud-datasheet.pdf` | 200 | `no_match` | `/resources` (from `/resources`) |  |
| `/blog/page/2` | 200 | `no_match` | `/resources/blog` (from `/blog`) |  |
| `/blog/page/3` | 200 | `no_match` | `/resources/blog` (from `/blog`) |  |
