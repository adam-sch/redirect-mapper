import { describe, expect, it } from 'vitest';
import { mapPages } from '../../src/map/match.ts';
import type { Page } from '../../src/map/pages.ts';
import { compileRule } from '../../src/map/rules.ts';
import { normalizeOptions } from '../helpers/normalize.ts';

const COUNT = 10_000;
const FIRST = ['Faster', 'Simpler', 'Safer', 'Cheaper', 'Smarter', 'Quieter', 'Leaner', 'Sturdier'];
const SECOND = ['Deploys', 'Backups', 'Caching', 'Queries', 'Pipelines', 'Alerts', 'Builds'];
const THIRD = ['in Practice', 'Explained', 'at Scale', 'for Teams', 'Checklist', 'Field Notes'];

function page(url: string, title: string): Page {
  return { url, outcome: 'ok', status: 200, finalUrl: url, redirected: false, title, h1: title };
}

/**
 * Old blog posts and their new pages. A third move under a rule, a third keep
 * their slug in a new section, and a third get a new slug and keep their
 * title, so every strategy runs at scale. Titles share common words, which is
 * the hard case for the title index.
 */
function sites(): { oldPages: Page[]; newPages: Page[] } {
  const oldPages: Page[] = [];
  const newPages: Page[] = [];
  for (let i = 0; i < COUNT; i++) {
    const title = `${FIRST[i % FIRST.length] ?? ''} ${SECOND[Math.floor(i / 8) % SECOND.length] ?? ''} ${THIRD[Math.floor(i / 56) % THIRD.length] ?? ''}, part ${String(i)}`;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const year = 2015 + (i % 10);
    oldPages.push(
      page(
        `https://old.acme.example/blog/${String(year)}/0${String(1 + (i % 9))}/${slug}`,
        `${title} | Acme`,
      ),
    );
    const path =
      i % 3 === 0
        ? `/resources/blog/${slug}`
        : i % 3 === 1
          ? `/articles/${slug}`
          : `/posts/${String(i)}`;
    newPages.push(page(`https://new.acme.example${path}`, `${title} — Acme Cloud`));
  }
  return { oldPages, newPages };
}

describe(`map performance with ${COUNT.toLocaleString('en-US')} old and new URLs`, () => {
  it('maps every URL with the right strategy in bounded time', () => {
    const { oldPages, newPages } = sites();
    const before = process.memoryUsage().heapUsed;
    const started = performance.now();
    const result = mapPages(oldPages, newPages, {
      normalize: normalizeOptions(),
      reviewThreshold: 0.8,
      fallbackToHome: false,
      titleMinSimilarity: 0.8,
      rules: [compileRule({ from: '/blog/:y/:m/:slug', to: '/resources/blog/:slug' }, true)],
      overrides: [],
    });
    const elapsed = performance.now() - started;
    const heapGrowth = process.memoryUsage().heapUsed - before;

    process.stdout.write(
      `[perf] map: ${String(COUNT)} × ${String(COUNT)} URLs in ${(elapsed / 1000).toFixed(1)} s, ` +
        `heap growth ${(heapGrowth / 1024 / 1024).toFixed(0)} MB; ${String(result.summary.mapped)} mapped ` +
        `(${String(result.summary.byMatchType.title)} by title), ${String(result.summary.unmapped)} left as ties\n`,
    );
    expect(result.summary.mapped).toBe(COUNT);
    expect(result.summary.byMatchType).toMatchObject({ rule: 3334, slug: 3333, title: 3333 });
    const expected = new Map(oldPages.map((oldPage, index) => [oldPage.url, newPages[index]?.url]));
    const wrong = result.mappings.filter(
      (mapping) => expected.get(mapping.oldUrl) !== mapping.newUrl,
    );
    expect(wrong).toEqual([]);
    expect(elapsed).toBeLessThan(60_000);
  });
});
