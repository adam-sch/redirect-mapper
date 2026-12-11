import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import { loadExportRows } from '../../src/export/load.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

// Written by test/map/fixture.test.ts from the old and new fixture sites.
const MAP_JSON = path.resolve(import.meta.dirname, '../__snapshots__/map-small.json');
const MAP_CSV = path.resolve(import.meta.dirname, '../__snapshots__/map-small.csv');
const tempDir = useTempDirs();

describe('loadExportRows', () => {
  it('reads the same rows from map JSON and map CSV', async () => {
    const fromJson = await loadExportRows(MAP_JSON, process.cwd());
    const fromCsv = await loadExportRows(MAP_CSV, process.cwd());
    const strip = (rows: typeof fromJson): unknown[] =>
      rows.map(({ oldUrl, newUrl, needsReview }) => ({ oldUrl, newUrl, needsReview }));
    expect(strip(fromCsv)).toEqual(strip(fromJson));
    expect(fromJson.filter((row) => row.needsReview)).toHaveLength(3);
  });

  it('reads an edited CSV with only the two URL columns', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'edited.csv'),
      'new_url,old_url\nhttps://new.example/b,https://old.example/a\n',
    );
    expect(await loadExportRows('edited.csv', dir)).toEqual([
      {
        oldUrl: 'https://old.example/a',
        newUrl: 'https://new.example/b',
        needsReview: false,
        line: 2,
      },
    ]);
  });

  it('reads every row of a CSV that mixes line endings', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'mixed.csv'),
      'old_url,new_url\r\nhttps://o.example/a,https://n.example/b\nhttps://o.example/c,https://n.example/d\r\n',
    );
    const rows = await loadExportRows('mixed.csv', dir);
    expect(rows.map((row) => row.oldUrl)).toEqual(['https://o.example/a', 'https://o.example/c']);
  });

  it('reports rows without absolute URLs, and files without the columns', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'bad.csv'), 'old_url,new_url\n/a,https://new.example/b\n');
    await expect(loadExportRows('bad.csv', dir)).rejects.toThrow(
      'line 2: old_url and new_url must be absolute http(s) URLs',
    );
    await writeFile(path.join(dir, 'other.csv'), 'source,target\n/a,/b\n');
    await expect(loadExportRows('other.csv', dir)).rejects.toThrow('needs old_url and new_url');
  });
});

describe('export command', () => {
  it('writes CSV to stdout and summarizes what it skipped', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['export', MAP_JSON, '--format', 'csv'], io)).toBe(ExitCode.Ok);
    const lines = io.out().split('\r\n');
    expect(lines[0]).toBe('source,target,status');
    expect(lines).toContain('/products/,/platform,301');
    expect(lines).toContain('/Company/About-Us,/about,301');
    expect(lines).not.toContain('/pricing,/pricing,301');
    expect(io.err()).toContain(
      'Exported 56 redirects as csv; skipped 10 unchanged URLs, 3 mappings that need review (use --include-review).',
    );
  });

  it('writes to --out with the chosen status, including rows that need review', async () => {
    const dir = await tempDir();
    const io = captureIo(dir);
    const code = await run(
      [
        'export',
        MAP_CSV,
        '-f',
        'csv',
        '-o',
        'redirects.csv',
        '--status',
        '308',
        '--include-review',
      ],
      io,
    );
    expect(code).toBe(ExitCode.Ok);
    const csv = await readFile(path.join(dir, 'redirects.csv'), 'utf8');
    expect(csv.trimEnd().split('\r\n')).toHaveLength(60);
    expect(csv).toContain('/products/,/platform,308');
    expect(io.out()).toBe('');
  });

  it('exits with 1 on conflicts only with --fail-on-warning', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'map.csv'),
      'old_url,new_url\nhttps://old.example/a,https://new.example/b\nhttps://old.example/a,https://new.example/c\n',
    );
    const io = captureIo(dir);
    expect(await run(['export', 'map.csv', '-f', 'csv'], io)).toBe(ExitCode.Ok);
    expect(io.err()).toContain(
      '/a is mapped twice: kept https://new.example/b, dropped https://new.example/c',
    );
    expect(await run(['export', 'map.csv', '-f', 'csv', '--fail-on-warning'], io)).toBe(
      ExitCode.Findings,
    );
  });

  it('rejects unknown formats, statuses and origins', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['export', MAP_JSON, '-f', 'iis'], io)).toBe(ExitCode.Usage);
    expect(await run(['export', MAP_JSON, '-f', 'csv', '--status', '200'], io)).toBe(
      ExitCode.Usage,
    );
    expect(await run(['export', MAP_JSON, '-f', 'csv', '--origin', 'www.acme.example'], io)).toBe(
      ExitCode.Usage,
    );
    expect(await run(['export', MAP_JSON], io)).toBe(ExitCode.Usage);
  });
});
