import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CliError } from '../../src/errors.ts';
import { isTargetCandidate, loadPages, subjectUrl } from '../../src/map/pages.ts';
import { useTempDirs } from '../helpers/temp.ts';
import { oldPage } from './helpers.ts';

const INVENTORY = path.resolve(import.meta.dirname, '../__snapshots__/inventory-old-small.json');
const tempDir = useTempDirs();

describe('loadPages', () => {
  it('reads an inventory JSON file', async () => {
    const list = await loadPages(INVENTORY, process.cwd());
    const plans = list.pages.find((item) => item.url.endsWith('/plans'));
    expect(plans).toMatchObject({
      outcome: 'ok',
      status: 200,
      redirected: true,
      finalUrl: 'https://old.acme-cloud.example/pricing',
    });
    expect(list.invalid).toEqual([]);
  });

  it('reads the inventory CSV columns', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'old.csv'),
      [
        'url,normalized_url,outcome,status,final_url,final_status,redirect_count,title,h1',
        'https://acme.example/plans,x,ok,301,https://acme.example/pricing,200,1,Pricing,Plans',
        'https://acme.example/gone,x,client_error,404,https://acme.example/gone,404,0,,',
      ].join('\n'),
    );
    const list = await loadPages('old.csv', dir);
    expect(list.pages).toEqual([
      {
        url: 'https://acme.example/plans',
        outcome: 'ok',
        status: 200,
        finalUrl: 'https://acme.example/pricing',
        redirected: true,
        title: 'Pricing',
        h1: 'Plans',
      },
      {
        url: 'https://acme.example/gone',
        outcome: 'client_error',
        status: 404,
        finalUrl: 'https://acme.example/gone',
        redirected: false,
        title: null,
        h1: null,
      },
    ]);
  });

  it('reads crawler exports with other column names and skips rows without a URL', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'crawl.csv'),
      [
        '﻿Address,Status Code,Title 1,H1-1',
        'https://acme.example/about,200,About,About Acme',
        '/relative,200,,',
        ',,,',
      ].join('\r\n'),
    );
    const list = await loadPages('crawl.csv', dir);
    expect(list.pages).toEqual([
      {
        url: 'https://acme.example/about',
        outcome: null,
        status: 200,
        finalUrl: null,
        redirected: false,
        title: 'About',
        h1: 'About Acme',
      },
    ]);
    expect(list.invalid).toEqual(['/relative']);
  });

  it('rejects a CSV file without a URL column', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'bad.csv'), 'name,size\nabout,10\n');
    await expect(loadPages('bad.csv', dir)).rejects.toThrow(CliError);
    await expect(loadPages('bad.csv', dir)).rejects.toThrow(/no URL column/);
  });
});

describe('isTargetCandidate', () => {
  it('accepts 2xx pages that did not redirect, and pages without status information', () => {
    expect(isTargetCandidate(oldPage('/a'))).toBe(true);
    expect(isTargetCandidate(oldPage('/a', { outcome: null, status: null }))).toBe(true);
    expect(isTargetCandidate(oldPage('/a', { outcome: null, status: 404 }))).toBe(false);
    expect(isTargetCandidate(oldPage('/a', { outcome: 'server_error', status: 500 }))).toBe(false);
    expect(isTargetCandidate(oldPage('/a', { redirected: true }))).toBe(false);
  });
});

describe('subjectUrl', () => {
  it('follows redirects that ended on a page, and nothing else', () => {
    const landed = 'https://old.acme-cloud.example/pricing';
    expect(subjectUrl(oldPage('/plans', { redirected: true, finalUrl: landed }))).toBe(landed);
    expect(
      subjectUrl(
        oldPage('/loop', { redirected: true, finalUrl: landed, outcome: 'redirect_loop' }),
      ),
    ).toBe('https://old.acme-cloud.example/loop');
  });
});
