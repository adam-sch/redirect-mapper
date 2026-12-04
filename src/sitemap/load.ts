import { createReadStream } from 'node:fs';
import { Readable, pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { chunksOf } from '../http/body.ts';
import { ACCEPT_XML, FetchError } from '../http/client.ts';
import type { HttpClient } from '../http/client.ts';
import type { Logger } from '../io.ts';
import { urlIdentity } from '../url/normalize.ts';
import { createSitemapParser } from './parse.ts';
import type { ParsedSitemap, SitemapKind } from './parse.ts';

/** Uncompressed size limit per sitemap. The protocol allows 50 MB. */
export const MAX_SITEMAP_BYTES = 100 * 1024 * 1024;
/** How deep sitemap indexes may nest. The protocol allows one level. */
export const MAX_SITEMAP_DEPTH = 5;

export interface SitemapInfo {
  readonly url: string;
  /** The index that listed this sitemap, or null for an input. */
  readonly parent: string | null;
  readonly kind: SitemapKind | null;
  readonly status: number | null;
  readonly compressed: boolean;
  readonly urlCount: number;
  readonly childCount: number;
  readonly error: string | null;
}

export interface SitemapUrl {
  readonly loc: string;
  readonly lastmod: string | null;
  readonly sitemap: string;
}

export interface LoadedSitemaps {
  readonly sitemaps: SitemapInfo[];
  readonly urls: SitemapUrl[];
}

class SitemapError extends Error {}

async function* bytes(source: AsyncIterable<Uint8Array | string>): AsyncGenerator<Buffer> {
  for await (const chunk of source)
    yield typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
}

/**
 * Streams a body through gunzip when it starts with the gzip magic bytes,
 * whatever the URL or Content-Type says, and enforces the size limit on the
 * decompressed bytes.
 */
async function* decompressed(
  source: AsyncIterable<Buffer>,
  onCompressed: () => void,
  maxBytes: number,
): AsyncGenerator<Buffer> {
  const iterator = source[Symbol.asyncIterator]();
  let head = Buffer.alloc(0);
  while (head.length < 2) {
    const next = await iterator.next();
    if (next.done) break;
    head = Buffer.concat([head, next.value]);
  }
  const all = (async function* () {
    if (head.length > 0) yield head;
    for (;;) {
      const next = await iterator.next();
      if (next.done) return;
      yield next.value;
    }
  })();

  let stream: AsyncIterable<Buffer> = all;
  if (head[0] === 0x1f && head[1] === 0x8b) {
    onCompressed();
    const gunzip = createGunzip();
    pipeline(Readable.from(all), gunzip, () => undefined);
    stream = bytes(gunzip);
  }

  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes)
      throw new SitemapError(`larger than ${maxBytes} bytes after decompression`);
    yield chunk;
  }
}

async function parseStream(
  source: AsyncIterable<Buffer>,
  onCompressed: () => void,
): Promise<ParsedSitemap> {
  const parser = createSitemapParser();
  const decoder = new TextDecoder('utf-8');
  for await (const chunk of decompressed(source, onCompressed, MAX_SITEMAP_BYTES)) {
    parser.write(decoder.decode(chunk, { stream: true }));
  }
  parser.write(decoder.decode());
  return parser.end();
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

interface QueueItem {
  readonly location: string;
  readonly parent: string | null;
  readonly depth: number;
}

/**
 * Loads sitemaps and sitemap indexes, breadth first, from URLs or local
 * files. Child sitemaps that fail are recorded and skipped, so one broken
 * file does not stop the inventory. URLs keep the order they appear in.
 */
export async function loadSitemaps(
  inputs: readonly string[],
  client: HttpClient,
  logger: Logger,
): Promise<LoadedSitemaps> {
  const sitemaps: SitemapInfo[] = [];
  const urls: SitemapUrl[] = [];
  const visited = new Set<string>();
  const queue: QueueItem[] = inputs.map((location) => ({ location, parent: null, depth: 0 }));

  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    const { location, parent, depth } = item;
    const key = isHttpUrl(location) ? urlIdentity(location) : location;
    const base = { url: key, parent };

    if (visited.has(key)) {
      sitemaps.push({
        ...base,
        kind: null,
        status: null,
        compressed: false,
        urlCount: 0,
        childCount: 0,
        error: 'listed more than once; skipped',
      });
      continue;
    }
    visited.add(key);
    if (depth > MAX_SITEMAP_DEPTH) {
      sitemaps.push({
        ...base,
        kind: null,
        status: null,
        compressed: false,
        urlCount: 0,
        childCount: 0,
        error: `nested more than ${MAX_SITEMAP_DEPTH} indexes deep; skipped`,
      });
      continue;
    }

    let status: number | null = null;
    let compressed = false;
    const markCompressed = (): void => {
      compressed = true;
    };
    let parsed: ParsedSitemap;
    try {
      if (isHttpUrl(key)) {
        const result = await client.request(
          key,
          async ({ response }) => {
            if (response.status < 200 || response.status >= 300 || !response.body) {
              await response.body?.cancel();
              return null;
            }
            return parseStream(bytes(chunksOf(response.body)), markCompressed);
          },
          { accept: ACCEPT_XML },
        );
        status = result.status;
        if (result.value === null) {
          const location = result.headers.get('location');
          throw new SitemapError(
            location ? `HTTP ${result.status} redirect to ${location}` : `HTTP ${result.status}`,
          );
        }
        parsed = result.value;
      } else {
        parsed = await parseStream(bytes(createReadStream(key)), markCompressed);
      }
      if (parsed.kind === 'unknown') {
        throw new SitemapError(`not a sitemap (root element: ${parsed.root ?? 'none'})`);
      }
    } catch (error) {
      const message =
        error instanceof SitemapError || error instanceof FetchError || error instanceof Error
          ? error.message
          : String(error);
      logger.warn(`sitemap ${key}: ${message}`);
      sitemaps.push({
        ...base,
        kind: null,
        status,
        compressed,
        urlCount: 0,
        childCount: 0,
        error: message,
      });
      continue;
    }

    let urlCount = 0;
    let childCount = 0;
    for (const entry of parsed.entries) {
      let loc: string;
      try {
        loc = isHttpUrl(key) ? new URL(entry.loc, key).href : new URL(entry.loc).href;
      } catch {
        logger.debug(`sitemap ${key}: skipping invalid <loc> ${entry.loc}`);
        continue;
      }
      if (!isHttpUrl(loc)) {
        logger.debug(`sitemap ${key}: skipping non-http <loc> ${entry.loc}`);
        continue;
      }
      if (parsed.kind === 'sitemapindex') {
        childCount++;
        queue.push({ location: loc, parent: key, depth: depth + 1 });
      } else {
        urlCount++;
        urls.push({ loc, lastmod: entry.lastmod, sitemap: key });
      }
    }
    logger.debug(`sitemap ${key}: ${parsed.kind}, ${urlCount} URLs, ${childCount} child sitemaps`);
    sitemaps.push({
      ...base,
      kind: parsed.kind,
      status,
      compressed,
      urlCount,
      childCount,
      error: null,
    });
  }

  return { sitemaps, urls };
}
