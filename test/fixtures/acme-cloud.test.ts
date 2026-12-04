import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../fixtures/acme-cloud/catalog.ts';
import { buildNewSite } from '../../fixtures/acme-cloud/new-site.ts';
import { OLD_SITE_TRAPS, buildOldSite } from '../../fixtures/acme-cloud/old-site.ts';
import { useFixtureServer } from '../helpers/fixture.ts';

describe('Acme Cloud fixture catalog', () => {
  it('is deterministic and about 1,200 pages at full scale', () => {
    const catalog = buildCatalog('full');
    expect(buildCatalog('full')).toEqual(catalog);
    expect(catalog.filter((entry) => entry.oldPath !== null)).toHaveLength(1197);
    expect(
      catalog.filter((entry) => entry.oldPath !== null && entry.newPath === null),
    ).toHaveLength(124);
  });

  it('has unique old paths', () => {
    for (const scale of ['full', 'small'] as const) {
      const paths = buildCatalog(scale).flatMap((entry) => (entry.oldPath ? [entry.oldPath] : []));
      expect(new Set(paths).size).toBe(paths.length);
    }
  });

  it('serves every catalog page on the site it belongs to', () => {
    const catalog = buildCatalog('full');
    const oldSite = buildOldSite('full');
    const newSite = buildNewSite('full');
    for (const entry of catalog) {
      if (entry.oldPath)
        expect(oldSite.routes.get(entry.oldPath)?.kind, entry.oldPath).toBe('page');
      if (entry.newPath)
        expect(newSite.routes.get(entry.newPath)?.kind, entry.newPath).toBe('page');
    }
  });

  it('lists about 1,200 URLs in the old sitemaps', () => {
    let count = 0;
    for (const file of buildOldSite('full').sitemaps.values())
      if (file.kind === 'urlset') count += file.entries.length;
    expect(count).toBe(1216);
  });

  it('includes every trap at both scales', () => {
    for (const scale of ['full', 'small'] as const) {
      const site = buildOldSite(scale);
      const known = (path: string): boolean =>
        site.routes.has(path) ||
        site.sitemaps.has(path) ||
        site.routes.has(`${path}/`) ||
        path === OLD_SITE_TRAPS.caseNotFound;
      for (const [name, path] of Object.entries(OLD_SITE_TRAPS))
        expect(known(path), name).toBe(true);
    }
  });
});

describe('fixture servers', () => {
  const oldServer = useFixtureServer({ site: 'old', scale: 'small' });
  const newServer = useFixtureServer({ site: 'new', scale: 'small' });

  it('serve gzip sitemaps as files and on the wire', async () => {
    const gz = await fetch(oldServer().url('/sitemaps/blog.xml.gz'));
    expect(gz.headers.get('content-type')).toBe('application/gzip');
    const bytes = new Uint8Array(await gz.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);

    const encoded = await fetch(oldServer().url('/sitemaps/docs.xml'));
    expect(encoded.headers.get('content-encoding')).toBe('gzip');
    expect(await encoded.text()).toContain('<urlset');
  });

  it('redirect like the CMS each site runs on', async () => {
    const old = await fetch(oldServer().url('/docs/getting-started/quickstart'), {
      redirect: 'manual',
    });
    expect([old.status, old.headers.get('location')]).toEqual([
      301,
      '/docs/getting-started/quickstart/',
    ]);

    const relaunched = await fetch(newServer().url('/platform/'), { redirect: 'manual' });
    expect([relaunched.status, relaunched.headers.get('location')]).toEqual([308, '/platform']);
  });

  it('use absolute URLs on their own origin in sitemaps and canonicals', async () => {
    const sitemap = await (await fetch(newServer().url('/sitemap.xml'))).text();
    expect(sitemap).toContain(`<loc>${newServer().url('/resources/blog')}</loc>`);
    const page = await (await fetch(oldServer().url('/pricing'))).text();
    expect(page).toContain(`<link rel="canonical" href="${oldServer().url('/pricing')}">`);
  });
});
