import { createReadStream } from 'node:fs';
import { parse } from 'csv-parse';
import { CliError, ExitCode } from '../errors.ts';

export type InputType = 'auto' | 'sitemap' | 'site' | 'list';
export const INPUT_TYPES: readonly InputType[] = ['auto', 'sitemap', 'site', 'list'];

export interface ClassifiedInput {
  readonly kind: 'sitemap' | 'site' | 'list';
  readonly location: string;
}

const HTTP_URL = /^https?:\/\//i;
const SITEMAP_PATH = /(\.xml|\.xml\.gz|\.gz)$|sitemap/i;

/**
 * Decides how to read an input:
 * - a URL ending in .xml/.gz or containing "sitemap" is a sitemap
 * - any other URL is a site: its sitemaps are found through robots.txt
 * - a local .xml/.gz file is a sitemap; any other local file is a URL list
 */
export function classifyInput(input: string, type: InputType): ClassifiedInput {
  const isUrl = HTTP_URL.test(input);
  if (type === 'site' && !isUrl) {
    throw new CliError(
      `"${input}" is not an http(s) URL, so it cannot be read as a site.`,
      ExitCode.Usage,
    );
  }
  if (type !== 'auto') return { kind: type, location: input };
  if (isUrl) {
    const { pathname } = new URL(input);
    return { kind: SITEMAP_PATH.test(pathname) ? 'sitemap' : 'site', location: input };
  }
  return { kind: /\.(xml|gz)$/i.test(input) ? 'sitemap' : 'list', location: input };
}

/** Header names (lowercase) recognized as the URL column of a CSV list. */
const URL_COLUMNS = [
  'url',
  'address',
  'loc',
  'location',
  'page',
  'page path',
  'page_path',
  'path',
  'landing page',
];

export interface UrlList {
  readonly urls: string[];
  readonly invalid: string[];
}

function resolveEntry(entry: string, base: string | undefined): string | null {
  try {
    if (HTTP_URL.test(entry)) return new URL(entry).href;
    if (base !== undefined && entry.startsWith('/')) return new URL(entry, base).href;
  } catch {
    // Fall through to invalid.
  }
  return null;
}

async function* csvCells(file: string): AsyncGenerator<string> {
  const parser = createReadStream(file).pipe(
    parse({
      bom: true,
      record_delimiter: ['\r\n', '\n'],
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    }),
  );
  let column = 0;
  let first = true;
  for await (const row of parser as AsyncIterable<string[]>) {
    if (first) {
      first = false;
      const index = row.findIndex((cell) => URL_COLUMNS.includes(cell.toLowerCase()));
      if (index !== -1) {
        column = index;
        continue;
      }
    }
    const cell = row[column];
    if (cell !== undefined && cell !== '') yield cell;
  }
}

async function* textLines(file: string): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of createReadStream(file, { encoding: 'utf8' }) as AsyncIterable<string>) {
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) yield line;
  }
  yield rest;
}

/**
 * Reads a URL list: a CSV file (with a url, address, page path or similar
 * header, or URLs in the first column) or a text file with one URL per line.
 * Lines starting with # are comments. Paths starting with / are resolved
 * against `base` when it is given.
 */
export async function readUrlList(file: string, base: string | undefined): Promise<UrlList> {
  const urls: string[] = [];
  const invalid: string[] = [];
  const entries = /\.csv$/i.test(file) ? csvCells(file) : textLines(file);
  try {
    for await (const raw of entries) {
      const entry = raw.replace(/^\uFEFF/, '').trim();
      if (entry === '' || entry.startsWith('#')) continue;
      const url = resolveEntry(entry, base);
      if (url === null) invalid.push(entry);
      else urls.push(url);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read URL list ${file}: ${detail}`, ExitCode.Failure, {
      cause: error,
    });
  }
  return { urls, invalid };
}
