import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMATS, findFormat } from '../../src/export/formats.ts';
import type { ExportFormat } from '../../src/export/formats.ts';
import { loadExportRows } from '../../src/export/load.ts';
import { buildRedirects } from '../../src/export/redirects.ts';
import type { Redirect, RedirectStatus } from '../../src/export/redirects.ts';
import { NETLIFY_RULE_WARNING } from '../../src/export/netlify.ts';
import {
  NEXT_ROUTE_WARNING,
  VERCEL_BULK_INCLUDED,
  VERCEL_ROUTE_LIMIT,
} from '../../src/export/vercel.ts';

const MAP_JSON = path.resolve(import.meta.dirname, '../__snapshots__/map-small.json');

const EXTENSIONS: Record<string, string> = {
  csv: 'csv',
  next: 'mjs',
  vercel: 'json',
  'vercel-bulk': 'csv',
  netlify: 'txt',
  cloudflare: 'csv',
};

function format(name: string): ExportFormat {
  const found = findFormat(name);
  if (!found) throw new Error(`no format ${name}`);
  return found;
}

function redirect(from: string, to: string, status: RedirectStatus = 301): Redirect {
  return {
    from,
    fromHost: 'old.acme.example',
    to,
    toUrl: to.startsWith('/') ? `https://www.acme.example${to}` : to,
    status,
  };
}

function many(total: number): Redirect[] {
  return Array.from({ length: total }, (_, index) =>
    redirect(`/old-${String(index)}`, `/new-${String(index)}`),
  );
}

describe('format snapshots', () => {
  it.each(FORMATS.map((entry) => entry.name))('%s', async (name) => {
    const rows = await loadExportRows(MAP_JSON, process.cwd());
    const { redirects } = buildRedirects(rows, { status: 301, includeReview: true, origin: null });
    const extension = EXTENSIONS[name] ?? 'txt';
    await expect(format(name).render(redirects)).toMatchFileSnapshot(
      `../__snapshots__/export-small-${name}.${extension}`,
    );
  });
});

describe('next and vercel', () => {
  it('maps statuses to permanent or statusCode', () => {
    const rendered = format('next').render([
      redirect('/a', '/b', 301),
      redirect('/c', '/d', 302),
      redirect('/e', '/f', 307),
      redirect('/g', '/h', 308),
    ]);
    expect(rendered).toContain('{"source":"/a","destination":"/b","statusCode":301}');
    expect(rendered).toContain('{"source":"/c","destination":"/d","statusCode":302}');
    expect(rendered).toContain('{"source":"/e","destination":"/f","permanent":false}');
    expect(rendered).toContain('{"source":"/g","destination":"/h","permanent":true}');
  });

  it('escapes pattern characters in sources', () => {
    const rendered = format('vercel').render([redirect('/english(default)/a:b*', '/en')]);
    const parsed = JSON.parse(rendered) as { redirects: { source: string }[] };
    expect(parsed.redirects[0]?.source).toBe('/english\\(default\\)/a\\:b\\*');
  });

  it('matches queries with has, before routes for the bare path', () => {
    const redirects = [redirect('/store', '/shop'), redirect('/store?id=4.2&x', '/shop/4')];
    const next = format('next').render(redirects);
    expect(next.indexOf('/shop/4')).toBeLessThan(next.indexOf('"/shop"'));
    expect(next).toContain(
      '"has":[{"type":"query","key":"id","value":"4\\\\.2"},{"type":"query","key":"x"}]',
    );
    const vercel = JSON.parse(format('vercel').render(redirects)) as {
      redirects: { has?: unknown }[];
    };
    expect(vercel.redirects[0]?.has).toEqual([
      { type: 'query', key: 'id', value: { eq: '4.2' } },
      { type: 'query', key: 'x' },
    ]);
  });

  it('leaves out redirects it cannot express, with a warning', () => {
    const check = format('next').check([
      redirect('/About', '/about'),
      redirect('/Team', '/people'),
      redirect('/team', '/staff'),
      redirect('/list?a=1&a=2', '/list'),
    ]);
    expect(check.omitted).toBe(3);
    expect(check.warnings).toEqual([
      expect.stringContaining('/About differs from /about only in case'),
      expect.stringContaining('/team matches the same URLs as /Team'),
      expect.stringContaining('/list?a=1&a=2 repeats a query parameter'),
    ]);
  });

  it('leaves trailing-slash redirects to the host, with a note', () => {
    for (const name of ['next', 'vercel']) {
      const check = format(name).check([redirect('/docs/', '/docs'), redirect('/a', '/b')]);
      expect(check).toEqual({
        warnings: [],
        notes: [expect.stringContaining('Left out 1 redirect that only add or remove')],
        omitted: 1,
      });
    }
  });

  it('warns about host limits', () => {
    expect(format('next').check(many(NEXT_ROUTE_WARNING)).warnings).toEqual([]);
    expect(format('next').check(many(NEXT_ROUTE_WARNING + 1)).warnings).toEqual([
      expect.stringContaining('1,001 redirects: Next.js warns'),
    ]);
    expect(format('vercel').check(many(VERCEL_ROUTE_LIMIT)).warnings).toEqual([]);
    expect(format('vercel').check(many(VERCEL_ROUTE_LIMIT + 1)).warnings).toEqual([
      expect.stringContaining('2,049 redirects: vercel.json allows at most 2,048'),
    ]);
    const vercelLong = format('vercel').check([redirect(`/${'a'.repeat(4100)}`, '/b')]);
    expect(vercelLong.warnings).toEqual([expect.stringContaining('at most 4,096 characters')]);
  });
});

