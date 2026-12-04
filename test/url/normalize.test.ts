import { describe, expect, it } from 'vitest';
import {
  normalizeUrl,
  toPathKey,
  tryNormalizeUrl,
  withoutFragment,
} from '../../src/url/normalize.ts';
import { removeDotSegments } from '../../src/url/path.ts';
import { normalizeOptions } from '../helpers/normalize.ts';

const defaults = normalizeOptions();

describe('normalizeUrl with default options', () => {
  it.each([
    [
      'https://Acme-Cloud.example/Products/Edge-Cache/',
      'https://acme-cloud.example/products/edge-cache',
    ],
    ['https://acme-cloud.example/company/index.html', 'https://acme-cloud.example/company'],
    ['https://acme-cloud.example/index.html', 'https://acme-cloud.example/'],
    [
      'https://acme-cloud.example/docs//getting-started/',
      'https://acme-cloud.example/docs/getting-started',
    ],
    [
      'https://acme-cloud.example/pricing?utm_source=nav&plan=team',
      'https://acme-cloud.example/pricing?plan=team',
    ],
    ['https://acme-cloud.example/pricing?gclid=abc', 'https://acme-cloud.example/pricing'],
    [
      'https://acme-cloud.example/search?q=a&page=2&lang=en',
      'https://acme-cloud.example/search?lang=en&page=2&q=a',
    ],
    ['https://acme-cloud.example/a#section', 'https://acme-cloud.example/a'],
    ['https://acme-cloud.example:443/a', 'https://acme-cloud.example/a'],
    ['https://user:secret@acme-cloud.example/a', 'https://acme-cloud.example/a'],
    ['https://acme-cloud.example/%7euser/caf%c3%a9', 'https://acme-cloud.example/~user/caf%C3%A9'],
    ['https://acme-cloud.example/a/b/../c/./d', 'https://acme-cloud.example/a/c/d'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeUrl(input, defaults)).toBe(expected);
  });

  it('removes dot segments even after a segment that starts with a dot', () => {
    expect(normalizeUrl('https://a.example/x/.a/./b/.', defaults)).toBe('https://a.example/x/.a/b');
    expect(normalizeUrl('https://a.example/.well-known/../x', defaults)).toBe(
      'https://a.example/x',
    );
  });

  it('keeps escaped characters that are not unreserved, with uppercase hex', () => {
    expect(normalizeUrl('https://a.example/a%2fb', defaults)).toBe('https://a.example/a%2Fb');
  });

  it('keeps repeated query keys in their original order when sorting', () => {
    expect(normalizeUrl('https://a.example/?b=1&a=2&b=0&a=1', defaults)).toBe(
      'https://a.example/?a=2&a=1&b=1&b=0',
    );
  });

  it('keeps bare query keys and plus signs as written', () => {
    expect(normalizeUrl('https://a.example/?q=a+b&flag', defaults)).toBe(
      'https://a.example/?flag&q=a+b',
    );
  });

  it('rejects non-http schemes', () => {
    expect(() => normalizeUrl('mailto:someone@example.com', defaults)).toThrow(TypeError);
    expect(tryNormalizeUrl('ftp://a.example/x', defaults)).toBeNull();
    expect(tryNormalizeUrl('not a url', defaults)).toBeNull();
  });
});

