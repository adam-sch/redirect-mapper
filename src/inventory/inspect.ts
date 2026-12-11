import { ACCEPT_HTML, FetchError } from '../http/client.ts';
import type { HttpClient } from '../http/client.ts';
import { charsetOf, chunksOf, isHtml, mediaType } from '../http/body.ts';
import { createPageExtractor, hasNofollow, hasNoindex } from '../html/extract.ts';
import type { PageData } from '../html/extract.ts';
import type { RobotsCache } from '../robots/robots.ts';
import { urlIdentity } from '../url/normalize.ts';
import type { Outcome, RedirectHop } from './record.ts';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface InspectContext {
  readonly client: HttpClient;
  readonly robots: RobotsCache;
  /** Hosts (host:port) that belong to the site; redirects elsewhere are not followed. */
  readonly siteHosts: ReadonlySet<string>;
  readonly maxRedirects: number;
  readonly maxBodyBytes: number;
  readonly now: () => number;
}

export interface Inspection {
  readonly outcome: Outcome;
  readonly status: number | null;
  readonly finalUrl: string | null;
  readonly finalStatus: number | null;
  readonly redirects: RedirectHop[];
  readonly contentType: string | null;
  readonly page: PageData | null;
  readonly xRobotsTag: string | null;
  readonly noindex: boolean;
  /** False when the page asked crawlers not to follow its links. */
  readonly followLinks: boolean;
  readonly responseMs: number;
  readonly error: string | null;
}

interface HopResult {
  readonly status: number;
  readonly headers: Headers;
  readonly page: PageData | null;
}

function resolveLocation(header: string | null, base: string): string | null {
  if (header === null) return null;
  try {
    return new URL(header, base).href;
  } catch {
    return null;
  }
}

function outcomeForStatus(status: number): Outcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 400 && status < 500) return 'client_error';
  if (status >= 500) return 'server_error';
  return 'other';
}

async function fetchHop(
  context: InspectContext,
  url: string,
  collectLinks: boolean,
): Promise<HopResult> {
  const result = await context.client.request(
    url,
    async ({ response }) => {
      const contentType = response.headers.get('content-type');
      const ok = response.status >= 200 && response.status < 300;
      if (!ok || !isHtml(contentType) || !response.body) {
        await response.body?.cancel();
        return null;
      }
      const extractor = createPageExtractor(url, { collectLinks });
      const decoder = new TextDecoder(charsetOf(contentType));
      let size = 0;
      for await (const chunk of chunksOf(response.body)) {
        size += chunk.byteLength;
        if (size > context.maxBodyBytes) {
          // Keep what fits; the rest of the body is cancelled when the loop exits.
          extractor.write(
            decoder.decode(chunk.subarray(0, chunk.byteLength - (size - context.maxBodyBytes))),
          );
          break;
        }
        extractor.write(decoder.decode(chunk, { stream: true }));
      }
      extractor.write(decoder.decode());
      return extractor.end();
    },
    { accept: ACCEPT_HTML },
  );
  return { status: result.status, headers: result.headers, page: result.value };
}

/**
 * Requests one URL and follows its redirects hop by hop (on the site's hosts
 * only), checking robots.txt for each hop. Never throws for network or HTTP
 * problems; they become the outcome.
 */
export async function inspectUrl(
  context: InspectContext,
  url: string,
  collectLinks: boolean,
): Promise<Inspection> {
  const started = context.now();
  const redirects: RedirectHop[] = [];
  const visited = new Set([urlIdentity(url)]);
  let status: number | null = null;

  const finish = (fields: Partial<Inspection> & Pick<Inspection, 'outcome'>): Inspection => ({
    status,
    finalUrl: null,
    finalStatus: null,
    redirects,
    contentType: null,
    page: null,
    xRobotsTag: null,
    noindex: false,
    followLinks: false,
    error: null,
    ...fields,
    responseMs: Math.round(context.now() - started),
  });

  if (!(await context.robots.isAllowed(url))) {
    return finish({ outcome: 'robots_disallowed', error: 'disallowed by robots.txt' });
  }

  let current = url;
  for (;;) {
    let hop: HopResult;
    try {
      hop = await fetchHop(context, current, collectLinks);
    } catch (error) {
      if (!(error instanceof FetchError)) throw error;
      return finish({ outcome: error.code, finalUrl: current, error: error.message });
    }
    status ??= hop.status;

    if (REDIRECT_STATUSES.has(hop.status)) {
      const header = hop.headers.get('location');
      const target = resolveLocation(header, current);
      redirects.push({ url: current, status: hop.status, location: target });
      if (target === null) {
        const error =
          header === null
            ? 'redirect without a Location header'
            : `invalid Location header: ${header}`;
        return finish({
          outcome: 'invalid_redirect',
          finalUrl: current,
          finalStatus: hop.status,
          error,
        });
      }
      const key = urlIdentity(target);
      if (visited.has(key)) {
        return finish({
          outcome: 'redirect_loop',
          finalUrl: target,
          error: `redirect loop back to ${target}`,
        });
      }
      if (redirects.length > context.maxRedirects) {
        return finish({
          outcome: 'too_many_redirects',
          finalUrl: target,
          error: `more than ${context.maxRedirects} redirects`,
        });
      }
      const targetUrl = new URL(target);
      if (!context.siteHosts.has(targetUrl.host) || !/^https?:$/.test(targetUrl.protocol)) {
        return finish({ outcome: 'redirect_external', finalUrl: target });
      }
      if (!(await context.robots.isAllowed(target))) {
        return finish({
          outcome: 'robots_disallowed',
          finalUrl: target,
          error: 'redirect target disallowed by robots.txt',
        });
      }
      visited.add(key);
      current = target;
      continue;
    }

    const xRobotsTag = hop.headers.get('x-robots-tag');
    const metaRobots = hop.page?.metaRobots ?? null;
    return finish({
      outcome: outcomeForStatus(hop.status),
      finalUrl: current,
      finalStatus: hop.status,
      contentType: mediaType(hop.headers.get('content-type')),
      page: hop.page,
      xRobotsTag,
      noindex: hasNoindex(metaRobots) || hasNoindex(xRobotsTag),
      followLinks: !hasNofollow(metaRobots) && !hasNofollow(xRobotsTag),
    });
  }
}
