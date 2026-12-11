import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

const tempDir = useTempDirs();

const OLD_CSV = [
  'url,title',
  'https://old.acme.example/pricing,Pricing',
  'https://old.acme.example/solutions/retail,Retail',
  'https://old.acme.example/blog/,Blog',
  'https://old.acme.example/blog/2019/01/old-post,Old post',
  'https://old.acme.example/campaign/spring,Spring',
].join('\n');

const NEW_CSV = [
  'url,title',
  'https://new.acme.example/pricing,Pricing',
  'https://new.acme.example/industries/retail,Retail',
  'https://new.acme.example/resources/blog,Blog',
].join('\n');

async function inputs(): Promise<string> {
  const dir = await tempDir();
  await writeFile(path.join(dir, 'old.csv'), OLD_CSV);
  await writeFile(path.join(dir, 'new.csv'), NEW_CSV);
  return dir;
}

describe('map command', () => {
  it('writes map.csv and unmapped.csv by default', async () => {
    const dir = await inputs();
    const io = captureIo(dir);
    expect(await run(['map', '--old', 'old.csv', '--new', 'new.csv'], io)).toBe(ExitCode.Ok);

    const map = await readFile(path.join(dir, 'map.csv'), 'utf8');
    expect(map.split('\r\n')).toEqual([
      'old_url,new_url,match_type,confidence,needs_review,old_title,new_title,note',
      'https://old.acme.example/pricing,https://new.acme.example/pricing,exact,1,false,Pricing,Pricing,',
      'https://old.acme.example/solutions/retail,https://new.acme.example/industries/retail,slug,0.8,false,Retail,Retail,',
      'https://old.acme.example/blog/,https://new.acme.example/resources/blog,slug,0.8,false,Blog,Blog,',
      '',
    ]);
    const unmapped = await readFile(path.join(dir, 'unmapped.csv'), 'utf8');
    expect(unmapped.split('\r\n')).toEqual([
      'old_url,old_status,old_title,reason,suggested_fallback,fallback_from,note',
      'https://old.acme.example/blog/2019/01/old-post,,Old post,no_match,https://new.acme.example/resources/blog,/blog,',
      'https://old.acme.example/campaign/spring,,Spring,no_match,,,',
      '',
    ]);
    expect(io.err()).toContain('Mapped 3 of 5 old URLs (0 need review); 2 unmapped');
    expect(io.err()).toContain('Wrote map.csv, unmapped.csv');
  });

  it('writes only the outputs asked for, and JSON that is the same on every run', async () => {
    const dir = await inputs();
    const first = captureIo(dir);
    await run(['map', '--old', 'old.csv', '--new', 'new.csv', '--json', '-'], first);
    const second = captureIo(dir);
    await run(['map', '--old', 'old.csv', '--new', 'new.csv', '--json', '-'], second);
    expect(first.out()).toBe(second.out());

    const json = JSON.parse(first.out()) as Record<string, unknown>;
    expect(json).toMatchObject({
      kind: 'map',
      formatVersion: 1,
      inputs: { old: 'old.csv', new: 'new.csv' },
      summary: { oldUrls: 5, mapped: 3, unmapped: 2, withFallback: 1 },
    });
    await expect(readFile(path.join(dir, 'map.csv'))).rejects.toThrow();
  });

  it('exits with 1 when --fail-on conditions match', async () => {
    const dir = await inputs();
    const io = captureIo(dir);
    const code = await run(
      [
        'map',
        '--old',
        'old.csv',
        '--new',
        'new.csv',
        '--json',
        'map.json',
        '--review-threshold',
        '0.9',
        '--fail-on',
        'unmapped,review',
      ],
      io,
    );
    expect(code).toBe(ExitCode.Findings);
    expect(io.err()).toContain('error: --fail-on unmapped: 2 found');
    expect(io.err()).toContain('error: --fail-on review: 2 found');
  });

  it('rejects unknown --fail-on conditions and a threshold outside 0 to 1', async () => {
    const dir = await inputs();
    const args = ['map', '--old', 'old.csv', '--new', 'new.csv', '--json', '-'];
    expect(await run([...args, '--fail-on', '5xx'], captureIo(dir))).toBe(ExitCode.Usage);
    const io = captureIo(dir);
    expect(await run([...args, '--review-threshold', '2'], io)).toBe(ExitCode.Usage);
    expect(io.err()).toContain('reviewThreshold');
  });

  it('applies --overrides and map.rules from the config file', async () => {
    const dir = await inputs();
    await writeFile(path.join(dir, 'overrides.csv'), 'old,new\n/campaign/spring,/pricing\n');
    await writeFile(
      path.join(dir, 'redirect-mapper.config.json'),
      JSON.stringify({
        map: { rules: [{ from: '/solutions/:slug', to: '/industries/:slug' }] },
      }),
    );
    const io = captureIo(dir);
    const code = await run(
      [
        'map',
        '--old',
        'old.csv',
        '--new',
        'new.csv',
        '--overrides',
        'overrides.csv',
        '--json',
        '-',
      ],
      io,
    );
    expect(code).toBe(ExitCode.Ok);
    const json = JSON.parse(io.out()) as {
      inputs: unknown;
      summary: { byMatchType: Record<string, number> };
    };
    expect(json.inputs).toEqual({ old: 'old.csv', new: 'new.csv', overrides: 'overrides.csv' });
    expect(json.summary.byMatchType).toEqual({
      override: 1,
      exact: 1,
      normalized: 0,
      rule: 1,
      slug: 1,
      title: 0,
    });
  });

  it('fails with a usage error when an input is missing', async () => {
    const dir = await inputs();
    const io = captureIo(dir);
    expect(await run(['map', '--old', 'old.csv', '--new', 'missing.json'], io)).toBe(
      ExitCode.Usage,
    );
    expect(io.err()).toContain('Cannot read inventory missing.json');
  });
});
