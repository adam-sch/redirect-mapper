import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'csv-parse';
import { z } from 'zod';
import { CliError, ExitCode } from '../errors.ts';
import { mapFileSchema } from '../map/format.ts';

/** One mapping to export: where an old URL should go. */
export interface ExportRow {
  readonly oldUrl: string;
  readonly newUrl: string;
  /** False when the input does not say. */
  readonly needsReview: boolean;
  /** 1-based line in a CSV input, or the index in a JSON input, for messages. */
  readonly line: number;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

async function readJsonRows(file: string, cwd: string): Promise<ExportRow[]> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(path.resolve(cwd, file), 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read map ${file}: ${detail}`, ExitCode.Usage, { cause: error });
  }
  const result = mapFileSchema.safeParse(data);
  if (!result.success) {
    throw new CliError(
      `${file} is not a map JSON file from this version of the tool:\n${z.prettifyError(result.error)}`,
      ExitCode.Usage,
    );
  }
  return result.data.mappings.map((mapping, index) => ({
    oldUrl: mapping.oldUrl,
    newUrl: mapping.newUrl,
    needsReview: mapping.needsReview,
    line: index + 1,
  }));
}

async function readCsvRows(file: string, cwd: string): Promise<ExportRow[]> {
  const parser = createReadStream(path.resolve(cwd, file)).pipe(
    parse({
      bom: true,
      record_delimiter: ['\r\n', '\n'],
      relax_column_count: true,
      skip_empty_lines: true,
      info: true,
    }),
  );
  const rows: ExportRow[] = [];
  const problems: string[] = [];
  let columns: { old: number; new: number; review: number } | null = null;
  try {
    for await (const { record, info } of parser as AsyncIterable<{
      record: string[];
      info: { lines: number };
    }>) {
      if (columns === null) {
        const header = record.map((cell) => cell.trim().toLowerCase());
        columns = {
          old: header.indexOf('old_url'),
          new: header.indexOf('new_url'),
          review: header.indexOf('needs_review'),
        };
        if (columns.old === -1 || columns.new === -1) {
          throw new CliError(
            `${file} needs old_url and new_url columns, as map.csv has.`,
            ExitCode.Usage,
          );
        }
        continue;
      }
      const oldUrl = record[columns.old]?.trim() ?? '';
      const newUrl = record[columns.new]?.trim() ?? '';
      if (oldUrl === '' && newUrl === '') continue;
      const line = info.lines;
      if (!isHttpUrl(oldUrl) || !isHttpUrl(newUrl)) {
        problems.push(`line ${String(line)}: old_url and new_url must be absolute http(s) URLs`);
        continue;
      }
      const review = columns.review === -1 ? '' : (record[columns.review]?.trim() ?? '');
      rows.push({ oldUrl, newUrl, needsReview: review.toLowerCase() === 'true', line });
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read map ${file}: ${detail}`, ExitCode.Failure, { cause: error });
  }
  if (problems.length > 0) {
    throw new CliError(`Invalid rows in ${file}:\n  ${problems.join('\n  ')}`, ExitCode.Usage);
  }
  return rows;
}

/**
 * Reads the mappings to export: a `map --json` file, or a CSV with
 * `old_url` and `new_url` columns, such as `map.csv` after review. A
 * `needs_review` column is honored when present.
 */
export function loadExportRows(file: string, cwd: string): Promise<ExportRow[]> {
  return /\.json$/i.test(file) ? readJsonRows(file, cwd) : readCsvRows(file, cwd);
}
