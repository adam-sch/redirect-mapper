import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

// The inventory snapshot is a real inventory of the small fixture site, so it
// doubles as report input and keeps this test independent of the network.
const INVENTORY = path.resolve(import.meta.dirname, '../__snapshots__/inventory-old-small.json');
const tempDir = useTempDirs();

describe('report command', () => {
  it('matches the Markdown snapshot', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['report', INVENTORY], io)).toBe(ExitCode.Ok);
    await expect(io.out()).toMatchFileSnapshot('../__snapshots__/report-old-small.md');
  });

  it('covers every kind of problem the fixture site contains', async () => {
    const io = captureIo(await tempDir());
    await run(['report', INVENTORY], io);
    const report = io.out();
    for (const heading of [
      '### Redirect chains (3)',
      '### Temporary redirects (1)',
      '### Broken redirects (3)',
      '### Redirects to other hosts (1)',
      '### 4xx responses (2)',
      '### 5xx responses (1)',
      '### Timeouts and network errors (1)',
      '### noindex (2)',
      '### Canonical points elsewhere (2)',
      '### Disallowed by robots.txt (2)',
      '### Missing from sitemaps (6)',
      '### Missing title (1)',
      '### Duplicate titles (2)',
      '### Missing H1 (1)',
      '### More than one H1 (1)',
    ]) {
      expect(report).toContain(heading);
    }
    expect(report).toContain('| `/plans` | 301 `/pricing-2023` → 301 `/pricing` | 200 |');
    expect(report).toContain('`/Company/About-Us`<br>`/company/about-us`');
  });

  it('writes to a file with --out and cuts long tables at --limit', async () => {
    const dir = await tempDir();
    const io = captureIo(dir);
    expect(await run(['report', INVENTORY, '--out', 'report.md', '--limit', '1', '-q'], io)).toBe(
      ExitCode.Ok,
    );
    const report = await readFile(path.join(dir, 'report.md'), 'utf8');
    expect(report).toContain('...and 2 more. See the inventory CSV or JSON for the full list.');
    expect(io.out()).toBe('');
  });

  it('exits with 1 when --fail-on conditions match', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['report', INVENTORY, '--fail-on', 'chain', '-q'], io)).toBe(
      ExitCode.Findings,
    );
    expect(io.err()).toContain('--fail-on chain: 3 found');
  });

  it('rejects files that are not inventories', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'other.json'), JSON.stringify({ kind: 'something-else' }));
    const io = captureIo(dir);
    expect(await run(['report', 'other.json'], io)).toBe(ExitCode.Usage);
    expect(io.err()).toContain('is not an inventory JSON file');
    expect(await run(['report', 'missing.json'], io)).toBe(ExitCode.Usage);
    expect(await run(['report', INVENTORY, '--limit', '0'], io)).toBe(ExitCode.Usage);
  });
});
