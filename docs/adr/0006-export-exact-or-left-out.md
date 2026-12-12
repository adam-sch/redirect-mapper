# 6. Export leaves out what a host cannot match exactly

- Status: accepted
- Date: 2026-12-10

## Context

Every host matches redirect sources differently. Next.js and nginx maps ignore case; Vercel, Apache and Netlify do not. Netlify, Next.js and Vercel treat `/a` and `/a/` as the same path, or redirect between them on their own. nginx and Apache match the decoded path, Netlify wants it encoded, and Cloudflare bulk redirects cannot match a query string at all. Some hosts read characters such as `:`, `*` or `(` in a source as pattern syntax.

A rule the host reads differently from what was intended is worse than no rule. A redirect from `/About` to `/about` loops on a host that ignores case, and a trailing-slash redirect loops on a host that normalizes slashes. A rule written with a pattern character can match pages it was never meant to. These failures only show up in production, often as a loop that takes a page down.

## Decision

- Each format writes only rules its host matches exactly as the mapping says, and leaves the rest out with a warning that names the URL and the reason. Nothing is silently rewritten into a rule that means something else.
- Where a host's behavior makes a rule unnecessary, the rule is left out with a note instead: a trailing-slash-only redirect on a host with a trailing-slash setting, or a second source that differs only in case on a host that ignores case and already sends it to the same target. A note does not affect the exit code.
- Pattern characters are escaped where the host documents an escape (path-to-regexp for Next.js and Vercel, regular expressions for Apache `RedirectMatch`). Where it does not (Netlify), the rule is left out.
- Documented host limits produce warnings: route counts, value lengths and plan limits. `--fail-on-warning` turns any warning into exit code 1 for CI.
- Host behavior that the documentation leaves unclear was checked against the real server where possible: nginx and Apache httpd ran in containers, and the tests pin what they showed, such as the nginx hash bucket size a key needs and mod_alias re-encoding target paths.

## Consequences

- An export can contain fewer redirects than the mapping. The summary line counts what was written, and every left-out URL is reported, so the gap is visible and can be handled by hand or with another format.
- Hosts change their rules and limits. The limits live as named constants in each format's module, with links to the documentation they came from, so they are easy to check and update.
- Formats cannot share one generic writer. Each has its own module and tests, which is more code, but each host's quirks stay in one place.
