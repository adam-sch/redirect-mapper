import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config/load.ts';
import { ConfigError } from '../../src/errors.ts';
import { mapPages } from '../../src/map/match.ts';
import { compileRule, ruleProblems } from '../../src/map/rules.ts';
import { mapOptions, newPage, oldPage, paths } from './helpers.ts';

function segments(path: string): string[] {
  return path.split('/').filter(Boolean);
}

describe('compileRule', () => {
  it('captures single segments with :name', () => {
    const rule = compileRule(
      { from: '/blog/:year/:month/:slug', to: '/resources/blog/:slug' },
      true,
    );
    expect(rule.match(segments('/blog/2024/05/launch-notes'))).toEqual([
      'resources',
      'blog',
      'launch-notes',
    ]);
    expect(rule.match(segments('/blog/2024/05'))).toBeNull();
    expect(rule.match(segments('/blog/2024/05/launch-notes/comments'))).toBeNull();
    expect(rule.match(segments('/news/2024/05/launch-notes'))).toBeNull();
  });

  it('captures the rest of the path with :name*, including nothing', () => {
    const rule = compileRule(
      { from: '/products/:slug/:rest*', to: '/platform/:slug/:rest*' },
      true,
    );
    expect(rule.match(segments('/products/storage/features/limits'))).toEqual([
      'platform',
      'storage',
      'features',
      'limits',
    ]);
    expect(rule.match(segments('/products/storage'))).toEqual(['platform', 'storage']);
    expect(rule.match(segments('/products'))).toBeNull();
  });

  it('compares literals the way normalized paths are written', () => {
    const rule = compileRule({ from: '/über-uns/:page', to: '/about/:page' }, true);
    expect(rule.match(segments('/%C3%BCber-uns/team'))).toEqual(['about', 'team']);
    // Like the normalizer, lowercase applies to ASCII letters only: "Ü" stays %C3%9C.
    const upper = compileRule({ from: '/Über-Uns/:page', to: '/about/:page' }, true);
    expect(upper.match(segments('/%C3%9Cber-uns/team'))).toEqual(['about', 'team']);
    expect(upper.match(segments('/%C3%BCber-uns/team'))).toBeNull();
    const caseSensitive = compileRule({ from: '/Docs/:page', to: '/docs/:page' }, false);
    expect(caseSensitive.match(segments('/docs/setup'))).toBeNull();
    expect(caseSensitive.match(segments('/Docs/setup'))).toEqual(['docs', 'setup']);
  });
});

describe('ruleProblems', () => {
  it.each([
    [{ from: 'blog/:slug', to: '/x/:slug' }, '"from" must start with /'],
    [{ from: '/blog/:slug', to: 'x/:slug' }, '"to" must start with /'],
    [{ from: '/blog/:slug', to: '/x/:id' }, '"to" uses :id, which "from" does not define'],
    [{ from: '/:a/:a', to: '/x/:a' }, 'parameter :a is used twice in "from"'],
    [{ from: '/:rest*/x', to: '/y/:rest*' }, ':rest* must be the last segment of "from"'],
    [{ from: '/blog/:1bad', to: '/x' }, 'is not a valid parameter'],
    [{ from: '/blog/*', to: '/x' }, 'is not a valid parameter'],
  ])('%j: %s', (rule, message) => {
    expect(ruleProblems(rule).join('\n')).toContain(message);
  });

  it('accepts valid rules, and the config schema rejects invalid ones', () => {
    expect(ruleProblems({ from: '/products/:slug/:rest*', to: '/platform/:slug/:rest*' })).toEqual(
      [],
    );
    expect(() => parseConfig({ map: { rules: [{ from: '/a/:x', to: '/b/:y' }] } })).toThrow(
      ConfigError,
    );
  });
});

describe('mapPages with rules', () => {
  const blogRule = compileRule(
    { from: '/blog/:year/:month/:slug', to: '/resources/blog/:slug' },
    true,
  );

  it('maps through a rule when its result exists on the new site', () => {
    const result = mapPages(
      [oldPage('/blog/2024/05/Launch-Notes/')],
      [newPage('/resources/blog/launch-notes')],
      mapOptions({ rules: [blogRule] }),
    );
    const [mapping] = paths(result.mappings);
    expect(mapping?.newUrl).toBe('/resources/blog/launch-notes');
    expect(mapping?.matchType).toBe('rule');
    expect(mapping?.confidence).toBe(0.9);
    expect(mapping?.note).toBe('rule /blog/:year/:month/:slug → /resources/blog/:slug');
  });

  it('runs after exact and normalized matches and before slugs', () => {
    const rule = compileRule({ from: '/solutions/:slug', to: '/use-cases/:slug' }, true);
    const result = mapPages(
      [oldPage('/solutions/retail'), oldPage('/solutions/backup')],
      [
        newPage('/solutions/retail'),
        newPage('/use-cases/backup'),
        newPage('/industries/backup-and-restore'),
      ],
      mapOptions({ rules: [rule] }),
    );
    expect(result.mappings.map((row) => row.matchType)).toEqual(['exact', 'rule']);
  });

  it('tries the next rule, then later strategies, when a result is not on the new site', () => {
    const fallbackRule = compileRule(
      { from: '/blog/:year/:month/:slug', to: '/archive/:slug' },
      true,
    );
    const result = mapPages(
      [oldPage('/blog/2019/01/old-post'), oldPage('/blog/2022/05/caf%C3%A9-notes')],
      [newPage('/archive/old-post'), newPage('/resources/blog/cafe-notes')],
      mapOptions({ rules: [blogRule, fallbackRule] }),
    );
    expect(paths(result.mappings).map((row) => [row.newUrl, row.matchType])).toEqual([
      ['/archive/old-post', 'rule'],
      ['/resources/blog/cafe-notes', 'slug'],
    ]);
  });

  it('explains a rule that points at a missing page', () => {
    const result = mapPages(
      [oldPage('/blog/2019/01/dropped-post')],
      [newPage('/resources/blog')],
      mapOptions({ rules: [blogRule] }),
    );
    expect(result.unmapped[0]?.note).toBe(
      'rule /blog/:year/:month/:slug gives /resources/blog/dropped-post, which is not on the new site',
    );
  });
});
