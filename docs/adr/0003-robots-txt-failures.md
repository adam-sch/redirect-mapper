# 3. How robots.txt failures are handled

- Status: accepted
- Date: 2026-12-04

## Context

`inventory` must respect robots.txt. The hard cases are the failures: no robots.txt, a server error, a timeout, or a redirect loop. A migration tool is also often pointed at a staging or preview site that disallows everything on purpose.

## Decision

Follow [RFC 9309](https://datatracker.ietf.org/doc/html/rfc9309):

- 2xx: parse it. Rules for the user agent's product token apply (`redirect-mapper` for the default user agent), falling back to `*`.
- 4xx, or more than five redirects: robots.txt is unavailable, so everything may be fetched.
- 5xx, a network error or a timeout (after retries): the origin is treated as fully disallowed. 429 is treated the same way, because it asks the client to slow down.
- `Crawl-delay` raises the per-host delay when it is longer than `http.delayMs`.

URLs that robots.txt disallows are still recorded, with the outcome `robots_disallowed`, because they still exist and may still need redirects.

`--ignore-robots` (`inventory.robots: "ignore"`) skips the rules, for sites you control such as a locked preview. robots.txt is still read when a site URL is given, for its `Sitemap:` lines.

## Consequences

- A broken robots.txt on the old site makes `inventory` record every URL as disallowed and print a warning, instead of crawling anyway. The fix is explicit: repair robots.txt or pass `--ignore-robots`.
