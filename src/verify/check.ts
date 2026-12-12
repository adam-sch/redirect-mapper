import { FetchError } from '../http/client.ts';
import type { HttpClient } from '../http/client.ts';
import type { VerifyCase } from './cases.ts';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const PERMANENT_STATUSES = new Set([301, 308]);

/**
 * What can be wrong with one URL. Errors break the redirect: a visitor or a
 * search engine does not end up on the intended page with a permanent
 * redirect. Warnings work, but cost a hop, a parameter or some certainty.
 */
export const FINDINGS = {
  no_redirect: { severity: 'error', label: 'no redirect' },
  wrong_target: { severity: 'error', label: 'redirects to the wrong page' },
  homepage: { severity: 'error', label: 'redirects to the home page' },
  target_error: { severity: 'error', label: 'ends in a 4xx or 5xx response' },
  temporary: { severity: 'error', label: 'temporary redirect where a permanent one was expected' },
  loop: { severity: 'error', label: 'redirect loop' },
  too_many_redirects: { severity: 'error', label: 'too many redirects' },
  invalid_redirect: { severity: 'error', label: 'redirect without a valid Location' },
  host_mismatch: { severity: 'error', label: 'redirects to another host' },
  protocol_mismatch: { severity: 'error', label: 'redirects to another protocol' },
  request_failed: { severity: 'error', label: 'request failed' },
  chain: { severity: 'warning', label: 'more than one hop' },
  trailing_slash: { severity: 'warning', label: 'trailing slash differs' },
  case: { severity: 'warning', label: 'case differs' },
  query_dropped: { severity: 'warning', label: 'query string dropped' },
  home_target: { severity: 'warning', label: 'mapped to the home page' },
} as const satisfies Record<string, { severity: 'error' | 'warning'; label: string }>;

export type FindingCode = keyof typeof FINDINGS;
export type VerifyResultKind = 'pass' | 'warning' | 'error';

export interface VerifyHop {
  readonly url: string;
  readonly status: number;
  readonly location: string | null;
}

export interface VerifyResult {
  readonly source: string;
  /** The URL requested. */
  readonly url: string;
  readonly expect: VerifyCase['expect'];
  /** Where the URL should end up, as an absolute URL. */
  readonly expected: string;
  readonly expectedStatus: number | null;
  readonly hops: readonly VerifyHop[];
  /** Last URL reached. For a redirect off the site, its target, which is not requested. */
  readonly finalUrl: string | null;
  /** Status of the last URL, or null when it was not requested. */
  readonly finalStatus: number | null;
  readonly findings: readonly FindingCode[];
  readonly result: VerifyResultKind;
  readonly note: string;
}

export interface CheckContext {
  readonly client: HttpClient;
  /** Origin of the site under test. */
  readonly base: string;
  /** Production origin, treated as the same site when redirects use it. */
  readonly origin: string | null;
  readonly maxRedirects: number;
  readonly headers: Readonly<Record<string, string>>;
  /** Query parameter added to URLs without one, to check that it is passed on. */
  readonly probeQuery: string | null;
}

function withoutSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

function resolve(location: string | null, base: string): string | null {
  if (location === null) return null;
  try {
    return new URL(location, base).href;
  } catch {
    return null;
  }
}

function comparePaths(actual: string, expected: string, findings: Set<FindingCode>): boolean {
  if (actual === expected) return true;
  const sameSlash = withoutSlash(actual) === withoutSlash(expected);
  const sameCase = actual.toLowerCase() === expected.toLowerCase();
  const sameBoth = withoutSlash(actual).toLowerCase() === withoutSlash(expected).toLowerCase();
  if (sameSlash) findings.add('trailing_slash');
  else if (sameCase) findings.add('case');
  else if (sameBoth) {
    findings.add('trailing_slash');
    findings.add('case');
  } else {
    return false;
  }
  return true;
}