describe('normalizeUrl options', () => {
  it('can keep case and trailing slashes', () => {
    const options = normalizeOptions({ lowercase: false, trailingSlash: 'keep' });
    expect(normalizeUrl('https://a.example/Docs/Intro/', options)).toBe(
      'https://a.example/Docs/Intro/',
    );
    expect(normalizeUrl('https://a.example/Docs/Intro', options)).toBe(
      'https://a.example/Docs/Intro',
    );
  });

  it('treats a removed index file as a directory when keeping slashes', () => {
    const options = normalizeOptions({ trailingSlash: 'keep' });
    expect(normalizeUrl('https://a.example/company/index.html', options)).toBe(
      'https://a.example/company/',
    );
  });

  it('adds trailing slashes except to paths that look like files', () => {
    const options = normalizeOptions({ trailingSlash: 'add' });
    expect(normalizeUrl('https://a.example/docs/intro', options)).toBe(
      'https://a.example/docs/intro/',
    );
    expect(normalizeUrl('https://a.example/files/sheet.pdf', options)).toBe(
      'https://a.example/files/sheet.pdf',
    );
    expect(normalizeUrl('https://a.example', options)).toBe('https://a.example/');
  });

  it('can leave index files and repeated slashes alone', () => {
    const options = normalizeOptions({
      indexFiles: [],
      collapseSlashes: false,
      trailingSlash: 'keep',
    });
    expect(normalizeUrl('https://a.example/a//index.html', options)).toBe(
      'https://a.example/a//index.html',
    );
  });

  it('keeps only allowlisted query parameters when an allowlist is set', () => {
    const options = normalizeOptions({ query: { allow: ['page', 'filter_*'] } });
    expect(
      normalizeUrl('https://a.example/blog?page=2&filter_tag=x&ref=nav&utm_source=x', options),
    ).toBe('https://a.example/blog?filter_tag=x&page=2');
  });

  it('can keep query order', () => {
    const options = normalizeOptions({ query: { sort: false } });
    expect(normalizeUrl('https://a.example/?b=1&a=2', options)).toBe('https://a.example/?b=1&a=2');
  });

  it('rewrites locale prefixes on segment boundaries', () => {
    const options = normalizeOptions({ localePrefixes: { '/de/': '/de-de/', '/en/': '/' } });
    expect(normalizeUrl('https://a.example/de/produkte/edge', options)).toBe(
      'https://a.example/de-de/produkte/edge',
    );
    expect(normalizeUrl('https://a.example/DE', options)).toBe('https://a.example/de-de');
    expect(normalizeUrl('https://a.example/en/pricing', options)).toBe('https://a.example/pricing');
    expect(normalizeUrl('https://a.example/design/', options)).toBe('https://a.example/design');
  });

  it('keeps rewriting while a prefix removal exposes another prefix', () => {
    const options = normalizeOptions({
      localePrefixes: { '/en/': '/', '/gb/': '/', '/de/': '/de-de/' },
    });
    expect(normalizeUrl('https://a.example/en/en/x', options)).toBe('https://a.example/x');
    expect(normalizeUrl('https://a.example/gb/de/x', options)).toBe('https://a.example/de-de/x');
  });

  it('uses the longest matching locale prefix', () => {
    const options = normalizeOptions({ localePrefixes: { '/en/': '/', '/en/gb/': '/en-gb/' } });
    expect(normalizeUrl('https://a.example/en/gb/pricing', options)).toBe(
      'https://a.example/en-gb/pricing',
    );
  });

  it('forces a protocol and rewrites host aliases', () => {
    const options = normalizeOptions({
      protocol: 'https',
      hostAliases: { 'acme-cloud.example': 'www.acme-cloud.example' },
    });
    expect(normalizeUrl('http://acme-cloud.example/a', options)).toBe(
      'https://www.acme-cloud.example/a',
    );
    expect(normalizeUrl('http://www.acme-cloud.example:443/a', options)).toBe(
      'https://www.acme-cloud.example/a',
    );
    expect(normalizeUrl('http://acme-cloud.example:8080/a', options)).toBe(
      'https://www.acme-cloud.example:8080/a',
    );
  });
});

describe('removeDotSegments', () => {
  it.each([
    ['/a/b/../c/./d', '/a/c/d'],
    ['/a/b/..', '/a/'],
    ['/a/.', '/a/'],
    ['/..', '/'],
    ['/x/.a/.', '/x/.a/'],
    ['//.a/./b', '//.a/b'],
    ['/.well-known/x', '/.well-known/x'],
    ['/...', '/...'],
  ])('%s -> %s', (input, expected) => {
    expect(removeDotSegments(input)).toBe(expected);
  });
});

describe('helpers', () => {
  it('toPathKey drops the origin', () => {
    expect(toPathKey('https://a.example/Blog/?utm_source=x&page=2#top', defaults)).toBe(
      '/blog?page=2',
    );
  });

  it('withoutFragment only removes the fragment', () => {
    expect(withoutFragment('https://a.example/A/?utm_source=x#top')).toBe(
      'https://a.example/A/?utm_source=x',
    );
  });
});
