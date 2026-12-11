import { z } from 'zod';
import { ruleProblems } from '../map/rules.ts';
import { prepareConfigSegments } from '../url/path.ts';
import { DEFAULT_USER_AGENT } from '../version.ts';
import { DEFAULT_INDEX_FILES, DEFAULT_TRACKING_PARAMS } from './defaults.ts';

const httpSchema = z
  .strictObject({
    userAgent: z
      .string()
      .trim()
      .min(1)
      .default(DEFAULT_USER_AGENT)
      .describe(
        'User-Agent header sent with every request. The product token is used for robots.txt.',
      ),
    concurrency: z
      .int()
      .min(1)
      .max(64)
      .default(4)
      .describe('Maximum number of requests in flight at once.'),
    delayMs: z
      .int()
      .min(0)
      .max(60_000)
      .default(250)
      .describe('Minimum time between the start of two requests to the same host.'),
    timeoutMs: z
      .int()
      .min(100)
      .max(300_000)
      .default(15_000)
      .describe('Timeout for one request, including reading the body.'),
    retries: z
      .int()
      .min(0)
      .max(10)
      .default(2)
      .describe('Retries after a network error, timeout, 429 or 5xx response.'),
    retryBaseDelayMs: z
      .int()
      .min(0)
      .max(60_000)
      .default(500)
      .describe('Base delay for exponential backoff between retries. Retry-After is honored.'),
    maxRedirects: z
      .int()
      .min(0)
      .max(50)
      .default(10)
      .describe('Redirect hops to follow before giving up.'),
    maxBodyBytes: z
      .int()
      .min(1024)
      .max(512 * 1024 * 1024)
      .default(5 * 1024 * 1024)
      .describe('Largest response body read for HTML pages. Longer bodies are truncated.'),
  })
  .describe('How requests are made. These settings keep the tool polite to servers.');

const normalizeSchema = z
  .strictObject({
    lowercase: z.boolean().default(true).describe('Lowercase the path (outside percent-escapes).'),
    trailingSlash: z
      .enum(['strip', 'add', 'keep'])
      .default('strip')
      .describe(
        'Remove or add a trailing slash, or keep it as found. "add" skips paths that look like files.',
      ),
    indexFiles: z
      .array(
        z
          .string()
          .min(1)
          .regex(/^[^/]+$/, 'must be a file name without slashes'),
      )
      .default([...DEFAULT_INDEX_FILES])
      .describe('File names removed from the end of a path, such as index.html.'),
    collapseSlashes: z
      .boolean()
      .default(true)
      .describe('Collapse repeated slashes (//) in the path.'),
    query: z
      .strictObject({
        allow: z
          .array(z.string().min(1))
          .nullable()
          .default(null)
          .describe('When set, keep only these query parameters. "*" is a wildcard.'),
        drop: z
          .array(z.string().min(1))
          .default([...DEFAULT_TRACKING_PARAMS])
          .describe('Query parameters to remove when "allow" is not set. "*" is a wildcard.'),
        sort: z.boolean().default(true).describe('Sort query parameters by name.'),
      })
      .prefault({}),
    localePrefixes: z
      .record(z.string().min(1), z.string().min(1))
      .default({})
      .describe('Locale prefix rewrites, for example {"/de/": "/de-de/"}.'),
    protocol: z
      .enum(['keep', 'https', 'http'])
      .default('keep')
      .describe('Force one protocol in normalized URLs.'),
    hostAliases: z
      .record(z.string().min(1), z.string().min(1))
      .default({})
      .describe(
        'Hosts rewritten to a canonical host, for example {"acme.example": "www.acme.example"}.',
      ),
  })
  .superRefine((value, ctx) => {
    checkLocalePrefixes(value, ctx);
    checkHostAliases(value, ctx);
  })
  .describe('Rules for turning URLs into comparison keys. The original URL is always kept too.');

function checkLocalePrefixes(
  value: { lowercase: boolean; indexFiles: string[]; localePrefixes: Record<string, string> },
  ctx: z.RefinementCtx,
): void {
  const indexFiles = new Set(value.indexFiles.map((name) => name.toLowerCase()));
  const entries = Object.entries(value.localePrefixes).map(([from, to]) => ({
    from,
    to,
    fromSegments: prepareConfigSegments(from, value.lowercase),
    toSegments: prepareConfigSegments(to, value.lowercase),
  }));
  for (const entry of entries) {
    const path = ['localePrefixes', entry.from];
    if (entry.fromSegments.length === 0) {
      ctx.addIssue({ code: 'custom', path, message: 'source prefix cannot be the root path' });
    }
    if (entry.toSegments.some((segment) => indexFiles.has(segment.toLowerCase()))) {
      ctx.addIssue({ code: 'custom', path, message: 'target prefix cannot contain an index file' });
    }
    // A non-empty target must not overlap any source, or the rewritten path
    // could be rewritten again. (Empty targets strip a prefix and are fine:
    // rewrites repeat until none applies, and each one shortens the path.)
    if (entry.toSegments.length === 0) continue;
    for (const other of entries) {
      if (other.fromSegments.length === 0) continue;
      if (isSegmentPrefix(other.fromSegments, entry.toSegments)) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `target "${entry.to}" starts with source "${other.from}", so the rewrite would apply again`,
        });
      } else if (isSegmentPrefix(entry.toSegments, other.fromSegments)) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `source "${other.from}" starts with target "${entry.to}", so the rewrite could apply again`,
        });
      }
    }
  }
}

