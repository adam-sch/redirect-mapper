import { beforeAll, describe, expect, it } from 'vitest';
import type { RedirectRule } from '../../fixtures/acme-cloud/redirects.ts';
import { createLogger } from '../../src/io.ts';
import type { VerifyCase } from '../../src/verify/cases.ts';
import { runVerify } from '../../src/verify/run.ts';
import type { VerifyResult } from '../../src/verify/check.ts';
import { testConfig, useFixtureServer } from '../helpers/fixture.ts';

// Redirects installed on the new fixture site, right and wrong on purpose.
const rules = new Map<string, RedirectRule>([
  ['/good', { status: 301, location: '/pricing' }],
  ['/permanent-308', { status: 308, location: '/pricing' }],
  ['/temporary', { status: 302, location: '/pricing' }],
  ['/chain', { status: 301, location: '/chain-step' }],
  ['/chain-step', { status: 301, location: '/pricing' }],
  ['/loop-a', { status: 301, location: '/loop-b' }],
  ['/loop-b', { status: 301, location: '/loop-a' }],
  ['/wrong', { status: 301, location: '/about' }],
  ['/home', { status: 301, location: '/' }],
  ['/broken-target', { status: 301, location: '/no-such-page' }],
  ['/slash', { status: 301, location: '/pricing/' }],
  ['/upper', { status: 301, location: '/Pricing' }],
  ['/elsewhere', { status: 301, location: 'https://elsewhere.acme.example/pricing' }],
  ['/drops-query', { status: 301, location: '/pricing?' }],
  ['/no-location', { status: 301, location: 'http://[bad' }],
  ['/external', { status: 301, location: 'https://community.acme.example/forum' }],
]);

const server = useFixtureServer({ site: 'new', scale: 'small', redirects: rules });

beforeAll(() => {
  // Same host and port, but https: a protocol mismatch.
  rules.set('/https', {
    status: 301,
    location: `${server().origin.replace('http:', 'https:')}/pricing`,
  });
});

function redirect(source: string, target: string, status = 301): VerifyCase {
  return { source, expect: 'redirect', target, status };
}

async function verify(cases: VerifyCase[], probeQuery: string | null = null) {
  const { results, summary } = await runVerify({
    cases,
    base: server().origin,
    origin: null,
    headers: { 'x-preview-token': 'secret' },
    probeQuery,
    config: testConfig(),
    logger: createLogger(process.stderr, 'quiet'),
  });
  return { results, summary };
}

function brief(result: VerifyResult): [string, string, readonly string[]] {
  return [result.source, result.result, result.findings];
}

describe('verify', () => {
  it('passes redirects that land on the expected page in one permanent hop', async () => {
    const { results } = await verify([
      redirect('/good', '/pricing'),
      redirect('/permanent-308', '/pricing', 301),
      redirect('/external', 'https://community.acme.example/forum'),
      { source: '/pricing', expect: 'page', target: null, status: null },
    ]);
    expect(results.map(brief)).toEqual([
      ['/good', 'pass', []],
      ['/permanent-308', 'pass', []],
      ['/external', 'pass', []],
      ['/pricing', 'pass', []],
    ]);
    expect(results[2]?.finalStatus).toBeNull();
  });

  it('names what is wrong', async () => {
    const { results, summary } = await verify([
      redirect('/temporary', '/pricing'),
      redirect('/chain', '/pricing'),
      redirect('/loop-a', '/pricing'),
      redirect('/wrong', '/pricing'),
      redirect('/home', '/pricing'),
      redirect('/broken-target', '/no-such-page'),
      redirect('/slash', '/pricing'),
      redirect('/upper', '/pricing'),
      redirect('/elsewhere', '/pricing'),
      redirect('/https', '/pricing'),
      redirect('/drops-query?utm_source=mail', '/pricing'),
      redirect('/no-location', '/pricing'),
      redirect('/never-installed', '/pricing'),
      redirect('/good', '/'),
      { source: '/gone-page', expect: 'page', target: null, status: null },
    ]);
    expect(results.map(brief)).toEqual([
      ['/temporary', 'error', ['temporary']],
      ['/chain', 'warning', ['chain']],
      ['/loop-a', 'error', ['loop']],
      ['/wrong', 'error', ['wrong_target']],
      ['/home', 'error', ['homepage']],
      ['/broken-target', 'error', ['target_error']],
      // The new site removes trailing slashes with a 308, so this is also a chain.
      ['/slash', 'warning', ['chain']],
      ['/upper', 'error', ['target_error', 'case']],
      ['/elsewhere', 'error', ['host_mismatch']],
      ['/https', 'error', ['protocol_mismatch']],
      ['/drops-query?utm_source=mail', 'warning', ['query_dropped']],
      ['/no-location', 'error', ['invalid_redirect']],
      ['/never-installed', 'error', ['no_redirect', 'target_error']],
      ['/good', 'error', ['wrong_target', 'home_target']],
      ['/gone-page', 'error', ['target_error']],
    ]);
    expect(results[0]?.note).toBe('first hop is 302');
    expect(results[2]?.note).toMatch(/^loops back to .*\/loop-a$/);
    expect(results[10]?.note).toBe('dropped utm_source');
    expect(results[12]?.note).toBe('answered 404 without redirecting');
    expect(summary).toMatchObject({ total: 15, pass: 0, warning: 3, error: 12 });
  });

  it('reports a trailing slash that differs at the end', async () => {
    const { results } = await verify([redirect('/good', '/pricing/')]);
    expect(results.map(brief)).toEqual([['/good', 'warning', ['trailing_slash']]]);
  });

  it('checks that a probe parameter survives, and sends extra headers', async () => {
    const { results } = await verify(
      [redirect('/good', '/pricing'), redirect('/drops-query', '/pricing')],
      'redirect_mapper_probe=1',
    );
    expect(results.map(brief)).toEqual([
      ['/good', 'pass', []],
      ['/drops-query', 'warning', ['query_dropped']],
    ]);
    expect(results[0]?.finalUrl).toBe(`${server().origin}/pricing?redirect_mapper_probe=1`);
    const request = server().requests.find((entry) => entry.url.startsWith('/good?'));
    expect(request?.headers['x-preview-token']).toBe('secret');
  });
});
