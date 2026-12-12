# Walkthrough: relaunching Acme Cloud

This walks through a full site migration with redirect-mapper, from listing the old URLs to checking the redirects on the new site. It uses the fixture sites in [`fixtures/acme-cloud`](../fixtures/acme-cloud/README.md): Acme Cloud is a fictional company whose old site (about 1,200 URLs) is being replaced by a new one with a different URL structure. The old site has the problems real sites have: redirect chains, a loop, broken redirects, error pages, pages missing from the sitemap, duplicate titles.

Every output below is copied from a real run of the commands shown. Paths are relative to the repository root, and the fixture servers run locally, so nothing touches the internet.

## 0. Setup

```sh
pnpm install
pnpm build
node fixtures/acme-cloud/serve.ts --site old --port 4100 &
node fixtures/acme-cloud/serve.ts --site new --port 4200 &
```

In a real migration the old site is production and the new one is a staging or preview deployment. Keep the default request delay (250 ms per host) on real sites; `--delay 0` below is only for the local fixtures.

## 1. Inventory both sites

```sh
node dist/cli.js inventory http://127.0.0.1:4100/sitemap.xml --crawl-depth 2 --delay 0 --json old.json --csv old.csv
```

```text
warning: sitemap http://127.0.0.1:4100/sitemaps/legacy.xml: HTTP 404
Inventorying 1216 URLs
  1000 URLs done
Following links: 5 new URLs at depth 1
Following links: 1 new URLs at depth 2
Done: 1222 URLs, 1213 ok, 9 redirected, 2 4xx, 1 5xx, 3 errors, 2 disallowed by robots.txt (1254 requests).
Wrote old.csv and old.json
```

The sitemaps list 1,216 URLs. Following links two levels deep found 6 more that no sitemap lists; without them, those pages would have been lost in the relaunch. Every URL is requested once, its redirects are followed hop by hop, and its title, H1, canonical and robots signals are recorded.

```sh
node dist/cli.js inventory http://127.0.0.1:4200/sitemap.xml --crawl-depth 2 --delay 0 --json new.json --csv new.csv
```

```text
Inventorying 1074 URLs
  1000 URLs done
Done: 1074 URLs, 1074 ok, 0 redirected, 0 4xx, 0 5xx, 0 errors, 0 disallowed by robots.txt (1076 requests).
Wrote new.csv and new.json
```

## 2. Map old URLs to new ones

The new site moved whole sections. [`examples/redirect-mapper.config.json`](../examples/redirect-mapper.config.json) states what is known about the new structure as path rules:

```json
"rules": [
  { "from": "/blog/:year/:month/:slug", "to": "/resources/blog/:slug" },
  { "from": "/products/:product/:rest*", "to": "/platform/:product/:rest*" },
  { "from": "/resources/whitepapers/:slug", "to": "/resources/guides/:slug" }
]
```

and [`examples/acme-cloud-overrides.csv`](../examples/acme-cloud-overrides.csv) holds three decisions no heuristic could make, such as a renamed product:

```csv
old_url,new_url,reason
/company/,/about,Company section merged into About
/company/about-us,/about,Company section merged into About
/products/edge-cache,/platform/content-delivery,Product renamed
```

```sh
node dist/cli.js --config examples/redirect-mapper.config.json map --old old.json --new new.json \
  --overrides examples/acme-cloud-overrides.csv --csv map.csv --unmapped unmapped.csv --json map.json
```

```text
Mapped 1115 of 1222 old URLs (44 need review); 107 unmapped, 98 of them with a suggested fallback.
Wrote map.csv, unmapped.csv, map.json
```

Strategies run in a fixed order, and the first that finds exactly one page wins ([ADR 5](adr/0005-match-strategy-order.md)). `map.csv` has one row per mapped URL with its match type and confidence:

```csv
old_url,new_url,match_type,confidence,needs_review,old_title,new_title,note
http://127.0.0.1:4100/,http://127.0.0.1:4200/,exact,1,false,Acme Cloud | Acme Cloud,Acme Cloud | Acme Cloud,
http://127.0.0.1:4100/pricing,http://127.0.0.1:4200/pricing,exact,1,false,Pricing | Acme Cloud,Pricing | Acme Cloud,
```

## 3. Review the report

```sh
node dist/cli.js report old.json map.json --out report.md
```

The report starts with the old site's problems, which are worth fixing in the redirects rather than carrying over:

```markdown
### Redirect chains (3)

| URL       | Hops                                 | Final status |
| --------- | ------------------------------------ | ------------ |
| `/plans`  | 301 `/pricing-2023` → 301 `/pricing` | 200          |
| `/events` | 301 `/webinars` → 301 `/events`      |              |
| ...       |

### Temporary redirects (1)

| URL      | Hops           |
| -------- | -------------- |
| `/promo` | 302 `/pricing` |
```

Then the mapping, with counts by strategy:

```markdown
| Match type                       | Confidence                     | URLs |
| -------------------------------- | ------------------------------ | ---: |
| Manual override (`override`)     | 1                              |    5 |
| Exact path (`exact`)             | 1                              |   38 |
| Normalized path (`normalized`)   | 0.95                           |  213 |
| Path-segment rule (`rule`)       | 0.9                            |  712 |
| Slug (`slug`)                    | 0.8 (0.7 when settled by path) |  107 |
| Title or H1 similarity (`title`) | similarity × 0.85              |   40 |
```

The 44 rows below the review threshold are where a person's time goes. Two patterns stand out. German product pages matched a slug that exists in two languages, and the tool chose the one closest in path:

