import { readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';

/** A redirect the fixture server answers before its own routes. */
export interface RedirectRule {
  readonly status: number;
  readonly location: string;
}

/** Rules keyed by path, or by path and query for rules that need one. */
export type RedirectRules = ReadonlyMap<string, RedirectRule>;

/**
 * Reads the CSV written by `export --format csv` (source, target, status), so
 * the new fixture site can serve an export as a host would.
 */
export function loadRedirectRules(file: string): RedirectRules {
  const records = parse<Record<string, string | undefined>>(readFileSync(file, 'utf8'), {
    bom: true,
    columns: true,
    record_delimiter: ['\r\n', '\n'],
    skip_empty_lines: true,
  });
  const rules = new Map<string, RedirectRule>();
  for (const record of records) {
    if (!record.source || !record.target) continue;
    rules.set(record.source, { status: Number(record.status ?? 301), location: record.target });
  }
  return rules;
}
