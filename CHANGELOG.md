# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-12

The first release. Not published to npm; install from a clone.

### Added

- `inventory`: lists every URL of a site from sitemaps (nested, gzipped, found through robots.txt), URL lists from analytics or crawl exports, and optional link crawling. Records redirect hops, final status, titles, H1s, canonicals and robots signals, while staying polite: one concurrency limit, a per-host delay, robots.txt per RFC 9309, timeouts and retries with backoff. Streams CSV and JSON in input order.
- Configurable URL normalization (case, trailing slashes, index files, percent-encoding, tracking parameters, locale prefixes, protocol and host aliases), tested with property-based tests.
- `map`: maps old URLs to new ones by override, exact path, normalized path, path-segment rule, slug and title similarity, with a confidence score per row, a review threshold, and suggested fallbacks for unmapped URLs.
- `export`: writes redirects for Next.js, `vercel.json`, Vercel bulk redirects, Netlify, Cloudflare bulk redirects, nginx, Apache (`RedirectMatch` and `RewriteMap`) and CSV. Chains are flattened, loops dropped, and each host's matching rules and documented limits are checked.
- `verify`: requests every old URL on a live or preview site and reports chains, loops, wrong targets, 4xx and 5xx targets, temporary redirects, host and protocol mismatches, trailing-slash and case differences, dropped query strings and redirects to the home page. Exits non-zero for CI.
- `report`: Markdown reports for inventories, mappings and verify runs.
- A GitHub Action (`action.yml`) that runs `verify` against a preview deployment and writes the report to the job summary.
- Acme Cloud fixture sites with deliberate traps, used by the tests, the quick start and the [walkthrough](docs/walkthrough.md).

[0.1.0]: https://github.com/adam-sch/redirect-mapper/releases/tag/v0.1.0
