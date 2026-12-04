import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { configSchema } from '../../src/config/schema.ts';
import type { ConfigInput } from '../../src/config/schema.ts';
import { lowercaseOutsideEscapes } from '../../src/url/encoding.ts';
import { compileNormalizeOptions, normalizeUrl, urlIdentity } from '../../src/url/normalize.ts';
import type { NormalizeOptions } from '../../src/url/normalize.ts';
import { pathSegments } from '../../src/url/path.ts';

type NormalizeInput = NonNullable<ConfigInput['normalize']>;

// Segments chosen to hit the interesting cases: index files in any case,
// locale-like prefixes, dot segments (raw and escaped), escapes of unreserved
// and reserved characters, malformed escapes, file-like names and empty segments.
const trickySegment = fc.constantFrom(
  '',
  '.',
  '..',
  '%2e',
  '%2E%2e',
  '%2e%2e%2e',
  '.a',
  '.well-known',
  'index.html',
  'INDEX.HTM',
  'Index.php',
  'default.aspx',
  'de',
  'DE',
  'de-de',
  'en',
  'gb',
  'en-gb',
  'old',
  'Products',
  'Edge-Cache',
  'a.pdf',
  'v1.2',
  '%41b',
  '%7euser',
  'caf%c3%a9',
  'café',
  'a%2fb',
  '%zz',
  'x y',
  '~tilde',
);
const segment = fc.oneof(
  { weight: 3, arbitrary: trickySegment },
  { weight: 2, arbitrary: fc.webSegment() },
);
const path = fc
  .tuple(fc.array(segment, { maxLength: 6 }), fc.boolean())
  .map(
    ([segments, trailing]) => `/${segments.join('/')}${trailing && segments.length > 0 ? '/' : ''}`,
  );

const queryKey = fc.oneof(
  fc.constantFrom(
    'utm_source',
    'UTM_Medium',
    'gclid',
    'fbclid',
    'page',
    'q',
    'a',
    'A',
    'b',
    'x+y',
    '%61',
    'hsa_cam',
    'ref',
  ),
  fc.webSegment().filter((key) => key !== ''),
);
const queryPair = fc
  .tuple(queryKey, fc.option(fc.webSegment(), { nil: undefined }))
  .map(([key, value]) => (value === undefined ? key : `${key}=${value}`));
const query = fc
  .array(queryPair, { maxLength: 5 })
  .map((pairs) => (pairs.length === 0 ? '' : `?${pairs.join('&')}`));

const host = fc.oneof(
  fc.constantFrom(
    'acme-cloud.example',
    'www.acme-cloud.example',
    'ACME-Cloud.example',
    'docs.acme-cloud.example:8080',
    'acme-cloud.example:443',
    'localhost:4100',
    '127.0.0.1',
  ),
  fc.domain(),
);

const fragment = fc.option(fc.webFragments(), { nil: undefined });

