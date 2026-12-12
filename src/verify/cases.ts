import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { CliError, ExitCode } from '../errors.ts';
import { loadExportRows } from '../export/load.ts';
import { buildRedirects } from '../export/redirects.ts';
import type { RedirectStatus } from '../export/redirects.ts';

/** What one old URL should do on the new site. */
export interface VerifyCase {
  /** Path and query to request, as the old site had them. */
  readonly source: string;
  /** redirect: should redirect to `target`. page: should answer 2xx itself. */
  readonly expect: 'redirect' | 'page';
  /** Path and query on the site under test, or an absolute URL elsewhere. Null for pages. */
  readonly target: string | null;
  /** Expected status of the first hop. Null for pages. */
  readonly status: number | null;
}

export interface LoadOptions {
  /** Status expected when the file does not say. */
  readonly status: RedirectStatus;
  readonly includeReview: boolean;
  /**
   * Production origin of the new site. Absolute targets on it are checked as
   * paths on the site under test.
   */
  readonly origin: string | null;
}

export interface LoadedCases {
  readonly cases: readonly VerifyCase[];
  readonly skippedForReview: number;
}

function pathAndQuery(value: string): string {
  if (value.startsWith('/')) return value;
  const url = new URL(value);
  return `${url.pathname}${url.search}`;
}

/** Turns targets on the production origin into paths. */
function localTarget(target: string, origin: string | null): string {
  if (target.startsWith('/') || origin === null) return target;
  const url = new URL(target);
  return url.origin === origin ? `${url.pathname}${url.search}` : target;
}

/** The CSV written by `export --format csv`: source, target and an optional status. */
function exportCsvCases(text: string, file: string, options: LoadOptions): VerifyCase[] {
  const records = parse<Record<string, string | undefined>>(text, {
    bom: true,
    columns: (header: string[]) => header.map((name) => name.trim().toLowerCase()),
    record_delimiter: ['\r\n', '\n'],
    relax_column_count: true,
    skip_empty_lines: true,
  });
  const seen = new Set<string>();
  const cases: VerifyCase[] = [];
  records.forEach((record, index) => {
    const line = index + 2;
    const source = record.source?.trim() ?? '';
    const target = record.target?.trim() ?? '';
    const statusText = record.status?.trim() ?? '';
    const status = statusText === '' ? options.status : Number(statusText);
    if (!/^3\d\d$/.test(String(status))) {
      throw new CliError(`${file} line ${String(line)}: status must be a 3xx code`, ExitCode.Usage);
    }
    let from: string;
    let to: string;
    try {
      from = pathAndQuery(source);
      to = target.startsWith('/') ? target : new URL(target).href;
    } catch {
      throw new CliError(
        `${file} line ${String(line)}: source and target must be paths or absolute URLs`,
        ExitCode.Usage,
      );
    }
    if (seen.has(from)) return;
    seen.add(from);
    cases.push({
      source: from,
      expect: 'redirect',
      target: localTarget(to, options.origin),
      status,
    });
  });
  return cases;
}

/**
 * Reads what to check: a map (JSON or CSV, as `export` takes them) or the CSV
 * from `export --format csv`. A map also yields its unchanged URLs, which
 * should answer without redirecting.
 */
export async function loadVerifyCases(
  file: string,
  cwd: string,
  options: LoadOptions,
): Promise<LoadedCases> {
  const fullPath = path.resolve(cwd, file);
  if (!fullPath.endsWith('.json')) {
    const text = await readFile(fullPath, 'utf8');
    const header = (text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '')
      .split(',')
      .map((name) => name.trim().toLowerCase());
    if (header.includes('source') && header.includes('target')) {
      return { cases: exportCsvCases(text, file, options), skippedForReview: 0 };
    }
  }

  const rows = await loadExportRows(file, cwd);
  const result = buildRedirects(rows, {
    status: options.status,
    includeReview: options.includeReview,
    origin: null,
  });
  return {
    cases: [
      ...result.redirects.map((redirect): VerifyCase => ({
        source: redirect.from,
        expect: 'redirect',
        target: localTarget(redirect.to, options.origin),
        status: redirect.status,
      })),
      ...result.unchangedPaths.map((source): VerifyCase => ({
        source,
        expect: 'page',
        target: null,
        status: null,
      })),
    ],
    skippedForReview: result.skippedForReview,
  };
}
