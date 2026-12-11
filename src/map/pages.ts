import { createReadStream } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse';
import { CliError, ExitCode } from '../errors.ts';
import { OUTCOMES } from '../inventory/record.ts';
import type { InventoryRecord, Outcome } from '../inventory/record.ts';
import { loadInventoryFile } from '../report/load.ts';

/** One URL of a site, as far as mapping needs to know it. */
export interface Page {
  /** The URL as listed, without its fragment. */
  readonly url: string;
  /** Outcome from an inventory, or null when the input did not say. */
  readonly outcome: Outcome | null;
  /** Status of the last response, or null when unknown. */
  readonly status: number | null;
  /** Where the URL ended up after redirects, or null when unknown. */
  readonly finalUrl: string | null;
  readonly redirected: boolean;
  readonly title: string | null;
  readonly h1: string | null;
}

export interface PageList {
  readonly file: string;
  readonly pages: readonly Page[];
  /** Rows skipped because their URL was missing or not an absolute http(s) URL. */
  readonly invalid: readonly string[];
}

/** Header names (lowercase) accepted for each field of a CSV page list. */
const COLUMNS = {
  url: ['url', 'address', 'loc', 'location', 'page', 'old_url', 'source'],
  outcome: ['outcome'],
  status: ['final_status', 'status', 'status code', 'status_code'],
  finalUrl: ['final_url', 'redirect url', 'redirect_url'],
  redirectCount: ['redirect_count'],
  title: ['title', 'title 1', 'page title'],
  h1: ['h1', 'h1-1'],
} as const;

type Field = keyof typeof COLUMNS;

function fromRecord(record: InventoryRecord): Page {
  return {
    url: record.url,
    outcome: record.outcome,
    status: record.finalStatus ?? record.status,
    finalUrl: record.finalUrl,
    redirected: record.redirects.length > 0,
    title: record.title,
    h1: record.h1,
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function columnIndexes(header: readonly string[]): Partial<Record<Field, number>> {
  const lower = header.map((cell) => cell.trim().toLowerCase());
  const indexes: Partial<Record<Field, number>> = {};
  for (const field of Object.keys(COLUMNS) as Field[]) {
    for (const name of COLUMNS[field]) {
      const index = lower.indexOf(name);
      if (index !== -1) {
        indexes[field] = index;
        break;
      }
    }
  }
  return indexes;
}

function cell(row: readonly string[], index: number | undefined): string | null {
  if (index === undefined) return null;
  const value = row[index]?.trim() ?? '';
  return value === '' ? null : value;
}

function parseStatus(value: string | null): number | null {
  if (value === null || !/^\d{3}$/.test(value)) return null;
  return Number.parseInt(value, 10);
}

function parseOutcome(value: string | null): Outcome | null {
  return OUTCOMES.find((outcome) => outcome === value) ?? null;
}

async function readCsvPages(file: string, label: string): Promise<PageList> {
  const pages: Page[] = [];
  const invalid: string[] = [];
  const parser = createReadStream(file).pipe(
    parse({ bom: true, relax_column_count: true, skip_empty_lines: true }),
  );
  let indexes: Partial<Record<Field, number>> | null = null;
  try {
    for await (const row of parser as AsyncIterable<string[]>) {
      if (indexes === null) {
        indexes = columnIndexes(row);
        if (indexes.url === undefined) {
          throw new CliError(
            `${label} has no URL column. Expected one of: ${COLUMNS.url.join(', ')}.`,
            ExitCode.Usage,
          );
        }
        continue;
      }
      const url = cell(row, indexes.url);
      if (url === null || !isHttpUrl(url)) {
        if (url !== null) invalid.push(url);
        continue;
      }
      const finalUrl = cell(row, indexes.finalUrl);
      const redirectCount = Number.parseInt(cell(row, indexes.redirectCount) ?? '0', 10);
      pages.push({
        url: new URL(url).href,
        outcome: parseOutcome(cell(row, indexes.outcome)),
        status: parseStatus(cell(row, indexes.status)),
        finalUrl: finalUrl !== null && isHttpUrl(finalUrl) ? finalUrl : null,
        redirected: redirectCount > 0,
        title: cell(row, indexes.title),
        h1: cell(row, indexes.h1),
      });
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read ${label}: ${detail}`, ExitCode.Failure, { cause: error });
  }
  return { file: label, pages, invalid };
}

/**
 * Reads the pages of one site: an inventory JSON file (`.json`) written by
 * `inventory --json`, or a CSV file such as the inventory CSV or a crawler
 * export with a URL column and optional status, final URL, title and H1
 * columns.
 */
export async function loadPages(file: string, cwd: string): Promise<PageList> {
  if (/\.json$/i.test(file)) {
    const inventory = await loadInventoryFile(file, cwd);
    return { file, pages: inventory.urls.map(fromRecord), invalid: [] };
  }
  return readCsvPages(path.resolve(cwd, file), file);
}

/**
 * True when a page of the new site can be a redirect target: it answered 2xx
 * without redirecting. Pages from inputs without status information count.
 */
export function isTargetCandidate(page: Page): boolean {
  if (page.redirected) return false;
  if (page.outcome !== null) return page.outcome === 'ok';
  return page.status === null || (page.status >= 200 && page.status < 300);
}

/**
 * The URL whose content an old page shows: where an internal redirect ends,
 * or the URL itself. Old URLs that already redirect are matched by the page
 * they land on, so the new redirect skips the old chain.
 */
export function subjectUrl(page: Page): string {
  if (page.redirected && page.finalUrl !== null && page.outcome === 'ok') return page.finalUrl;
  return page.url;
}
