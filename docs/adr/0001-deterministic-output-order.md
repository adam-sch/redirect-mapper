# 1. Deterministic output order

- Status: accepted
- Date: 2026-12-04

## Context

`inventory` fetches many URLs at once. If rows were written in completion order, two runs of the same site would produce different files, diffs between runs would be noise, and snapshot tests would be impossible. Crawling makes this worse: if links were queued as pages finished, even the set of URLs found at a given depth could change from run to run when a cap like `maxUrls` applies.

## Decision

- Crawl level by level. All URLs at depth N are fetched before any link found on them is queued for depth N+1.
- Within a level, start requests in input order and write results in input order. A result that finishes early waits for the ones before it.
- Bound the waiting: at most `max(64, concurrency × 32)` results may be pending, so memory does not grow with the size of the site.

## Consequences

- The same site and settings give byte-identical CSV and JSON, whatever the concurrency. A test checks this.
- One slow URL can hold back writing for a moment, and each level ends with a short drain before the next starts. For an inventory, that costs little compared with the delay between requests.
