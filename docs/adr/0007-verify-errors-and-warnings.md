# 7. What verify counts as an error

- Status: accepted
- Date: 2026-12-12

## Context

`verify` runs in CI against a preview deployment, and its exit code decides whether a pull request can merge. If it fails too easily, people learn to ignore it or switch it off. If it passes too easily, a broken redirect reaches production, where it costs search rankings and sends visitors to error pages until someone notices.

Not every difference from the mapping is equally bad. A redirect that ends on a 404, on the wrong page or on the home page loses the visitor and the page's search value. A 302 where a 301 was planned works for visitors, but search engines may keep the old URL indexed and not pass its ranking on. A redirect that takes two hops, or ends on the right page with a trailing slash added, works and keeps its value, but costs a little time and shows the redirects and the site's own URL rules do not quite agree.

## Decision

- **Errors** are results where a visitor or a search engine does not reach the mapped page with a permanent redirect: no redirect, the wrong page, the home page, a 4xx or 5xx at the end, a temporary first hop where a permanent one was expected, loops, too many hops, a redirect without a valid `Location`, another host or protocol, and requests that fail.
- **Warnings** are results that reach the mapped page but not exactly as planned: more than one hop, a different trailing slash or case on the final URL, a dropped query parameter, and mappings that point at the home page.
- A redirect to the home page is an error when the mapping named another page, because a catch-all redirect to the home page is the most common way a relaunch hides missing pages. When the mapping itself names the home page, it is a warning, since a person chose it, but search engines often treat it as a soft 404.
- `verify` exits with `1` on errors by default, and on warnings too with `--fail-on warning`. It exits with `3` only when no URL could be reached, which usually means a wrong `--base`, so a configuration mistake is not reported as hundreds of broken redirects.
- Redirects are followed only on the site under test. A redirect to another host is compared with the mapping but not requested, so a check of a preview never sends traffic to production or to other sites; only the `Location` is compared.

## Consequences

- The default gate catches what loses traffic, and teams that want a clean redirect setup can tighten it with `--fail-on warning`.
- Every finding is named in the CSV, JSON and Markdown report, so a failing check says what to fix rather than only that something failed.
- External targets are reported as passing when the `Location` matches, without checking that the external page answers. Checking them would mean requesting other people's sites from CI.
