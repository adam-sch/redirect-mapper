import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadRedirectRules } from '../../fixtures/acme-cloud/redirects.ts';
import { startFixtureServer } from '../../fixtures/acme-cloud/server.ts';
import type { FixtureServer } from '../../fixtures/acme-cloud/server.ts';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import { captureIo } from '../helpers/io.ts';

// Written by test/map/fixture.test.ts from the old and new fixture sites.
const MAP_JSON = path.resolve(import.meta.dirname, '../__snapshots__/map-small.json');
const FAST = ['--delay', '0', '--timeout', '1000', '--retries', '0'];

let dir: string;
let server: FixtureServer;

beforeAll(async () => {
  // Install the CSV export of the small mapping on the new site, as a host would.
  dir = await mkdtemp(path.join(tmpdir(), 'redirect-mapper-verify-'));
  const io = captureIo(dir);
  expect(await run(['export', MAP_JSON, '-f', 'csv', '-o', 'redirects.csv'], io)).toBe(ExitCode.Ok);
  server = await startFixtureServer({
    site: 'new',
    scale: 'small',
    redirects: loadRedirectRules(path.join(dir, 'redirects.csv')),
  });
});

afterAll(async () => {
  await server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('verify command', () => {
  it('passes the map against the site with its export installed', async () => {
    const io = captureIo(dir);
    const code = await run(
      [
        'verify',
        '-r',
        MAP_JSON,
        '-b',
        server.origin,
        '--csv',
        'verify.csv',
        '--json',
        'v.json',
        ...FAST,
      ],
      io,
    );
    expect(code).toBe(ExitCode.Ok);
    expect(io.err()).toContain(
      `Checking 66 URLs on ${server.origin} (left out 3 mappings that need review; use --include-review).`,
    );
    expect(io.err()).toContain('66 passed, 0 with warnings, 0 with errors.');
    const csv = await readFile(path.join(dir, 'verify.csv'), 'utf8');
    expect(csv.split('\r\n')[0]).toBe(
      'source,expect,expected,result,findings,expected_status,first_status,hops,final_url,final_status,note',
    );
    expect(csv).toContain(
      `/products/,redirect,${server.origin}/platform,pass,,301,301,301 ${server.origin}/platform,${server.origin}/platform,200,`,
    );
    const json = JSON.parse(await readFile(path.join(dir, 'v.json'), 'utf8')) as {
      kind: string;
      summary: { total: number };
    };
    expect(json.kind).toBe('verify');
    expect(json.summary.total).toBe(66);
  });

  it('reads the CSV from export, and fails on errors', async () => {
    await writeFile(
      path.join(dir, 'expected.csv'),
      'source,target,status\r\n/products/,/platform,301\r\n/plans,/pricing,308\r\n/old-only,/pricing,301\r\n',
    );
    const io = captureIo(dir);
    const code = await run(
      ['verify', '-r', 'expected.csv', '-b', server.origin, '--csv', '-', ...FAST],
      io,
    );
    expect(code).toBe(ExitCode.Findings);
    expect(io.out()).toContain('/old-only,redirect');
    expect(io.err()).toContain('2 passed, 0 with warnings, 1 with errors.');
    expect(io.err()).toContain('error   no_redirect: 1 (no redirect)');
    // /plans answers 301, which is permanent like the 308 the file expects.
    expect(io.out()).toMatch(/\/plans,redirect,[^,]+,pass,/);
  });

  it('writes JSON that report turns into Markdown', async () => {
    await writeFile(
      path.join(dir, 'mixed.csv'),
      'source,target\r\n/products/,/platform\r\n/plans,/about\r\n/products/,/x\r\n' +
        '/old-only,/pricing\r\n/solutions/,/industries/\r\n/promo?utm_source=mail,/pricing\r\n',
    );
    const io = captureIo(dir);
    await run(
      ['verify', '-r', 'mixed.csv', '-b', server.origin, '--json', 'mixed.json', ...FAST],
      io,
    );
    expect(await run(['report', 'mixed.json', '--out', 'verify.md'], io)).toBe(ExitCode.Ok);
    const markdown = await readFile(path.join(dir, 'verify.md'), 'utf8');
    await expect(markdown.replaceAll(server.origin, 'http://127.0.0.1:4200')).toMatchFileSnapshot(
      '../__snapshots__/report-verify-small.md',
    );
  });

  it('fails on warnings only when asked', async () => {
    await writeFile(path.join(dir, 'slash.csv'), 'source,target\r\n/products/,/platform/\r\n');
    const io = captureIo(dir);
    const args = ['verify', '-r', 'slash.csv', '-b', server.origin, ...FAST];
    expect(await run(args, io)).toBe(ExitCode.Ok);
    expect(await run([...args, '--fail-on', 'warning'], io)).toBe(ExitCode.Findings);
  });

  it('exits with 3 when the site cannot be reached', async () => {
    const io = captureIo(dir);
    const code = await run(['verify', '-r', MAP_JSON, '-b', 'http://127.0.0.1:9', ...FAST], io);
    expect(code).toBe(ExitCode.Failure);
    expect(io.err()).toContain('Could not reach http://127.0.0.1:9');
  });

  it('rejects bad arguments', async () => {
    const io = captureIo(dir);
    expect(await run(['verify', '-r', MAP_JSON], io)).toBe(ExitCode.Usage);
    expect(await run(['verify', '-r', MAP_JSON, '-b', 'not a url'], io)).toBe(ExitCode.Usage);
    expect(await run(['verify', '-r', MAP_JSON, '-b', server.origin, '-H', 'no colon'], io)).toBe(
      ExitCode.Usage,
    );
    await writeFile(path.join(dir, 'bad.csv'), 'source,target,status\r\n/a,/b,200\r\n');
    expect(await run(['verify', '-r', 'bad.csv', '-b', server.origin], io)).toBe(ExitCode.Usage);
    expect(io.err()).toContain('bad.csv line 2: status must be a 3xx code');
  });
});
