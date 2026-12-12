import { csvRow } from '../output/csv.ts';
import type { ExportFormat } from './formats.ts';
import type { Redirect } from './redirects.ts';

/**
 * Next.js `redirects()` and the `redirects` array of vercel.json share one
 * route shape: path-to-regexp sources that match the path only, with query
 * parameters matched through `has`.
 * https://nextjs.org/docs/app/api-reference/config/next-config-js/redirects
 * https://vercel.com/docs/project-configuration/vercel-json#redirects
 */
interface HasQuery {
  readonly type: 'query';
  readonly key: string;
  readonly value?: string | { readonly eq: string };
}

interface Route {
  readonly source: string;
  readonly destination: string;
  readonly permanent?: boolean;
  readonly statusCode?: 301 | 302;
  readonly has?: readonly HasQuery[];
}

interface Plan<T> {
  readonly entries: readonly T[];
  readonly warnings: readonly string[];
  readonly notes: readonly string[];
}

/** Characters with a meaning in path-to-regexp sources. */
const PATTERN_CHARS = /[\\(){}:*+?]/g;
const REGEX_CHARS = /[\\^$.*+?()[\]{}|/]/g;

/** Above this many routes Next.js warns about routing performance. */
export const NEXT_ROUTE_WARNING = 1000;
/** Routes per deployment on Vercel; redirects from next.config count too. */
export const VERCEL_ROUTE_LIMIT = 2048;
/** Longest `source` or `destination` vercel.json accepts. */
export const VERCEL_VALUE_LIMIT = 4096;
/** Bulk redirects included per project on the Pro plan. */
export const VERCEL_BULK_INCLUDED = 1000;
/** Most bulk redirects one project can have. */
export const VERCEL_BULK_LIMIT = 1_000_000;
/** Longest bulk redirect `source` or `destination`. */
export const VERCEL_BULK_VALUE_LIMIT = 2048;

function splitQuery(from: string): { path: string; query: string } {
  const index = from.indexOf('?');
  return index === -1
    ? { path: from, query: '' }
    : { path: from.slice(0, index), query: from.slice(index + 1) };
}

function pathOf(target: string): string {
  return target.startsWith('/') ? splitQuery(target).path : new URL(target).pathname;
}

function count(value: number, word: string): string {
  return `${value.toLocaleString('en-US')} ${word}${value === 1 ? '' : 's'}`;
}

function withoutSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

function statusFields(status: Redirect['status']): Pick<Route, 'permanent' | 'statusCode'> {
  if (status === 308) return { permanent: true };
  if (status === 307) return { permanent: false };
  return { statusCode: status };
}

function planRoutes(redirects: readonly Redirect[], host: 'next' | 'vercel'): Plan<Route> {
  const warnings: string[] = [];
  let slashOnly = 0;
  let caseDuplicates = 0;
  const withHas: Route[] = [];
  const plain: Route[] = [];
  const seen = new Map<string, Redirect>();
  for (const redirect of redirects) {
    const { path, query } = splitQuery(redirect.from);
    const params = [...new URLSearchParams(query)];
    const keys = new Set(params.map(([key]) => key));
    if (keys.size < params.length) {
      warnings.push(
        `${redirect.from} repeats a query parameter, which has conditions cannot match; left out`,
      );
      continue;
    }
    if (
      query === '' &&
      redirect.to.startsWith('/') &&
      withoutSlash(path) === withoutSlash(pathOf(redirect.to))
    ) {
      slashOnly += 1;
      continue;
    }
    if (host === 'next') {
      // Next.js matches sources without regard to case.
      if (path.toLowerCase() === pathOf(redirect.to).toLowerCase() && query === '') {
        warnings.push(
          `${redirect.from} differs from ${redirect.to} only in case, and Next.js matches ` +
            'without case, so the redirect would loop; left out (use middleware for it)',
        );
        continue;
      }
      const key = `${path.toLowerCase()}?${query}`;
      const earlier = seen.get(key);
      if (earlier !== undefined) {
        if (earlier.to === redirect.to) {
          caseDuplicates += 1;
        } else {
          warnings.push(
            `${redirect.from} matches the same URLs as ${earlier.from} in Next.js, which ` +
              `ignores case, so it will go to ${earlier.to}, not ${redirect.to}; left out`,
          );
        }
        continue;
      }
      seen.set(key, redirect);
    }
    const route: Route = {
      source: path.replace(PATTERN_CHARS, '\\$&'),
      destination: redirect.to,
      ...statusFields(redirect.status),
      ...(params.length > 0 && {
        has: params.map(([key, value]): HasQuery => {
          if (value === '') return { type: 'query', key };
          return {
            type: 'query',
            key,
            // Next.js reads a string value as a regular expression; vercel.json
            // also takes an exact `eq` match.
            value: host === 'next' ? value.replace(REGEX_CHARS, '\\$&') : { eq: value },
          };
        }),
      }),
    };
    if (host === 'vercel') {
      if (
        route.source.length > VERCEL_VALUE_LIMIT ||
        route.destination.length > VERCEL_VALUE_LIMIT
      ) {
        warnings.push(
          `${redirect.from}: vercel.json allows at most ${VERCEL_VALUE_LIMIT.toLocaleString('en-US')} ` +
            'characters in source and destination; left out',
        );
        continue;
      }
    }
    // A route without `has` also matches the URL with any query, so routes
    // that need a query go first.
    (route.has ? withHas : plain).push(route);
  }
  const config = host === 'next' ? 'next.config' : 'vercel.json';
  const notes: string[] = [];
  if (slashOnly > 0) {
    notes.push(
      `Left out ${count(slashOnly, 'redirect')} that only add or remove a trailing slash; ` +
        `set trailingSlash in ${config} instead, since such rules can loop.`,
    );
  }
  if (caseDuplicates > 0) {
    notes.push(
      `Left out ${count(caseDuplicates, 'redirect')} whose source differs from an earlier one ` +
        'only in case; Next.js matches without case, so the earlier one covers them.',
    );
  }
  return { entries: [...withHas, ...plain], warnings, notes };
}

