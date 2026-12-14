# redirect-mapper

[![CI](https://github.com/adam-sch/redirect-mapper/actions/workflows/ci.yml/badge.svg)](https://github.com/adam-sch/redirect-mapper/actions/workflows/ci.yml)

A command-line tool for the riskiest part of a site relaunch: listing every old URL, mapping each one to a new URL, exporting the redirects for your host, and checking that they work.

**Status:** version 0.1.0. `inventory`, `map`, `export`, `verify` and `report` all work, and a GitHub Action runs `verify` on pull requests. Install it from npm (see [Quick start](#quick-start)). [`docs/walkthrough.md`](docs/walkthrough.md) follows a full migration of the fixture site with real output, and [`CHANGELOG.md`](CHANGELOG.md) lists what each version added.

Sample output, generated from the bundled fixture sites: [inventory CSV](test/__snapshots__/inventory-old-small.csv), [inventory JSON](test/__snapshots__/inventory-old-small.json), [inventory report](test/__snapshots__/report-old-small.md), [map CSV](test/__snapshots__/map-small.csv), [unmapped CSV](test/__snapshots__/unmapped-small.csv), [map JSON](test/__snapshots__/map-small.json), [mapping report](test/__snapshots__/report-map-small.md), exports for [Next.js](test/__snapshots__/export-small-next.mjs), [Vercel](test/__snapshots__/export-small-vercel.json), [Netlify](test/__snapshots__/export-small-netlify.txt), [Cloudflare](test/__snapshots__/export-small-cloudflare.csv), [nginx](test/__snapshots__/export-small-nginx.conf) and [Apache](test/__snapshots__/export-small-apache.conf), and a [verify report](test/__snapshots__/report-verify-small.md).

## Features

- **Inventory from any source.** Reads sitemaps, sitemap indexes (nested too) and gzipped sitemaps, finds a site's sitemaps through robots.txt, or reads URL lists exported from analytics tools (text or CSV).
- **Finds what the sitemap misses.** With `--crawl-depth`, follows internal links level by level and marks URLs that no sitemap lists.
- **Records what a migration needs.** For every URL: first status, each redirect hop, final URL and status, content type, `<title>`, first `<h1>` and H1 count, canonical, meta robots, `X-Robots-Tag`, noindex, and a normalized comparison key.
- **Polite by default.** One limit on requests in flight, a minimum delay per host, robots.txt as [RFC 9309](https://datatracker.ietf.org/doc/html/rfc9309) describes (including `Crawl-delay`), timeouts that cover the body, and retries with exponential backoff that honor `Retry-After`. The default user agent is `redirect-mapper/<version>`, with no contact details.
- **Streams large sites.** CSV and JSON are written while URLs are fetched, and HTML and sitemaps are parsed as they arrive.
- **Repeatable output.** Rows come out in input order whatever the concurrency, so two runs can be diffed ([ADR 1](docs/adr/0001-deterministic-output-order.md)).
- **Configurable URL normalization.** Lowercase, trailing-slash policy, index files, percent-encoding, tracking parameters (drop list or allowlist), locale-prefix rewrites, protocol and host aliases. Property-based tests check that normalizing twice gives the same result as once.
- **Maps old URLs to new ones.** Exact and normalized paths, path-segment rules, slugs and title similarity, in that order, each with a match type and a confidence score. Low-confidence rows are flagged for review, manual overrides win over everything, and unmapped URLs get a suggested fallback that is never the home page by default.
- **Exports redirects for your host.** Next.js, `vercel.json` and Vercel bulk redirects, Netlify, Cloudflare bulk redirects, nginx, Apache and CSV. Chains are flattened, loops dropped, and each host's matching rules and documented limits are checked, so nothing is written that the host would match differently.
- **Checks the redirects on the real site.** `verify` requests every old URL on a live or preview deployment and reports chains, loops, 4xx and 5xx targets, temporary redirects, wrong hosts or protocols, trailing-slash and case differences, dropped query strings and redirects to the home page.
- **Made for CI.** `--fail-on` turns findings such as 5xx responses or redirect loops into exit code 1.
- **A Markdown report** of a mapping (counts by match type, rows to review, unmapped URLs) and of an inventory: redirect chains, temporary redirects, errors, noindex pages, canonical mismatches, sitemap problems, missing and duplicate titles, and URLs that collapse to one key.

## Quick start

Requires Node.js 22.18 or later.

```sh
npm install --global redirect-mapper
redirect-mapper --help
```

Or run it without installing: `npx redirect-mapper --help`.

To try it against the local fixture site, a fictional company called Acme Cloud with about 1,200 URLs and deliberate problems ([fixtures/acme-cloud](fixtures/acme-cloud/README.md)), work from a clone. That needs pnpm 10:

```sh
git clone https://github.com/adam-sch/redirect-mapper.git
cd redirect-mapper
pnpm install
pnpm build
node fixtures/acme-cloud/serve.ts --site old --port 4100 &
node fixtures/acme-cloud/serve.ts --site new --port 4200 &
node dist/cli.js inventory http://127.0.0.1:4100/sitemap.xml --crawl-depth 2 --delay 0 --json old.json --csv old.csv
node dist/cli.js inventory http://127.0.0.1:4200/sitemap.xml --crawl-depth 2 --delay 0 --json new.json --csv new.csv
node dist/cli.js --config examples/redirect-mapper.config.json map --old old.json --new new.json \
  --overrides examples/acme-cloud-overrides.csv --csv map.csv --unmapped unmapped.csv --json map.json
node dist/cli.js report old.json map.json --out report.md
node dist/cli.js export map.json --format nginx --origin https://www.acme-cloud.example --out redirects.conf
node dist/cli.js export map.json --format csv --out redirects.csv
# serve the new site again with the redirects installed, as a host would
node fixtures/acme-cloud/serve.ts --site new --port 4300 --redirects redirects.csv &
node dist/cli.js verify --redirects map.json --base http://127.0.0.1:4300 --delay 0 --json verify.json
node dist/cli.js report verify.json --out verify.md
kill %1 %2 %3   # stop the fixture servers
```

`--delay 0` is only for local fixtures. Keep the default delay for real sites.

No environment variables are used.

## Commands

### `inventory <inputs...>`

```sh
redirect-mapper inventory https://www.example.com/sitemap.xml
redirect-mapper inventory https://www.example.com/ --crawl-depth 2
redirect-mapper inventory top-pages.csv --base https://www.example.com --csv old.csv
redirect-mapper inventory sitemap.xml --fail-on 5xx,loop --json -
```

Inputs are detected automatically (override with `--type sitemap|site|list`):

| Input                                                  | Read as                                                                                                                                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL ending in `.xml` or `.gz`, or containing `sitemap` | Sitemap or sitemap index                                                                                                                                                                                   |
| Any other URL                                          | Site: sitemaps from robots.txt `Sitemap:` lines, else `/sitemap.xml`. The URL itself is also inventoried.                                                                                                  |
| Local `.xml` or `.gz` file                             | Sitemap file                                                                                                                                                                                               |
| Any other local file                                   | URL list. `.csv` files use a `url`, `address`, `loc`, `page`, `page path` or `landing page` column, or the first column. Other files have one URL per line; `#` starts a comment. `--base` resolves paths. |

| Option                  | Default                     | Meaning                                                                                              |
| ----------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `--csv <file>`          | `inventory.csv`             | CSV output. `-` writes to stdout.                                                                    |
| `--json <file>`         | `inventory.json`            | JSON output. `-` writes to stdout. Given only one of `--csv` and `--json`, only that one is written. |
| `-d, --crawl-depth <n>` | `0`                         | Follow internal links this many levels deep.                                                         |
| `--concurrency <n>`     | `4`                         | Most requests in flight.                                                                             |
| `--delay <ms>`          | `250`                       | Minimum time between request starts to one host.                                                     |
| `--timeout <ms>`        | `15000`                     | Timeout per request, including the body.                                                             |
| `--retries <n>`         | `2`                         | Retries after network errors, timeouts, and 408, 425, 429, 500, 502, 503 or 504 responses.           |
| `--user-agent <ua>`     | `redirect-mapper/<version>` | Its product token selects the robots.txt group.                                                      |
| `--ignore-robots`       |                             | Skip robots.txt rules. Only for sites you control.                                                   |
| `--max-urls <n>`        | `100000`                    | Stop adding URLs after this many.                                                                    |
| `--include <regex>`     |                             | Keep only URLs whose path and query match. Repeatable.                                               |
| `--exclude <regex>`     |                             | Skip URLs whose path and query match. Repeatable.                                                    |
| `--fail-on <list>`      |                             | See [exit codes](#exit-codes).                                                                       |
| `--base <url>`          |                             | Resolve paths in URL lists against this origin.                                                      |

Redirects are followed hop by hop on the site's hosts (the hosts of the inputs plus `inventory.allowedHosts`). A redirect to another host is recorded but not followed. Each hop is checked against robots.txt.

#### Output

One row (CSV) or object (JSON) per URL:

| CSV column                               | Meaning                                                                                                                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`                                    | The URL as listed or linked, without its fragment                                                                                                                                |
| `normalized_url`                         | Comparison key from the `normalize` settings                                                                                                                                     |
| `source`                                 | `sitemap`, `list`, `seed` (a site URL given as input) or `crawl`                                                                                                                 |
| `in_sitemap`                             | Whether a loaded sitemap lists the URL                                                                                                                                           |
| `depth`, `found_on`                      | Link depth, and the sitemap, list or page where the URL was found                                                                                                                |
| `lastmod`                                | From the sitemap                                                                                                                                                                 |
| `outcome`                                | `ok`, `client_error`, `server_error`, `other`, `redirect_external`, `redirect_loop`, `too_many_redirects`, `invalid_redirect`, `robots_disallowed`, `timeout` or `network_error` |
| `status`                                 | Status of the first response                                                                                                                                                     |
| `final_url`, `final_status`              | Where the redirects ended                                                                                                                                                        |
| `redirect_count`, `redirect_chain`       | Hops, as `301 https://… -> 308 https://…`                                                                                                                                        |
| `content_type`                           | Media type of the final response                                                                                                                                                 |
| `title`, `h1`, `h1_count`, `canonical`   | From the final HTML page                                                                                                                                                         |
| `meta_robots`, `x_robots_tag`, `noindex` | Indexing directives                                                                                                                                                              |
| `response_ms`                            | Time spent on this URL, redirects and retries included                                                                                                                           |
| `error`                                  | Details for errors and disallowed URLs                                                                                                                                           |

The JSON file has the same records (with redirect hops as objects) plus the effective config, every sitemap loaded or failed, robots.txt results per origin, and a summary. CSV cells that start with `=`, `+`, `-` or `@` get a leading `'`, so spreadsheet apps do not run page titles as formulas.

### `map --old <file> --new <file>`

```sh
redirect-mapper map --old old.json --new new.json
redirect-mapper map --old old.csv --new new.csv --json map.json --fail-on unmapped
```

Maps every old URL to a URL on the new site. Inputs are inventories of each site: the JSON from `inventory --json`, the inventory CSV, or a crawler export with a URL column (`url`, `address` or similar) and optional status, final URL, title and H1 columns. Only new URLs that answered 2xx without redirecting are used as targets. Origins are ignored when comparing, so an inventory of a preview deployment maps to production paths.

Strategies run in order, and the first that finds exactly one new page wins:

| `match_type` | Rule                                                                                                                                                                                                         |        Confidence |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------: |
| `override`   | A row in the `--overrides` file                                                                                                                                                                              |               1.0 |
| `exact`      | Same path and query                                                                                                                                                                                          |               1.0 |
| `normalized` | Same path and query after the [`normalize` settings](#configuration)                                                                                                                                         |              0.95 |
| `rule`       | A [path-segment rule](#path-segment-rules) whose result is a page on the new site                                                                                                                            |               0.9 |
| `slug`       | The only new page with the same last segment, compared without case, accents or punctuation (`caf%C3%A9-notes` matches `cafe-notes`)                                                                         |               0.8 |
| `slug`       | Several new pages share the slug, and one shares more parent segments with the old URL (`/products/storage/features` → `/platform/storage/features`)                                                         |               0.7 |
| `title`      | The new page whose title (site-name suffix removed) or H1 is clearly the most similar, by character-bigram similarity at or above `map.titleMinSimilarity` (0.8). A tie within 0.05 leaves the URL unmapped. | similarity × 0.85 |

Mappings below `map.reviewThreshold` (default 0.8) get `needs_review = true`, so title matches pass only when the titles are nearly identical. Titles of old pages that answered with an error are never compared. Slugs shorter than three characters or without a letter (`2`, `en`, `2024`) are never matched on. An old URL that already redirects inside the site is matched by the page it lands on, so the new redirect skips the old chain; the note says so. An old URL that redirects to another host is left unmapped with the reason `external_redirect`.

URLs no strategy can map go to a separate list with a reason (`no_match`, `ambiguous` or `external_redirect`) and a suggested fallback: the new URL of the nearest parent path that was mapped or exists on the new site. The home page is never suggested unless `map.fallbackToHome` is set, because a redirect to the home page usually reads as a soft 404.

| Option                   | Default        | Meaning                                                                                                      |
| ------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------ |
| `--old <file>`           |                | Inventory of the old site                                                                                    |
| `--new <file>`           |                | Inventory of the new site                                                                                    |
| `--csv <file>`           | `map.csv`      | Mappings: `old_url`, `new_url`, `match_type`, `confidence`, `needs_review`, `old_title`, `new_title`, `note` |
| `--unmapped <file>`      | `unmapped.csv` | Unmapped URLs: `old_url`, `old_status`, `old_title`, `reason`, `suggested_fallback`, `fallback_from`, `note` |
| `--json <file>`          |                | Summary, mappings and unmapped URLs. Given any of the three outputs, only those are written.                 |
| `--review-threshold <n>` | `0.8`          | Flag mappings below this confidence                                                                          |
| `--fail-on <list>`       |                | `unmapped`, `review`: exit with code 1 when any are found                                                    |

#### Path-segment rules

Rules in `map.rules` rewrite whole sections at once. `:name` matches one path segment and `:name*`, only at the end, matches the rest of the path, including nothing. Rules are tried in order on the normalized old path, and a rule only maps a URL when its result is a page in the new inventory, so a rule never creates a redirect to a page that was dropped. When it misses, the note says which path it produced.

```json
{
  "map": {
    "rules": [
      { "from": "/blog/:year/:month/:slug", "to": "/resources/blog/:slug" },
      { "from": "/products/:product/:rest*", "to": "/platform/:product/:rest*" }
    ]
  }
}
```

#### Overrides

`--overrides overrides.csv` takes manual mappings that win over every strategy: a CSV file with an old column (`old_url`, `old`, `from` or `source`) and a new column (`new_url`, `new`, `to` or `target`), so an edited `map.csv` works as is. Values are absolute URLs or paths; paths are resolved against the most common origin of each inventory. An override applies to every old URL with the same normalized key (`/company/` also covers `/company/index.html`). Overrides for URLs the old inventory does not list, such as URLs from analytics, are added at the end. Two overrides for the same old URL are an error, reported with their line numbers.

Rows keep the order of the old input, and the JSON has no timestamps, so the same inputs always give the same files.

### `verify --redirects <file> --base <url>`

```sh
redirect-mapper verify --redirects map.json --base https://preview.example.com
redirect-mapper verify -r redirects.csv -b https://staging.example.com --csv verify.csv --json verify.json
redirect-mapper verify -r map.json -b "$PREVIEW_URL" --origin https://www.example.com \
  -H "x-vercel-protection-bypass: $BYPASS_SECRET" --fail-on warning
```

Requests every old URL on the site at `--base`, follows its redirects hop by hop, and checks where it ends up. The file is a mapping (the JSON from `map --json`, or a map CSV) or the CSV from `export --format csv`. A mapping also lists URLs whose path did not change; those should answer 2xx without redirecting. Mappings that need review are left out unless `--include-review` is given, as in `export`.

Redirects are followed only on `--base`. When the new site redirects to its production domain, pass it as `--origin`, so a redirect there counts as on the site. `-H` adds request headers, such as a token that lets the check through a preview deployment's protection. `--probe-query` adds `?redirect_mapper_probe=1` to URLs without a query, to check that the host passes query strings on. Requests use the same concurrency, delay, timeout and retry settings as `inventory`.

| Finding              | Severity | Meaning                                                                                     |
| -------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `no_redirect`        | error    | The old URL answered without redirecting                                                    |
| `wrong_target`       | error    | It ended on another page than the mapping says                                              |
| `homepage`           | error    | It ended on the home page instead of the mapped page, a common sign of a catch-all redirect |
| `target_error`       | error    | The last response was 4xx or 5xx                                                            |
| `temporary`          | error    | The first hop was 302, 303 or 307 where 301 or 308 was expected                             |
| `loop`               | error    | The redirects came back to a URL already visited                                            |
| `too_many_redirects` | error    | More hops than `http.maxRedirects` (default 10)                                             |
| `invalid_redirect`   | error    | A redirect without a valid `Location`                                                       |
| `host_mismatch`      | error    | It left for another host, or another port                                                   |
| `protocol_mismatch`  | error    | It moved to the same host on another protocol, such as `https` to `http`                    |
| `request_failed`     | error    | No response after all retries                                                               |
| `chain`              | warning  | It took more than one hop                                                                   |
| `trailing_slash`     | warning  | It ended on the mapped page with or without a trailing slash                                |
| `case`               | warning  | It ended on the mapped page in different case                                               |
| `query_dropped`      | warning  | A query parameter of the request was not passed on                                          |
| `home_target`        | warning  | The mapping itself points at the home page                                                  |

`--csv` writes one row per URL (`source`, `expect`, `expected`, `result`, `findings`, `expected_status`, `first_status`, `hops`, `final_url`, `final_status`, `note`), and `--json` writes the same results with a summary; `report verify.json` turns that into Markdown. The command exits with `1` when there are errors, or warnings too with `--fail-on warning`, and with `3` when no URL could be reached at all.

### GitHub Action

`action.yml` runs `verify` in a workflow, writes the Markdown report to the job summary, and fails the step when redirects are broken. For a Vercel preview, run it when a deployment succeeds:

```yaml
on: deployment_status

jobs:
  redirects:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: adam-sch/redirect-mapper@v0.1.0
        with:
          redirects: migration/map.json
          base-url: ${{ github.event.deployment_status.target_url }}
          origin: https://www.acme-cloud.example
          headers: |
            x-vercel-protection-bypass: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
```

Copy the protection bypass secret from the Vercel project settings into a repository secret. Inputs: `redirects` and `base-url` (required), `origin`, `fail-on` (`error` or `warning`), `headers` (one per line), `args` (more `verify` options, such as `--include-review --probe-query`) and `node-version` (default 24). Outputs: `errors`, `warnings`, and the paths of the `csv` and `json` files, named after the step so the action can run more than once in a job. The action builds the tool from its own checkout, so it runs the version the action is pinned to. CI runs the action against the fixture site on every pull request, once with every redirect installed and once with one missing.

### `report <files...>`

```sh
redirect-mapper report inventory.json > report.md
redirect-mapper report map.json --out mapping.md
redirect-mapper report verify.json >> "$GITHUB_STEP_SUMMARY"
redirect-mapper report old.json map.json --out report.md --limit 100 --fail-on chain
```

Takes an inventory JSON, a map JSON and a verify JSON, at most one of each, and tells them apart by their contents. For a verify run it writes counts by finding and every URL with an error or a warning. For a map it writes counts by match type and unmapped reason, the rows that need review, and every unmapped URL with its suggested fallback. For an inventory it writes counts by outcome, source and content type, redirect chains, temporary redirects, broken and external redirects, 4xx and 5xx responses, timeouts, noindex pages, canonicals that point elsewhere, URLs disallowed by robots.txt, sitemap problems, sitemap URLs that do not answer 200 directly, URLs missing from sitemaps, missing and duplicate titles, missing and repeated H1s, and URLs that collapse to the same normalized key. Tables show at most `--limit` rows (default 50). The report depends only on its input files, so it can be committed and diffed. `--fail-on` applies to the inventory; use `map --fail-on` for mappings.

### `export <map> --format <format>`

```sh
redirect-mapper export map.json --format csv > redirects.csv
redirect-mapper export map.csv --format csv --out redirects.csv --status 308 --include-review
```

Turns a mapping into redirect rules. The input is the JSON from `map --json`, or a CSV with `old_url` and `new_url` columns (and optionally `needs_review`), so an edited `map.csv` works as is. Before writing, it:

- keeps the path and query of each old URL as they were requested, since the server has to match them;
- skips URLs whose path did not change;
- leaves out mappings that need review, unless `--include-review` is given;
- keeps the first mapping for an old URL listed twice, and warns when the duplicates disagree;
- follows chains (`/a` → `/b` while `/b` → `/c`) so every redirect points at its final target, and drops loops with a warning;
- writes targets on the new site as paths, or as absolute URLs on `--origin` (for example `--origin https://www.acme.example`) when the new inventory was taken from a preview deployment.

`--status` sets the status code: `301` (default), `302`, `307` or `308`. Warnings go to stderr; `--fail-on-warning` exits with `1` when there are any.

| Format        | Output                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `csv`         | `source,target,status` rows, for spreadsheets and other tools                                                     |
| `next`        | An ES module with the array for `redirects()` in `next.config`                                                    |
| `vercel`      | `vercel.json` with a `redirects` array                                                                            |
| `vercel-bulk` | CSV for [Vercel bulk redirects](https://vercel.com/docs/routing/redirects/bulk-redirects)                         |
| `netlify`     | A Netlify `_redirects` file                                                                                       |
| `cloudflare`  | CSV for a [Cloudflare bulk redirect list](https://developers.cloudflare.com/rules/url-forwarding/bulk-redirects/) |
| `nginx`       | A `map` from `$uri` to the target, for the http block                                                             |
| `apache`      | `RedirectMatch` lines, for the server config or `.htaccess`                                                       |
| `apache-map`  | A `RewriteMap` text file, for the server or virtual host config                                                   |

Each format writes what its host can match and leaves out the rest with a warning. What each host does differently:

- **`next` and `vercel`** match the path only, so old URLs with a query string become rules with `has` query conditions, placed before rules for the bare path. Pattern characters such as `(`, `:` and `*` in old paths are escaped. Statuses 307 and 308 are written as `permanent`, and 301 and 302 as `statusCode`. Redirects that only add or remove a trailing slash are left out with a note: set `trailingSlash` in the config instead, since such rules can loop.
- **`next`** matches without regard to case, so a redirect that only changes case would loop and is left out with a warning, and of two old URLs that differ only in case, the first one wins. Next.js warns about routing performance above 1,000 headers, redirects and rewrites, so the export warns there too.
- **`vercel`** allows 2,048 routes per deployment and 4,096 characters in a source or destination; the export warns past either.
- **`vercel-bulk`** writes exact, case-sensitive rules that pass the query string on. Bulk redirects ignore the query when matching, so old URLs with one are left out with a warning. Point `bulkRedirectsPath` in `vercel.json` at the file. Bulk redirects need a Pro or Enterprise plan; Pro includes 1,000 per project, and the export notes when there are more.
- **`netlify`** writes forced rules (`301!`), so they apply even when a file exists at the old path. Netlify matches paths with or without a trailing slash, so redirects that only change the slash are left out with a note (use Pretty URLs), and of two old URLs that differ only by a slash, the first one wins. Old URLs with a query string, or with `:` or `*` in the path, cannot be matched exactly and are left out with a warning. Netlify documents 301 and 302 only, so other statuses get a warning, as do files of 10,000 rules or more, where Netlify suggests wildcards or Edge Functions.
- **`cloudflare`** writes rows without a header: the old host and path as the source, so it matches http and https, and an absolute target with the query string passed on. Use `--origin` so targets point at production. Sources cannot include a query, so those URLs are left out with a warning. Cloudflare limits bulk redirects across all lists in an account by plan (Free 10,000, Pro 25,000, Business 50,000, Enterprise 1,000,000), and the export names the plan a larger list needs.
- **`nginx`** writes a `map` keyed on `$uri`, which nginx decodes and normalizes, so keys are decoded paths. The file's header shows the `if`/`return` line for the server block, which passes the query string on unless a target has its own. nginx compares map keys without regard to case, so case-only redirects and later sources that differ only in case are handled as for `next`. The file sets `map_hash_bucket_size` and `map_hash_max_size` to fit its keys, since with the defaults nginx refuses to start once a key is longer than 46 bytes.
- **`apache`** writes `RedirectMatch` lines anchored to the whole decoded path, which work in `.htaccess` too. mod_alias percent-encodes the target's path, so targets are written decoded, and a target whose decoded path would read differently (an encoded `%`, `?` or `#`) is left out with a warning.
- **`apache-map`** writes a `RewriteMap` text file, with the `RewriteRule` that uses it in the header. RewriteMap is not allowed in `.htaccess`. A text map cannot hold keys with spaces, so those are left out with a warning. For large sets, the header shows how to build a faster dbm map with `httxt2dbm`.

The `nginx`, `apache` and `apache-map` output was checked against nginx and Apache httpd 2.4 in containers, including encoded, non-ASCII and pattern characters, query strings and a 20,000-key nginx map.

Limits change; they were checked against each host's documentation in December 2026.

### `config`

`redirect-mapper config` prints the effective config (defaults merged with your file) as JSON. `config --schema` prints the JSON Schema.

### Exit codes

| Code | Meaning                                                                    |
| ---- | -------------------------------------------------------------------------- |
| `0`  | Finished, and nothing matched `--fail-on`                                  |
| `1`  | Finished, but at least one `--fail-on` condition matched                   |
| `2`  | Usage error: bad arguments, invalid config file or invalid inventory file  |
| `3`  | Could not finish: input unreachable, no URLs found, or output not writable |

`--fail-on` takes a comma-separated list: `error` (timeouts, network errors, loops, too many redirects, redirects without a valid `Location`), `loop`, `4xx`, `5xx`, `redirect` (any redirect), `chain` (two or more hops), `noindex`, `sitemap` (a sitemap failed to load). For example, to fail a pipeline when a sitemap lists URLs that redirect or error:

```sh
redirect-mapper inventory https://staging.example.com/sitemap.xml --fail-on redirect,4xx,5xx,error --csv - > /dev/null
```

## Configuration

Settings come from, in order of precedence: command-line flags, then `redirect-mapper.config.json` in the working directory (or the file passed with `--config`), then defaults. Unknown keys are rejected so typos fail loudly. Add `"$schema"` for editor autocomplete: `./node_modules/redirect-mapper/config.schema.json` once installed from npm, or [`config.schema.json`](config.schema.json) in this repo.

```json
{
  "$schema": "./config.schema.json",
  "http": { "concurrency": 4, "delayMs": 250 },
  "inventory": { "crawlDepth": 2, "exclude": ["^/search", "^/internal/"] },
  "normalize": {
    "localePrefixes": { "/de/": "/de-de/" },
    "protocol": "https",
    "hostAliases": { "acme-cloud.example": "www.acme-cloud.example" }
  }
}
```

A tested example is in [examples/redirect-mapper.config.json](examples/redirect-mapper.config.json).

| Key                             | Default                                                   | Meaning                                                                                                                  |
| ------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `http.userAgent`                | `redirect-mapper/<version>`                               | User-Agent header                                                                                                        |
| `http.concurrency`              | `4`                                                       | Most requests in flight (1 to 64)                                                                                        |
| `http.delayMs`                  | `250`                                                     | Minimum time between request starts to one host                                                                          |
| `http.timeoutMs`                | `15000`                                                   | Timeout per request, including the body                                                                                  |
| `http.retries`                  | `2`                                                       | Retries after network errors, timeouts, and 408, 425, 429, 500, 502, 503 or 504 responses                                |
| `http.retryBaseDelayMs`         | `500`                                                     | Backoff base: attempt _n_ waits between half and all of `base × 2ⁿ`, capped at 30 s. `Retry-After` wins, capped at 60 s. |
| `http.maxRedirects`             | `10`                                                      | Hops followed before `too_many_redirects`                                                                                |
| `http.maxBodyBytes`             | `5242880`                                                 | Most bytes of an HTML page read                                                                                          |
| `inventory.crawlDepth`          | `0`                                                       | Link depth to follow                                                                                                     |
| `inventory.allowedHosts`        | `[]`                                                      | Extra hosts treated as part of the site                                                                                  |
| `inventory.include` / `exclude` | `[]`                                                      | Regular expressions matched against path and query                                                                       |
| `inventory.maxUrls`             | `100000`                                                  | Most URLs added                                                                                                          |
| `inventory.robots`              | `"respect"`                                               | `"respect"` or `"ignore"`                                                                                                |
| `inventory.respectCrawlDelay`   | `true`                                                    | Slow down to robots.txt `Crawl-delay` when it is longer than `http.delayMs`                                              |
| `normalize.lowercase`           | `true`                                                    | Lowercase the path (outside percent-escapes)                                                                             |
| `normalize.trailingSlash`       | `"strip"`                                                 | `"strip"`, `"add"` (skips paths that look like files) or `"keep"`                                                        |
| `normalize.indexFiles`          | `index.html`, `index.htm`, `index.php`, `default.aspx`    | File names removed from the end of a path                                                                                |
| `normalize.collapseSlashes`     | `true`                                                    | Turn `//` into `/` in the path                                                                                           |
| `normalize.query.allow`         | `null`                                                    | When set, keep only these parameters (`*` is a wildcard)                                                                 |
| `normalize.query.drop`          | `utm_*`, `gclid`, `fbclid`, `msclkid` and other click IDs | Parameters removed when `allow` is not set                                                                               |
| `normalize.query.sort`          | `true`                                                    | Sort parameters by name, keeping repeated names in order                                                                 |
| `normalize.localePrefixes`      | `{}`                                                      | Prefix rewrites such as `{"/de/": "/de-de/"}` or `{"/en/": "/"}`                                                         |
| `normalize.protocol`            | `"keep"`                                                  | `"keep"`, `"https"` or `"http"`                                                                                          |
| `normalize.hostAliases`         | `{}`                                                      | Hosts rewritten to a canonical host                                                                                      |
| `map.reviewThreshold`           | `0.8`                                                     | Mappings below this confidence are flagged for review                                                                    |
| `map.fallbackToHome`            | `false`                                                   | Suggest the home page when no parent section maps                                                                        |
| `map.titleMinSimilarity`        | `0.8`                                                     | Lowest title or H1 similarity that counts as a match                                                                     |
| `map.rules`                     | `[]`                                                      | [Path-segment rules](#path-segment-rules), tried in order                                                                |

Normalization only builds the comparison key in `normalized_url`; requests always use the URL as found. Fragments and credentials are always dropped from the key, and the schema rejects locale and host rules that would make normalizing twice give a different result.

## Architecture

```mermaid
flowchart LR
  input["Inputs<br/>sitemap, site URL, URL list"] --> sources[Sources]
  sources -->|robots.txt Sitemap lines| sitemaps["Sitemap loader<br/>gzip, nested indexes"]
  sitemaps --> queue["Queue<br/>one level at a time"]
  sources --> queue
  queue --> inspect["Inspect URL<br/>robots check, redirect hops"]
  inspect --> client["HTTP client<br/>concurrency, delay, timeout, retry"]
  inspect --> html["HTML extractor<br/>title, H1, canonical, robots, links"]
  html -->|links, when crawling| queue
  inspect --> ordered[Ordered writer]
  ordered --> csv[CSV stream]
  ordered --> json[JSON stream]
  json --> mapper["map<br/>override, exact, normalized, rule, slug, title"]
  newjson["Inventory of the new site"] --> mapper
  mapper --> mapcsv["map.csv, unmapped.csv, map.json"]
  json --> report[report: Markdown]
  mapcsv --> report
  mapcsv --> export["export<br/>chains flattened, host formats"]
  export --> hosts["next, vercel, netlify, cloudflare,<br/>nginx, apache, csv"]
  hosts --> site["Live or preview site"]
  mapcsv --> verify["verify<br/>hop by hop, findings"]
  site --> verify
  verify --> report
```

| Directory             | Contents                                                           |
| --------------------- | ------------------------------------------------------------------ |
| `src/cli`             | Commands, option parsing and exit codes                            |
| `src/config`          | zod schema, loader and JSON Schema generation                      |
| `src/http`            | HTTP client, per-host delay, retry and backoff                     |
| `src/robots`          | robots.txt cache                                                   |
| `src/sitemap`         | Streaming sitemap parser and loader                                |
| `src/html`            | Streaming HTML field extractor                                     |
| `src/inventory`       | Input sources, URL inspection, the crawl loop, records and summary |
| `src/map`             | Page loading, match strategies, rules, overrides and fallbacks     |
| `src/export`          | Redirect building, chain flattening and one module per host format |
| `src/verify`          | Expected redirects, the hop-by-hop check and its findings          |
| `src/output`          | Streaming CSV and JSON writers                                     |
| `src/report`          | Inventory analysis and Markdown rendering                          |
| `src/url`             | Normalization helpers                                              |
| `fixtures/acme-cloud` | Local fixture sites used by the tests                              |

Key decisions:

1. [Deterministic output order](docs/adr/0001-deterministic-output-order.md)
2. [One streaming parser for HTML and sitemaps](docs/adr/0002-one-streaming-parser.md)
3. [How robots.txt failures are handled](docs/adr/0003-robots-txt-failures.md)
4. [TypeScript 7 for builds, TypeScript 6 for linting](docs/adr/0004-typescript-7-and-6.md)
5. [Match strategy order and confidence](docs/adr/0005-match-strategy-order.md)
6. [Export leaves out what a host cannot match exactly](docs/adr/0006-export-exact-or-left-out.md)
7. [What verify counts as an error](docs/adr/0007-verify-errors-and-warnings.md)

## Dependencies

Runtime dependencies are kept to six. HTTP, gzip and streams come from Node itself (`fetch`, `node:zlib`, `node:stream`). Sizes are the unpacked sizes npm reports for each package alone.

| Package                                                      | Why                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [commander](https://www.npmjs.com/package/commander)         | Subcommands, help text and option parsing, with no dependencies of its own (207 KB).                                                                                                                                                                                   |
| [zod](https://www.npmjs.com/package/zod)                     | Validates the config file and inventory JSON where they enter the tool, with readable errors, and generates `config.schema.json`. One schema gives the types, the validation and the editor schema. It is the largest dependency (6.1 MB).                             |
| [htmlparser2](https://www.npmjs.com/package/htmlparser2)     | A streaming parser used for both HTML and sitemap XML, so neither is held in memory as a tree. It replaces a separate XML parser such as fast-xml-parser ([ADR 2](docs/adr/0002-one-streaming-parser.md)) (235 KB, plus four small dependencies from the same author). |
| [p-limit](https://www.npmjs.com/package/p-limit)             | The global limit on requests in flight (16 KB, one dependency).                                                                                                                                                                                                        |
| [robots-parser](https://www.npmjs.com/package/robots-parser) | robots.txt matching: wildcards, `$`, Allow/Disallow precedence, user-agent groups, `Crawl-delay` and `Sitemap` lines, with no dependencies (72 KB).                                                                                                                    |
| [csv-parse](https://www.npmjs.com/package/csv-parse)         | Reads URL lists exported from analytics and crawling tools, which come with byte-order marks, quoted fields and varying columns (1.6 MB, several builds; no dependencies). Writing CSV takes a few lines in `src/output/csv.ts`, so there is no writer dependency.     |

Title similarity (Sørensen–Dice over character bigrams) is about 30 lines in `src/map/similarity.ts`, so there is no string-similarity dependency.

Development tools: TypeScript 7 for `tsc` and the TypeScript 6 API for typescript-eslint ([ADR 4](docs/adr/0004-typescript-7-and-6.md)), ESLint with typescript-eslint's strict type-checked rules, Prettier, Vitest (with Vite), fast-check for property-based tests, and `@types/node` 22 to match the oldest supported Node.js.

## Development

```sh
pnpm install
pnpm check        # typecheck, lint, format check, tests, build
pnpm test:watch
pnpm test:perf    # inventories and maps 10,000 generated URLs
pnpm fixtures --site old|new|large [--scale full|small] [--port 4100]
pnpm schema       # regenerate config.schema.json after changing the config schema
```

Sources are TypeScript run directly by Node (type stripping) for scripts and fixtures, and compiled to `dist/` for the CLI.

## Tests and CI

The tests run against local fixture servers ([fixtures/acme-cloud](fixtures/acme-cloud/README.md)), never the internet. The old fixture site includes redirect chains, a loop, a 12-hop chain, case mismatches, pages missing from the sitemap, noindex pages (meta tag and header), flaky, rate-limited and slow pages, a redirect without a `Location`, robots.txt rules, and plain, gzipped, nested, cyclic and broken sitemaps. A new version of the site has a different URL structure, and a catalog records every page's real new path, so mapping is scored against ground truth.

- **Unit and integration tests** (Vitest, 314 tests): the HTTP client never exceeds its concurrency, spaces requests by the delay, sends the user agent and retries correctly; robots.txt handling follows RFC 9309; no disallowed URL is ever requested; every trap shows up with the right outcome; output order does not depend on concurrency; each match strategy, rule, override and fallback behaves as documented; `verify` reports each finding against redirects installed on the fixture site, right and wrong on purpose.
- **Ground-truth mapping test.** The small old fixture site (91 URLs) is inventoried and mapped to the new one (62 pages) with the example config and [three overrides](examples/acme-cloud-overrides.csv). The result: 69 mapped, 3 of them flagged for review, and 22 unmapped, 12 of those with a suggested fallback. Every mapping at or above the review threshold matches the catalog, and every old page that still exists on the new site is mapped.
- **Snapshot tests** of the inventory, map and unmapped CSV and JSON, the Markdown reports and every export format, kept as reviewable files in [`test/__snapshots__`](test/__snapshots__).
- **Property-based tests** (fast-check) for URL normalization: normalizing twice equals normalizing once, the output is already in WHATWG URL form, and each rule holds, across generated URLs and option sets. They found two real bugs during development (see the history of `src/url/path.ts`).
- **Performance test** with 10,000 generated URLs. On a shared 2-CPU container, the inventory took 5.1 to 6.1 s over four runs with concurrency 16 and no delay, peaking at 128 to 145 MB of heap, and 10,000 `normalizeUrl` calls took 63 to 159 ms. The CI budgets are loose (90 s and 400 MB) so they only catch accidental quadratic behavior or buffering. Mapping 10,000 old URLs to 10,000 new pages, with a third each matched by rule, slug and title, took 0.4 s on a desktop machine over three runs; the budget is 60 s.

GitHub Actions runs typecheck, lint and format check, then tests, build and a smoke test of the built CLI on Node 22, 24 and 26, the performance test, and the GitHub Action against the fixture site, on every pull request and on pushes to `main`.

## Roadmap

- [x] [Phase 1](https://github.com/adam-sch/redirect-mapper/issues/1): `inventory` and `report`, fixture server, CI
- [x] [Phase 2](https://github.com/adam-sch/redirect-mapper/issues/2): `map`: exact, normalized, slug, path-rule and title matching, with confidence scores and manual overrides
- [x] [Phase 3](https://github.com/adam-sch/redirect-mapper/issues/3): `export` for Next.js, Vercel, Netlify, Cloudflare, nginx, Apache and CSV, with host limits
- [x] [Phase 4](https://github.com/adam-sch/redirect-mapper/issues/4): `verify` against a live or preview site, and a GitHub Action
- [ ] [Phase 5](https://github.com/adam-sch/redirect-mapper/issues/5): a full migration [walkthrough](docs/walkthrough.md) and the 0.1.0 release are done; publishing to npm is still to come

## License

[MIT](LICENSE)
