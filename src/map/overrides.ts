import { createReadStream } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse';
import { CliError, ExitCode } from '../errors.ts';

/** One row of an overrides file: an old URL or path and its new URL or path. */
export interface Override {
  readonly old: string;
  readonly new: string;
  /** 1-based line of the row, for messages. */
  readonly line: number;
}

const OLD_COLUMNS = ['old_url', 'old', 'from', 'source'];
const NEW_COLUMNS = ['new_url', 'new', 'to', 'target'];

function isUrlOrPath(value: string): boolean {
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Reads a CSV file of manual mappings with an old column (`old_url`, `old`,
 * `from` or `source`) and a new column (`new_url`, `new`, `to` or `target`).
 * Values are absolute URLs or paths. A `map.csv` with edited rows works as is.
 * Every problem is reported at once, with its line number.
 */
export async function loadOverrides(file: string, cwd: string): Promise<Override[]> {
  const parser = createReadStream(path.resolve(cwd, file)).pipe(
    parse({
      bom: true,
      record_delimiter: ['\r\n', '\n'],
      relax_column_count: true,
      skip_empty_lines: true,
      info: true,
    }),
  );
  const overrides: Override[] = [];
  const problems: string[] = [];
  let columns: { old: number; new: number } | null = null;
  try {
    for await (const { record, info } of parser as AsyncIterable<{
      record: string[];
      info: { lines: number };
    }>) {
      if (columns === null) {
        const header = record.map((cell) => cell.trim().toLowerCase());
        const oldIndex = header.findIndex((cell) => OLD_COLUMNS.includes(cell));
        const newIndex = header.findIndex((cell) => NEW_COLUMNS.includes(cell));
        if (oldIndex === -1 || newIndex === -1) {
          throw new CliError(
            `${file} needs an old column (${OLD_COLUMNS.join(', ')}) and a new column (${NEW_COLUMNS.join(', ')}).`,
            ExitCode.Usage,
          );
        }
        columns = { old: oldIndex, new: newIndex };
        continue;
      }
      const oldValue = record[columns.old]?.trim() ?? '';
      const newValue = record[columns.new]?.trim() ?? '';
      if (oldValue === '' && newValue === '') continue;
      if (!isUrlOrPath(oldValue)) {
        problems.push(`line ${String(info.lines)}: old value "${oldValue}" is not a URL or path`);
      } else if (!isUrlOrPath(newValue)) {
        problems.push(`line ${String(info.lines)}: new value "${newValue}" is not a URL or path`);
      } else {
        overrides.push({ old: oldValue, new: newValue, line: info.lines });
      }
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read overrides ${file}: ${detail}`, ExitCode.Failure, {
      cause: error,
    });
  }
  if (problems.length > 0) {
    throw new CliError(`Invalid overrides in ${file}:\n  ${problems.join('\n  ')}`, ExitCode.Usage);
  }
  return overrides;
}