function isSegmentPrefix(prefix: readonly string[], segments: readonly string[]): boolean {
  return (
    prefix.length <= segments.length &&
    prefix.every((segment, index) => segments[index] === segment)
  );
}

function parseHost(value: string): URL | null {
  try {
    const url = new URL(`http://${value}`);
    return url.pathname === '/' && url.search === '' && url.hash === '' ? url : null;
  } catch {
    return null;
  }
}

function checkHostAliases(
  value: { hostAliases: Record<string, string> },
  ctx: z.RefinementCtx,
): void {
  const aliases = new Set<string>();
  for (const [alias, target] of Object.entries(value.hostAliases)) {
    const aliasUrl = parseHost(alias);
    const targetUrl = parseHost(target);
    if (!aliasUrl)
      ctx.addIssue({ code: 'custom', path: ['hostAliases', alias], message: 'not a valid host' });
    if (!targetUrl)
      ctx.addIssue({
        code: 'custom',
        path: ['hostAliases', alias],
        message: `"${target}" is not a valid host`,
      });
    if (aliasUrl) aliases.add(aliasUrl.host);
  }
  for (const [alias, target] of Object.entries(value.hostAliases)) {
    const targetUrl = parseHost(target);
    if (targetUrl && (aliases.has(targetUrl.host) || aliases.has(targetUrl.hostname))) {
      ctx.addIssue({
        code: 'custom',
        path: ['hostAliases', alias],
        message: `target "${target}" is itself an alias`,
      });
    }
  }
}

const regexString = z.string().refine(
  (value) => {
    try {
      new RegExp(value);
      return true;
    } catch {
      return false;
    }
  },
  { error: 'must be a valid regular expression' },
);

const inventorySchema = z
  .strictObject({
    crawlDepth: z
      .int()
      .min(0)
      .max(50)
      .default(0)
      .describe('How many links deep to follow internal links. 0 only reads the inputs.'),
    allowedHosts: z
      .array(z.string().min(1))
      .default([])
      .describe('Extra hosts treated as part of the site (the hosts of the inputs always are).'),
    include: z
      .array(regexString)
      .default([])
      .describe(
        'When set, only URLs whose path and query match one of these regular expressions are kept.',
      ),
    exclude: z
      .array(regexString)
      .default([])
      .describe('URLs whose path and query match one of these regular expressions are skipped.'),
    maxUrls: z
      .int()
      .min(1)
      .max(10_000_000)
      .default(100_000)
      .describe('Stop adding URLs after this many.'),
    robots: z
      .enum(['respect', 'ignore'])
      .default('respect')
      .describe(
        'Respect robots.txt. Use "ignore" only for sites you control, such as a locked preview.',
      ),
    respectCrawlDelay: z
      .boolean()
      .default(true)
      .describe('Slow down to the Crawl-delay in robots.txt when it is longer than http.delayMs.'),
  })
  .describe('Settings for the inventory command.');

const mapSchema = z
  .strictObject({
    reviewThreshold: z
      .number()
      .min(0)
      .max(1)
      .default(0.8)
      .describe('Mappings with a confidence below this are flagged for a person to review.'),
    fallbackToHome: z
      .boolean()
      .default(false)
      .describe(
        'Suggest the home page as a fallback when no parent section maps. Off by default: a redirect to the home page usually reads as a soft 404.',
      ),
    titleMinSimilarity: z
      .number()
      .min(0)
      .max(1)
      .default(0.8)
      .describe(
        'Lowest similarity (0 to 1) between titles or H1s that counts as a title match. Confidence is the similarity times 0.85.',
      ),
    rules: z
      .array(
        z
          .strictObject({
            from: z
              .string()
              .min(1)
              .describe('Old path pattern. :name matches one segment, :name* the rest.'),
            to: z.string().min(1).describe('New path, using the parameters of "from".'),
          })
          .superRefine((rule, ctx) => {
            for (const message of ruleProblems(rule)) ctx.addIssue({ code: 'custom', message });
          }),
      )
      .default([])
      .describe(
        'Path-segment rewrite rules, tried in order, for example {"from": "/blog/:year/:month/:slug", "to": "/resources/blog/:slug"}. A rule only maps a URL when its result exists on the new site.',
      ),
  })
  .describe('Settings for the map command.');

export const configSchema = z
  .strictObject({
    $schema: z.string().optional().describe('Path or URL of the JSON Schema, for editor support.'),
    http: httpSchema.prefault({}),
    inventory: inventorySchema.prefault({}),
    normalize: normalizeSchema.prefault({}),
    map: mapSchema.prefault({}),
  })
  .describe('redirect-mapper configuration file.');

export type ConfigInput = z.input<typeof configSchema>;
export type Config = z.output<typeof configSchema>;
export type HttpConfig = Config['http'];
export type InventoryConfig = Config['inventory'];
export type NormalizeConfig = Config['normalize'];
export type MapConfig = Config['map'];
