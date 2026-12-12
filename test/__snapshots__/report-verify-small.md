# Redirect check

- Checked `http://127.0.0.1:4200` against `mixed.csv`.
- 5 URLs: 2 passed, 1 with warnings, 2 with errors.

## Findings

| Finding | Severity | URLs |
| --- | --- | ---: |
| no redirect (`no_redirect`) | error | 1 |
| redirects to the wrong page (`wrong_target`) | error | 1 |
| ends in a 4xx or 5xx response (`target_error`) | error | 1 |
| trailing slash differs (`trailing_slash`) | warning | 1 |

## Errors (2)

| Old URL | Expected | Ended at | Status | Findings | Note |
| --- | --- | --- | --- | --- | --- |
| `/plans` | `/about` | `/pricing` | 200 | `wrong_target` | ends at /pricing |
| `/old-only` | `/pricing` | `/old-only` | 404 | `no_redirect`, `target_error` | answered 404 without redirecting |

## Warnings (1)

| Old URL | Expected | Ended at | Status | Findings | Note |
| --- | --- | --- | --- | --- | --- |
| `/solutions/` | `/industries/` | `/industries` | 200 | `trailing_slash` |  |