/** Requests one URL, follows its redirects on the site under test, and compares. */
export async function checkCase(context: CheckContext, item: VerifyCase): Promise<VerifyResult> {
  const sameSite = new Set([context.base, ...(context.origin === null ? [] : [context.origin])]);
  const probe =
    context.probeQuery !== null && !item.source.includes('?') ? `?${context.probeQuery}` : '';
  const url = new URL(`${item.source}${probe}`, context.base).href;
  const expected =
    item.target === null
      ? new URL(item.source, context.base).href
      : new URL(item.target, context.base).href;

  const findings = new Set<FindingCode>();
  const notes: string[] = [];
  const hops: VerifyHop[] = [];
  let finalUrl: string;
  let finalStatus: number | null = null;
  const visited = new Set([url]);

  let current = url;
  for (;;) {
    let status: number;
    let location: string | null;
    try {
      const response = await context.client.request(
        current,
        async ({ response: res }) => {
          await res.body?.cancel();
          return res.headers.get('location');
        },
        { headers: context.headers },
      );
      status = response.status;
      location = response.value;
    } catch (error) {
      if (!(error instanceof FetchError)) throw error;
      findings.add('request_failed');
      notes.push(error.message);
      finalUrl = current;
      break;
    }
    if (!REDIRECT_STATUSES.has(status)) {
      finalUrl = current;
      finalStatus = status;
      break;
    }
    const target = resolve(location, current);
    hops.push({ url: current, status, location: target });
    if (target === null) {
      findings.add('invalid_redirect');
      finalUrl = current;
      finalStatus = status;
      break;
    }
    if (visited.has(target)) {
      findings.add('loop');
      notes.push(`loops back to ${target}`);
      finalUrl = target;
      break;
    }
    if (hops.length > context.maxRedirects) {
      findings.add('too_many_redirects');
      finalUrl = target;
      break;
    }
    visited.add(target);
    finalUrl = target;
    // Follow redirects on the site under test only.
    if (new URL(target).origin !== context.base) break;
    current = target;
  }

  const broken = findings.size > 0;
  const firstHop = hops[0];
  if (!broken) {
    if (item.expect === 'redirect' && firstHop === undefined) {
      findings.add('no_redirect');
      notes.push(`answered ${String(finalStatus)} without redirecting`);
    }
    if (
      firstHop !== undefined &&
      item.status !== null &&
      PERMANENT_STATUSES.has(item.status) &&
      !PERMANENT_STATUSES.has(firstHop.status)
    ) {
      findings.add('temporary');
      notes.push(`first hop is ${String(firstHop.status)}`);
    }
    if (hops.length > 1) findings.add('chain');

    const want = new URL(expected);
    if (!findings.has('no_redirect')) {
      const actual = new URL(finalUrl);
      const wantSameSite = sameSite.has(want.origin);
      const actualSameSite = sameSite.has(actual.origin);
      let placeOk = true;
      if (wantSameSite !== actualSameSite || (!wantSameSite && actual.origin !== want.origin)) {
        placeOk = false;
        findings.add(actual.host === want.host ? 'protocol_mismatch' : 'host_mismatch');
        notes.push(`ends at ${finalUrl}`);
      }
      if (placeOk && !comparePaths(actual.pathname, want.pathname, findings)) {
        const isHome = actual.pathname === '/' && want.pathname !== '/';
        findings.add(isHome ? 'homepage' : 'wrong_target');
        notes.push(`ends at ${actual.pathname}${actual.search}`);
      }

      // Parameters of the request should arrive, unless the target sets its own query.
      if (want.search === '' && firstHop !== undefined) {
        const requested = new URL(url).searchParams;
        const dropped = [...requested.keys()].filter((key) => !actual.searchParams.has(key));
        if (dropped.length > 0) {
          findings.add('query_dropped');
          notes.push(`dropped ${dropped.join(', ')}`);
        }
      }
    }
    if (finalStatus !== null && (finalStatus < 200 || finalStatus >= 300)) {
      findings.add('target_error');
      if (!findings.has('no_redirect')) notes.push(`final status ${String(finalStatus)}`);
    }
    if (item.expect === 'redirect' && want.pathname === '/' && new URL(url).pathname !== '/') {
      findings.add('home_target');
    }
  }

  const codes = (Object.keys(FINDINGS) as FindingCode[]).filter((code) => findings.has(code));
  const result: VerifyResultKind = codes.some((code) => FINDINGS[code].severity === 'error')
    ? 'error'
    : codes.length > 0
      ? 'warning'
      : 'pass';
  return {
    source: item.source,
    url,
    expect: item.expect,
    expected,
    expectedStatus: item.status,
    hops,
    finalUrl,
    finalStatus,
    findings: codes,
    result,
    note: notes.join('; '),
  };
}
