import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CliError } from '../../src/errors.ts';
import { classifyInput, readUrlList } from '../../src/inventory/sources.ts';
import { useTempDirs } from '../helpers/temp.ts';

const tempDir = useTempDirs();

describe('classifyInput', () => {
  it.each([
    ['https://acme-cloud.example/sitemap.xml', 'sitemap'],
    ['https://acme-cloud.example/sitemaps/blog.xml.gz', 'sitemap'],
    ['https://acme-cloud.example/sitemap_index', 'sitemap'],
    ['https://acme-cloud.example/', 'site'],
    ['https://acme-cloud.example/blog', 'site'],
    ['exports/sitemap.xml', 'sitemap'],
    ['exports/sitemap.xml.gz', 'sitemap'],
    ['exports/urls.txt', 'list'],
    ['exports/top-pages.csv', 'list'],
  ])('%s is a %s', (input, kind) => {
    expect(classifyInput(input, 'auto').kind).toBe(kind);
  });

  it('lets --type override detection, but a site must be a URL', () => {
    expect(classifyInput('https://acme-cloud.example/feed', 'sitemap').kind).toBe('sitemap');
    expect(() => classifyInput('urls.txt', 'site')).toThrow(CliError);
  });
});

describe('readUrlList', () => {
  it('reads one URL per line, skipping comments, blanks and invalid lines', async () => {
    const file = path.join(await tempDir(), 'urls.txt');
    await writeFile(
      file,
      '\uFEFF# exported 2026-01-01\nhttps://acme-cloud.example/a\r\n\n  https://acme-cloud.example/b  \nnot a url\n/c',
    );
    expect(await readUrlList(file, undefined)).toEqual({
      urls: ['https://acme-cloud.example/a', 'https://acme-cloud.example/b'],
      invalid: ['not a url', '/c'],
    });
  });

  it('resolves paths against a base URL', async () => {
    const file = path.join(await tempDir(), 'urls.txt');
    await writeFile(file, '/c\n/d?x=1');
    expect((await readUrlList(file, 'https://acme-cloud.example')).urls).toEqual([
      'https://acme-cloud.example/c',
      'https://acme-cloud.example/d?x=1',
    ]);
  });

  it('finds the URL column of a CSV export by its header', async () => {
    const file = path.join(await tempDir(), 'pages.csv');
    await writeFile(
      file,
      '\uFEFFViews,Page path,Title\n120,/pricing,"Pricing, plans"\n80,/blog/,Blog\n',
    );
    expect((await readUrlList(file, 'https://acme-cloud.example')).urls).toEqual([
      'https://acme-cloud.example/pricing',
      'https://acme-cloud.example/blog/',
    ]);
  });

  it('uses the first column of a CSV without a known header', async () => {
    const file = path.join(await tempDir(), 'list.csv');
    await writeFile(file, 'https://acme-cloud.example/a,x\nhttps://acme-cloud.example/b,y\n');
    expect((await readUrlList(file, undefined)).urls).toEqual([
      'https://acme-cloud.example/a',
      'https://acme-cloud.example/b',
    ]);
  });
});
