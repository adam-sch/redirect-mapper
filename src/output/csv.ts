import { once } from 'node:events';

export type CsvValue = string | number | boolean | null | undefined;

export interface CsvOptions {
  /**
   * Prefix cells that start with =, +, -, @, tab or carriage return with a
   * single quote, so spreadsheet apps do not run them as formulas. Page titles
   * come from untrusted sites, so this is on by default.
   */
  readonly escapeFormulas?: boolean;
}

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

export function csvCell(value: CsvValue, options: CsvOptions = {}): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if ((options.escapeFormulas ?? true) && typeof value === 'string' && FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  return NEEDS_QUOTES.test(text) || text.startsWith(' ') || text.endsWith(' ')
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

/** One RFC 4180 record, terminated with CRLF. */
export function csvRow(values: readonly CsvValue[], options: CsvOptions = {}): string {
  return `${values.map((value) => csvCell(value, options)).join(',')}\r\n`;
}

/**
 * Writes CSV rows to a stream as they are produced, waiting for the stream
 * to drain when its buffer is full, so memory use does not grow with the
 * number of rows.
 */
export class CsvWriter {
  readonly #stream: NodeJS.WritableStream;
  readonly #options: CsvOptions;
  #rows = 0;

  constructor(stream: NodeJS.WritableStream, header: readonly string[], options: CsvOptions = {}) {
    this.#stream = stream;
    this.#options = options;
    stream.write(csvRow(header, { escapeFormulas: false }));
  }

  get rows(): number {
    return this.#rows;
  }

  async write(values: readonly CsvValue[]): Promise<void> {
    this.#rows++;
    if (!this.#stream.write(csvRow(values, this.#options))) await once(this.#stream, 'drain');
  }
}
