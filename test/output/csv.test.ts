import { PassThrough } from 'node:stream';
import { parse } from 'csv-parse/sync';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CsvWriter, csvCell, csvRow } from '../../src/output/csv.ts';

describe('csvCell', () => {
  it('quotes cells with commas, quotes, line breaks or edge spaces', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(' padded ')).toBe('" padded "');
  });

  it('writes empty cells for null and undefined, and plain numbers and booleans', () => {
    expect(csvRow([null, undefined, 3, -1, false])).toBe(',,3,-1,false\r\n');
  });

  it('neutralizes text that a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://evil.example")')).toBe(
      '"\'=HYPERLINK(""http://evil.example"")"',
    );
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('=x', { escapeFormulas: false })).toBe('=x');
  });

  it('round-trips any table through a standard CSV parser', () => {
    const cell = fc.string({
      unit: fc.constantFrom('a', 'Z', ' ', ',', '"', '\n', '\r', 'é', '|', "'"),
    });
    fc.assert(
      fc.property(
        fc.array(fc.array(cell, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 10 }),
        (rows) => {
          const width = rows[0]?.length ?? 1;
          const table = rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ''));
          const text = table.map((row) => csvRow(row, { escapeFormulas: false })).join('');
          expect(parse(text, { relax_quotes: false })).toEqual(table);
        },
      ),
    );
  });
});

describe('CsvWriter', () => {
  it('writes a header and waits for the stream to drain', async () => {
    const stream = new PassThrough({ highWaterMark: 16 });
    const chunks: string[] = [];
    const writer = new CsvWriter(stream, ['url', 'title']);
    const done = (async () => {
      for (let i = 0; i < 100; i++) await writer.write([`https://a.example/${i}`, `Page ${i}`]);
    })();
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString()));
    await done;
    stream.end();
    const lines = chunks.join('').trimEnd().split('\r\n');
    expect(lines[0]).toBe('url,title');
    expect(lines).toHaveLength(101);
    expect(writer.rows).toBe(100);
  });
});