const trickyUrl = fc
  .tuple(fc.constantFrom('http', 'https'), host, path, query, fragment)
  .map(([scheme, h, p, q, f]) => `${scheme}://${h}${p}${q}${f === undefined ? '' : `#${f}`}`);

const anyUrl = fc.oneof(
  trickyUrl,
  fc.webUrl({ withQueryParameters: true, withFragments: true, validSchemes: ['http', 'https'] }),
);

const localePath = fc
  .array(fc.constantFrom('de', 'DE', 'de-de', 'en', 'gb', 'en-gb', 'fr', 'old', 'index.html'), {
    maxLength: 3,
  })
  .map((segments) => `/${segments.join('/')}${segments.length > 0 ? '/' : ''}`);

const hostName = fc.constantFrom(
  'acme-cloud.example',
  'www.acme-cloud.example',
  'docs.acme-cloud.example',
);

const normalizeInput: fc.Arbitrary<NormalizeInput> = fc.record({
  lowercase: fc.boolean(),
  trailingSlash: fc.constantFrom('strip', 'add', 'keep'),
  indexFiles: fc.subarray(['index.html', 'index.htm', 'index.php', 'default.aspx']),
  collapseSlashes: fc.boolean(),
  query: fc.record({
    allow: fc.option(fc.subarray(['page', 'q', 'a', 'utm_*', 'x y']), { nil: null }),
    drop: fc.subarray(['utm_*', 'gclid', 'fbclid', 'hsa_*', 'ref', 'b']),
    sort: fc.boolean(),
  }),
  localePrefixes: fc.dictionary(localePath, localePath, { maxKeys: 4 }),
  protocol: fc.constantFrom('keep', 'https', 'http'),
  hostAliases: fc.dictionary(hostName, hostName, { maxKeys: 2 }),
});

/** Only option sets that pass config validation; the schema guards idempotence. */
const options: fc.Arbitrary<NormalizeOptions> = normalizeInput
  .map((input) => configSchema.safeParse({ normalize: input }))
  .filter((result) => result.success)
  .map((result) => compileNormalizeOptions(result.data.normalize));

const UNRESERVED_ESCAPE = /%(?:[46][1-9A-Fa-f]|[57][0-9Aa]|3[0-9]|2[DEde]|5[Ff]|7[Ee])/;

describe('normalizeUrl properties', () => {
  it('is idempotent: normalizing twice equals normalizing once', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const once = normalizeUrl(url, opts);
        expect(normalizeUrl(once, opts)).toBe(once);
      }),
      { numRuns: 2000 },
    );
  });

  it('returns a URL already in the WHATWG serialized form', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const normalized = normalizeUrl(url, opts);
        expect(new URL(normalized).href).toBe(normalized);
      }),
      { numRuns: 1000 },
    );
  });

  it('never keeps fragments or credentials', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const normalized = new URL(normalizeUrl(url, opts));
        expect(normalized.hash).toBe('');
        expect(normalized.username).toBe('');
        expect(normalized.password).toBe('');
      }),
    );
  });

  it('leaves no escaped unreserved characters and uses uppercase hex', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const normalized = new URL(normalizeUrl(url, opts));
        const pathAndQuery = `${normalized.pathname}${normalized.search}`;
        expect(pathAndQuery).not.toMatch(UNRESERVED_ESCAPE);
        expect(pathAndQuery).not.toMatch(/%[0-9A-F]?[a-f]/);
      }),
    );
  });

  it('applies the lowercase and trailing-slash rules', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const { pathname } = new URL(normalizeUrl(url, opts));
        if (opts.lowercase) expect(lowercaseOutsideEscapes(pathname)).toBe(pathname);
        if (pathname === '/') return;
        const last = pathSegments(pathname).filter(Boolean).at(-1) ?? '';
        if (opts.trailingSlash === 'strip') expect(pathname.endsWith('/')).toBe(false);
        if (opts.trailingSlash === 'add' && !/\.[A-Za-z0-9]{1,8}$/.test(last)) {
          expect(pathname.endsWith('/')).toBe(true);
        }
      }),
    );
  });

  it('applies the query allowlist, drop list and sort order', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const { searchParams } = new URL(normalizeUrl(url, opts));
        const keys = [...searchParams.keys()];
        for (const key of keys) {
          if (opts.query.allow) expect(opts.query.allow(key)).toBe(true);
          else expect(opts.query.drop(key)).toBe(false);
        }
        if (opts.query.sort) expect(keys).toEqual([...keys].sort());
      }),
    );
  });

  it('ignores fragments, tracking parameters and host case', () => {
    const tracking = fc.array(
      fc.tuple(fc.constantFrom('utm_source', 'utm_campaign', 'gclid', 'fbclid'), fc.webSegment()),
      { minLength: 1, maxLength: 3 },
    );
    fc.assert(
      fc.property(trickyUrl, tracking, fc.webFragments(), (url, params, hash) => {
        const opts = compileNormalizeOptions(configSchema.parse({}).normalize);
        const noisy = new URL(url);
        // Append raw text; URLSearchParams would re-serialize the existing query.
        const extra = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
        noisy.search = noisy.search === '' ? `?${extra}` : `${noisy.search}&${extra}`;
        noisy.hash = hash;
        noisy.hostname = noisy.hostname.toUpperCase();
        expect(normalizeUrl(noisy, opts)).toBe(normalizeUrl(url, opts));
      }),
    );
  });

  it('keeps the origin unless protocol or host rules apply', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        if (opts.protocol !== 'keep' || opts.hostAliases.size > 0) return;
        expect(new URL(normalizeUrl(url, opts)).origin).toBe(new URL(url).origin);
      }),
    );
  });

  it('forces the configured protocol', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        if (opts.protocol === 'keep') return;
        expect(new URL(normalizeUrl(url, opts)).protocol).toBe(`${opts.protocol}:`);
      }),
    );
  });

  it('urlIdentity is idempotent and never changes the normalized key', () => {
    fc.assert(
      fc.property(anyUrl, options, (url, opts) => {
        const identity = urlIdentity(url);
        expect(urlIdentity(identity)).toBe(identity);
        expect(normalizeUrl(identity, opts)).toBe(normalizeUrl(url, opts));
      }),
      { numRuns: 1000 },
    );
  });
});