describe('vercel-bulk', () => {
  it('writes exact, case-sensitive rows that keep the query', () => {
    expect(format('vercel-bulk').render([redirect('/Old', '/new', 308)])).toBe(
      'source,destination,statusCode,caseSensitive,preserveQueryParams\r\n' +
        '/Old,/new,308,true,true\r\n',
    );
  });

  it('leaves out sources with a query, and notes plan limits', () => {
    const check = format('vercel-bulk').check([redirect('/a?b=1', '/c')]);
    expect(check.omitted).toBe(1);
    expect(check.warnings).toEqual([expect.stringContaining('ignore the query string')]);
    expect(format('vercel-bulk').check(many(VERCEL_BULK_INCLUDED + 1))).toEqual({
      warnings: [],
      notes: [expect.stringContaining('the Pro plan includes 1,000')],
      omitted: 0,
    });
  });
});

describe('netlify', () => {
  it('writes forced rules, one per line', () => {
    expect(format('netlify').render([redirect('/a', '/bb'), redirect('/ccc', '/d', 302)])).toBe(
      '# Redirects generated by redirect-mapper.\n/a    /bb  301!\n/ccc  /d  302!\n',
    );
  });

  it('leaves out what Netlify cannot match exactly', () => {
    const check = format('netlify').check([
      redirect('/docs/', '/docs'),
      redirect('/team', '/people'),
      redirect('/team/', '/people'),
      redirect('/blog', '/news'),
      redirect('/blog/', '/articles'),
      redirect('/store?id=1', '/shop'),
      redirect('/files/:name', '/f'),
      redirect('/all*', '/everything'),
    ]);
    expect(check.omitted).toBe(6);
    expect(check.notes).toEqual([
      expect.stringContaining('Left out 1 redirect that only add or remove a trailing slash'),
      expect.stringContaining('Left out 1 redirect whose source differs from an earlier one'),
    ]);
    expect(check.warnings).toEqual([
      expect.stringContaining('/blog/ matches the same URLs as /blog'),
      expect.stringContaining('/store?id=1: Netlify matches query parameters by placeholder'),
      expect.stringContaining('/files/:name: Netlify would read'),
      expect.stringContaining('/all*: Netlify would read'),
    ]);
  });

  it('warns about 307 and 308, and about large files', () => {
    expect(format('netlify').check([redirect('/a', '/b', 308)]).warnings).toEqual([
      expect.stringContaining('Netlify documents 301 and 302 redirects only'),
    ]);
    expect(format('netlify').check(many(NETLIFY_RULE_WARNING - 1)).warnings).toEqual([]);
    expect(format('netlify').check(many(NETLIFY_RULE_WARNING)).warnings).toEqual([
      expect.stringContaining('10,000 redirects: from 10,000 rules on'),
    ]);
  });
});

describe('cloudflare', () => {
  it('writes host and path sources with absolute targets and no header', () => {
    expect(
      format('cloudflare').render([
        redirect('/a,b', '/c', 302),
        redirect('/d', 'https://community.acme.example/'),
      ]),
    ).toBe(
      '"old.acme.example/a,b",https://www.acme.example/c,302,TRUE\r\n' +
        'old.acme.example/d,https://community.acme.example/,301,TRUE\r\n',
    );
  });

  it('leaves out sources with a query and notes where targets point', () => {
    const check = format('cloudflare').check([redirect('/a?b=1', '/c'), redirect('/d', '/e')]);
    expect(check).toEqual({
      warnings: [expect.stringContaining('/a?b=1: bulk redirect sources cannot include a query')],
      notes: [expect.stringContaining('they point at https://www.acme.example')],
      omitted: 1,
    });
  });

  it('names the plan a large list needs', () => {
    expect(format('cloudflare').check(many(10_000)).warnings).toEqual([]);
    expect(format('cloudflare').check(many(10_001)).warnings).toEqual([
      expect.stringContaining(
        '(Free 10,000, Pro 25,000, Business 50,000, Enterprise 1,000,000); this needs Pro or higher',
      ),
    ]);
    expect(format('cloudflare').check(many(30_000)).warnings).toEqual([
      expect.stringContaining('this needs Business or higher'),
    ]);
  });
});
