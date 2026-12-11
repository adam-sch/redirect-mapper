# 5. Match strategy order and confidence

- Status: accepted
- Date: 2026-12-11

## Context

`map` has to pick one new URL for every old one, and a wrong redirect is worse than none: it sends people and search engines to an unrelated page, and nobody notices until rankings drop. The strategies differ a lot in how often they are right. An exact path match is almost never wrong. A title match is usually right, but two blog posts can have nearly the same title. Each mapping also needs a number a person can sort and filter on, so review time goes where the risk is.

## Decision

Strategies run in a fixed order, and the first that finds exactly one new page wins:

| Order | Strategy     | Confidence                       |
| ----: | ------------ | -------------------------------- |
|     1 | `override`   | 1.0                              |
|     2 | `exact`      | 1.0                              |
|     3 | `normalized` | 0.95                             |
|     4 | `rule`       | 0.9                              |
|     5 | `slug`       | 0.8, or 0.7 when settled by path |
|     6 | `title`      | similarity × 0.85                |

- **Overrides first.** A person's decision wins over every heuristic. That keeps a reviewed `map.csv` stable when it is fed back in as the overrides file.
- **Rules before slugs.** Rules state what the site owner knows about the new structure. A slug match is a guess, and a common slug such as `features` or `overview` exists in many sections.
- **Rules must land on a real page.** A rule whose result is not in the new inventory does not map the URL. Otherwise a rule such as `/blog/:y/:m/:slug` → `/resources/blog/:slug` would send every post that was not migrated to a 404. The miss is recorded in the note so the person can see why.
- **Ambiguity is not a match.** When several new pages share a slug, the one sharing the most parent segments with the old URL wins, at a lower confidence that falls below the default review threshold. When titles tie within 0.05, the URL stays unmapped with the reason `ambiguous`.
- **Title confidence stays below rules.** Title similarity is scaled by 0.85, so an identical title gives 0.85 and anything less than near-identical falls below the default review threshold of 0.8.
- **Fallbacks are suggestions, never mappings.** An unmapped URL gets the new URL of its nearest mapped parent path in `unmapped.csv`, not in `map.csv`. The home page is never suggested by default, because a redirect to the home page usually reads as a soft 404.

## Consequences

- The confidence numbers are a fixed ranking, not probabilities. They are useful for sorting and for `--review-threshold`, and should not be read as a measured accuracy.
- On the Acme Cloud fixture sites, with the example config and three overrides, every mapping at or above the review threshold matches the catalog's real new path, and every old page that still exists is mapped. A test checks both.
- Some correct mappings are left for a person: a renamed product overview (a new title and a new slug) needs an override. The tool reports what it could not decide instead of guessing.