```markdown
| `/de/products/object-storage` | `/de-de/platform/object-storage` | `slug` | 0.70 | slug "object-storage" matches 2 new pages; chose the one closest in path |
```

and old product FAQ pages, which the new site folded into the product pages, matched by title:

```markdown
| `/products/object-storage/faq` | `/platform/object-storage` | `title` | 0.75 | title similarity 0.88 |
```

Both are right. Rows like these are confirmed by copying them into the overrides file, which turns them into `override` matches on the next run. The unmapped list suggests a fallback for each URL from its nearest mapped parent, never the home page:

```markdown
| `/de/products/queue-service` | 200 | `no_match` | `/de-de` (from `/de-de`) | |
| `/campaign/spring` | 301 | `no_match` | | old URL: too many redirects |
| `/partners/directory` | 500 | `no_match` | | old URL answered 500 |
```

## 4. Export for the host

The same mapping exports for each host. `--origin` names the new site's production origin, since the new inventory came from a staging server.

```sh
node dist/cli.js export map.json --format netlify --origin https://www.acme-cloud.example --out _redirects
```

```text
Exported 823 redirects as netlify to _redirects; skipped 37 unchanged URLs, 44 mappings that need review (use --include-review).
Left out 211 redirects that only add or remove a trailing slash; Netlify matches both forms, so such rules loop. Use Pretty URLs instead.
```

```text
# Redirects generated by redirect-mapper.
/solutions/                               /industries  301!
/solutions/fintech                        /industries/fintech  301!
/solutions/healthcare                     /industries/healthcare  301!
```

Each host matches URLs differently, so the counts differ by format. The mapping has 1,034 redirects once unchanged URLs and rows still under review are left out:

| Format       | Written | Left out, and why                                                                        |
| ------------ | ------: | ---------------------------------------------------------------------------------------- |
| `csv`        |   1,034 |                                                                                          |
| `cloudflare` |   1,034 |                                                                                          |
| `apache`     |   1,034 | (a note suggests `apache-map` for this many rules)                                       |
| `nginx`      |   1,032 | 2 sources that differ only in case; nginx map keys ignore case, so the first covers them |
| `vercel`     |     823 | 211 trailing-slash-only redirects, handled by `trailingSlash` instead                    |
| `netlify`    |     823 | 211 trailing-slash-only redirects, handled by Pretty URLs instead                        |
| `next`       |     821 | 211 trailing-slash-only redirects, and the 2 case duplicates                             |

Nothing is written that the host would match differently from the mapping ([ADR 6](adr/0006-export-exact-or-left-out.md)). Chains in the old site are flattened, so `/plans` now goes straight to `/pricing` instead of through `/pricing-2023`.

## 5. Verify on the new site

Once the redirects are deployed, `verify` requests every old URL on the new site and checks where it ends up. Here the new fixture site plays the host, serving the CSV export:

```sh
node dist/cli.js export map.json --format csv --out redirects.csv
node fixtures/acme-cloud/serve.ts --site new --port 4300 --redirects redirects.csv &
node dist/cli.js verify --redirects map.json --base http://127.0.0.1:4300 --probe-query --delay 0 --csv verify.csv --json verify.json
```

```text
Checking 1071 URLs on http://127.0.0.1:4300 (left out 44 mappings that need review; use --include-review).
Wrote verify.csv and verify.json
1071 passed, 0 with warnings, 0 with errors.
```

The 1,071 URLs are the 1,034 redirects plus the 37 URLs whose path did not change, which must answer without redirecting. `--probe-query` adds a query parameter to each URL to check that the host passes query strings on.

### When something is wrong

To see what a broken deployment looks like, three rules were changed in a copy of `redirects.csv`: one removed, one made a 302, and one pointed at the home page.

```text
Checking 1071 URLs on http://127.0.0.1:4300 (left out 44 mappings that need review; use --include-review).
Wrote verify-broken.json
1068 passed, 0 with warnings, 3 with errors.
  error   no_redirect: 1 (no redirect)
  error   homepage: 1 (redirects to the home page)
  error   target_error: 1 (ends in a 4xx or 5xx response)
  error   temporary: 1 (temporary redirect where a permanent one was expected)
```

The command exits with `1`, which fails a CI job. `report verify-broken.json` explains each one:

```markdown
| Old URL                    | Expected                     | Ended at                   | Status | Findings                      | Note                             |
| -------------------------- | ---------------------------- | -------------------------- | ------ | ----------------------------- | -------------------------------- |
| `/solutions/fintech`       | `/industries/fintech`        | `/`                        | 200    | `homepage`                    | ends at /                        |
| `/products/edge-cache`     | `/platform/content-delivery` | `/products/edge-cache`     | 404    | `no_redirect`, `target_error` | answered 404 without redirecting |
| `/products/object-storage` | `/platform/object-storage`   | `/platform/object-storage` | 200    | `temporary`                   | first hop is 302                 |
```

### On a real server

The same check against the nginx export, loaded into nginx in a container and published on port 4302, first failed for 1,034 URLs with `host_mismatch`: nginx builds absolute `Location` headers from its own port, 80, so every redirect pointed at the wrong port. With `absolute_redirect off;` in the server block, which the export's header now says to add, all 1,071 URLs passed. This is the kind of deployment detail that only shows up when the redirects are requested for real.

## 6. In CI

[`action.yml`](../action.yml) runs `verify` in GitHub Actions and writes the Markdown report to the job summary. The README shows a workflow that checks every Vercel preview deployment. A pull request that breaks a redirect then fails before it reaches production.

## Clean up

```sh
kill %1 %2 %3
```
