import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CliError } from '../../src/errors.ts';
import { mapPages } from '../../src/map/match.ts';
import { loadOverrides } from '../../src/map/overrides.ts';
import type { Override } from '../../src/map/overrides.ts';
import { useTempDirs } from '../helpers/temp.ts';
import { mapOptions, newPage, oldPage, paths } from './helpers.ts';

const tempDir = useTempDirs();

function override(oldValue: string, newValue: string, line = 2): Override {
  return { old: oldValue, new: newValue, line };
}

describe('loadOverrides', () => {
  it('reads old and new columns with any of their names, in any order', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'overrides.csv'),
      '﻿note,Target,Source\r\nmerged,/about,/company/\r\n,,\r\nx,https://acme.example/b,https://old.example/a\r\n',
    );
    expect(await loadOverrides('overrides.csv', dir)).toEqual([
      { old: '/company/', new: '/about', line: 2 },
      { old: 'https://old.example/a', new: 'https://acme.example/b', line: 4 },
    ]);
  });

  it('accepts a map.csv as written by the map command', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'map.csv'),
      'old_url,new_url,match_type,confidence\r\nhttps://old.example/a,https://new.example/b,slug,0.8\r\n',
    );
    expect(await loadOverrides('map.csv', dir)).toHaveLength(1);
  });

  it('reports every bad row with its line number', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'overrides.csv'),
      'old,new\n/ok,/fine\nabout,/about\n/x,ftp://files.example/x\n',
    );
    const error = await loadOverrides('overrides.csv', dir).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliError);
    expect((error as CliError).message).toContain('line 3: old value "about" is not a URL or path');
    expect((error as CliError).message).toContain(
      'line 4: new value "ftp://files.example/x" is not a URL or path',
    );
  });

  it('needs both columns', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'overrides.csv'), 'old,comment\n/a,b\n');
    await expect(loadOverrides('overrides.csv', dir)).rejects.toThrow(/needs an old column/);
  });
});

describe('mapPages with overrides', () => {
  it('wins over every strategy and applies to every URL with the same normalized key', () => {
    const result = mapPages(
      [oldPage('/company/'), oldPage('/company/index.html'), oldPage('/pricing')],
      [newPage('/about', { title: 'About' }), newPage('/company'), newPage('/pricing')],
      mapOptions({
        overrides: [override('/company/', '/about'), override('/pricing', '/about', 3)],
      }),
    );
    expect(paths(result.mappings)).toEqual([
      expect.objectContaining({
        oldUrl: '/company/',
        newUrl: '/about',
        matchType: 'override',
        confidence: 1,
        needsReview: false,
        newTitle: 'About',
        note: 'overrides line 2',
      }),
      expect.objectContaining({ oldUrl: '/company/index.html', newUrl: '/about' }),
      expect.objectContaining({ oldUrl: '/pricing', newUrl: '/about', note: 'overrides line 3' }),
    ]);
  });

  it('resolves paths against the most common origin of each inventory', () => {
    const result = mapPages(
      [oldPage('/a-page')],
      [newPage('/b-page')],
      mapOptions({ overrides: [override('/a-page', '/not-built-yet')] }),
    );
    expect(result.mappings[0]?.newUrl).toBe('https://preview.acme-cloud.example/not-built-yet');
    expect(result.mappings[0]?.note).toBe('overrides line 2; target not in the new inventory');
  });

  it('keeps an absolute target as given, such as another host', () => {
    const result = mapPages(
      [oldPage('/community')],
      [newPage('/')],
      mapOptions({ overrides: [override('/community', 'https://community.acme-cloud.example/')] }),
    );
    expect(result.mappings[0]?.newUrl).toBe('https://community.acme-cloud.example/');
  });

  it('adds overrides for URLs the old inventory does not list, after the others', () => {
    const result = mapPages(
      [oldPage('/pricing')],
      [newPage('/pricing'), newPage('/contact')],
      mapOptions({ overrides: [override('/talk-to-sales', '/contact')] }),
    );
    expect(paths(result.mappings).map((row) => [row.oldUrl, row.newUrl, row.note])).toEqual([
      ['/pricing', '/pricing', null],
      ['/talk-to-sales', '/contact', 'overrides line 2; not in the old inventory'],
    ]);
  });

  it('serves as a parent for fallbacks', () => {
    const result = mapPages(
      [oldPage('/company/'), oldPage('/company/history')],
      [newPage('/about')],
      mapOptions({ overrides: [override('/company/', '/about')] }),
    );
    expect(paths(result.unmapped)[0]?.suggestedFallback).toBe('/about');
  });

  it('rejects two overrides for the same old URL', () => {
    expect(() =>
      mapPages(
        [oldPage('/a-page')],
        [newPage('/b-page')],
        mapOptions({
          overrides: [override('/a-page', '/b-page', 2), override('/A-Page/', '/c-page', 5)],
        }),
      ),
    ).toThrow('line 5: /A-Page/ is already overridden on line 2');
  });
});