function routeLines(routes: readonly Route[]): string {
  return routes.map((route) => `  ${JSON.stringify(route)},\n`).join('');
}

export const nextFormat: ExportFormat = {
  name: 'next',
  description: 'module for redirects() in next.config',
  render: (redirects) => {
    const { entries } = planRoutes(redirects, 'next');
    return (
      '// Redirects generated by redirect-mapper. In next.config:\n' +
      "//   import redirects from './redirects.mjs';\n" +
      '//   const nextConfig = { redirects: async () => redirects };\n' +
      `export default [\n${routeLines(entries)}];\n`
    );
  },
  check: (redirects) => {
    const { entries, warnings, notes } = planRoutes(redirects, 'next');
    const count = entries.length.toLocaleString('en-US');
    return {
      omitted: redirects.length - entries.length,
      notes,
      warnings: [
        ...warnings,
        ...(entries.length > NEXT_ROUTE_WARNING
          ? [
              `${count} redirects: Next.js warns about routing performance above ` +
                `${NEXT_ROUTE_WARNING.toLocaleString('en-US')} headers, redirects and rewrites, ` +
                `and Vercel allows ${VERCEL_ROUTE_LIMIT.toLocaleString('en-US')} routes per ` +
                'deployment. Consider --format vercel-bulk or middleware with a lookup table.',
            ]
          : []),
      ],
    };
  },
};

export const vercelFormat: ExportFormat = {
  name: 'vercel',
  description: 'vercel.json with a redirects array',
  render: (redirects) => {
    const { entries } = planRoutes(redirects, 'vercel');
    const lines = entries.map((route) => `    ${JSON.stringify(route)}`);
    return entries.length === 0
      ? '{\n  "redirects": []\n}\n'
      : `{\n  "redirects": [\n${lines.join(',\n')}\n  ]\n}\n`;
  },
  check: (redirects) => {
    const { entries, warnings, notes } = planRoutes(redirects, 'vercel');
    return {
      omitted: redirects.length - entries.length,
      notes,
      warnings: [
        ...warnings,
        ...(entries.length > VERCEL_ROUTE_LIMIT
          ? [
              `${entries.length.toLocaleString('en-US')} redirects: vercel.json allows at most ` +
                `${VERCEL_ROUTE_LIMIT.toLocaleString('en-US')} routes per deployment. ` +
                'Use --format vercel-bulk.',
            ]
          : []),
      ],
    };
  },
};

/**
 * Vercel bulk redirects: a CSV file named by `bulkRedirectsPath` in
 * vercel.json. Sources match exactly and ignore the query string.
 * https://vercel.com/docs/routing/redirects/bulk-redirects
 */
function planBulk(redirects: readonly Redirect[]): Plan<Redirect> {
  const warnings: string[] = [];
  const entries: Redirect[] = [];
  for (const redirect of redirects) {
    if (redirect.from.includes('?')) {
      warnings.push(`${redirect.from}: bulk redirects ignore the query string; left out`);
    } else if (
      redirect.from.length > VERCEL_BULK_VALUE_LIMIT ||
      redirect.to.length > VERCEL_BULK_VALUE_LIMIT
    ) {
      warnings.push(
        `${redirect.from}: bulk redirects allow at most ` +
          `${VERCEL_BULK_VALUE_LIMIT.toLocaleString('en-US')} characters in source and ` +
          'destination; left out',
      );
    } else {
      entries.push(redirect);
    }
  }
  return { entries, warnings, notes: [] };
}

export const vercelBulkFormat: ExportFormat = {
  name: 'vercel-bulk',
  description: 'CSV for Vercel bulk redirects (bulkRedirectsPath)',
  render: (redirects) =>
    csvRow(['source', 'destination', 'statusCode', 'caseSensitive', 'preserveQueryParams'], {
      escapeFormulas: false,
    }) +
    planBulk(redirects)
      .entries.map((redirect) =>
        csvRow([redirect.from, redirect.to, redirect.status, true, true], {
          escapeFormulas: false,
        }),
      )
      .join(''),
  check: (redirects) => {
    const { entries, warnings, notes } = planBulk(redirects);
    const count = entries.length.toLocaleString('en-US');
    if (entries.length > VERCEL_BULK_LIMIT) {
      return {
        omitted: redirects.length - entries.length,
        notes,
        warnings: [
          ...warnings,
          `${count} redirects: Vercel allows at most ` +
            `${VERCEL_BULK_LIMIT.toLocaleString('en-US')} bulk redirects per project.`,
        ],
      };
    }
    if (entries.length > VERCEL_BULK_INCLUDED) {
      return {
        omitted: redirects.length - entries.length,
        warnings,
        notes: [
          `${count} redirects: the Pro plan includes ` +
            `${VERCEL_BULK_INCLUDED.toLocaleString('en-US')} bulk redirects per project; ` +
            'more are billed as extra capacity.',
        ],
      };
    }
    return { warnings, notes, omitted: redirects.length - entries.length };
  },
};
