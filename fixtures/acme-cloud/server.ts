import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import type { Scale } from './catalog.ts';
import { buildLargeSite } from './large-site.ts';
import { buildNewSite } from './new-site.ts';
import { buildOldSite } from './old-site.ts';
import type { RedirectRules } from './redirects.ts';
import { renderPage, renderSitemap } from './site.ts';
import type { Route, Site, SitemapFile } from './site.ts';

export interface FixtureServerOptions {
  readonly site: 'old' | 'new' | 'large';
  /** Size of the old and new sites. Default: full (about 1,200 URLs). */
  readonly scale?: Scale;
  /** Page count for the large site. Default: 10,000. */
  readonly count?: number;
  /** How long the slow trap page waits before answering. Default: 2,000 ms. */
  readonly slowMs?: number;
  /**
   * default: the site's robots.txt. missing: 404. unreachable: 503.
   * disallow-all: `Disallow: /` for every user agent. redirect-loop: a 301
   * back to /robots.txt.
   */
  readonly robots?: 'default' | 'missing' | 'unreachable' | 'disallow-all' | 'redirect-loop';
  /** Adds a Crawl-delay (in seconds) to the `*` group of robots.txt. */
  readonly crawlDelay?: number;
  readonly host?: string;
  /** Port to listen on. Default: 0 (a free port). */
  readonly port?: number;
  /**
   * Redirects answered before the site's own routes, as a host serves an
   * export. A rule keyed with a query matches only that query; others match
   * the path and pass the request's query on.
   */
  readonly redirects?: RedirectRules;
}

export interface RequestLogEntry {
  readonly method: string;
  readonly url: string;
  readonly userAgent: string | undefined;
  readonly headers: IncomingMessage['headers'];
  /** performance.now() when the request arrived. */
  readonly at: number;
}

export interface FixtureServer {
  readonly origin: string;
  readonly site: Site;
  /** Every request received, in arrival order. */
  readonly requests: RequestLogEntry[];
  /** Highest number of requests handled at the same time. */
  readonly maxInFlight: () => number;
  url(path: string): string;
  close(): Promise<void>;
}

const siteCache = new Map<string, Site>();

function getSite(options: FixtureServerOptions): Site {
  const key = `${options.site}:${options.scale ?? 'full'}:${options.count ?? 10_000}`;
  let site = siteCache.get(key);
  if (!site) {
    const scale = options.scale ?? 'full';
    site =
      options.site === 'old'
        ? buildOldSite(scale)
        : options.site === 'new'
          ? buildNewSite(scale)
          : buildLargeSite(options.count ?? 10_000);
    siteCache.set(key, site);
  }
  return site;
}

/** Uppercases percent-escape hex digits so lookups do not depend on escape case. */
function routeKey(pathname: string): string {
  return pathname.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
}

function robotsBody(site: Site, options: FixtureServerOptions, origin: string): string | number {
  switch (options.robots ?? 'default') {
    case 'missing':
      return 404;
    case 'unreachable':
      return 503;
    case 'disallow-all':
      return 'User-agent: *\nDisallow: /\n';
    case 'redirect-loop':
    case 'default':
      break;
  }
  let body = site.robots.replaceAll('{origin}', origin);
  if (options.crawlDelay !== undefined) {
    body = body.replace('User-agent: *\n', `User-agent: *\nCrawl-delay: ${options.crawlDelay}\n`);
  }
  return body;
}

export async function startFixtureServer(options: FixtureServerOptions): Promise<FixtureServer> {
  const site = getSite(options);
  const slowMs = options.slowMs ?? 2000;
  const requests: RequestLogEntry[] = [];
  const attempts = new Map<string, number>();
  const timers = new Set<NodeJS.Timeout>();
  let inFlight = 0;
  let maxInFlight = 0;
  let origin = '';

  const send = (
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    headers: Record<string, string>,
    body: string | Buffer = '',
  ): void => {
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  const sendHtml = (
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    html: string,
    headers = {},
  ): void => {
    send(req, res, status, { 'Content-Type': 'text/html; charset=utf-8', ...headers }, html);
  };

  const serveSitemap = (req: IncomingMessage, res: ServerResponse, file: SitemapFile): void => {
    if (file.status !== undefined) {
      sendHtml(req, res, file.status, '<!doctype html><title>Not found</title>');
      return;
    }
    const xml = renderSitemap(file, origin);
    if (file.delivery === 'gzip-file') {
      send(req, res, 200, { 'Content-Type': 'application/gzip' }, gzipSync(xml));
    } else if (
      file.delivery === 'content-encoding' &&
      /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
    ) {
      send(
        req,
        res,
        200,
        { 'Content-Type': 'application/xml', 'Content-Encoding': 'gzip' },
        gzipSync(xml),
      );
    } else {
      send(req, res, 200, { 'Content-Type': 'application/xml; charset=utf-8' }, xml);
    }
  };

  const serveRoute = (
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    route: Route,
  ): void => {
    switch (route.kind) {
      case 'page':
        sendHtml(req, res, 200, renderPage(route, path, origin, site.name), route.headers);
        return;
      case 'redirect':
        send(req, res, route.status, route.location === null ? {} : { Location: route.location });
        return;
      case 'status':
        sendHtml(req, res, route.status, `<!doctype html><title>Error ${route.status}</title>`);
        return;
      case 'file':
        send(req, res, 200, { 'Content-Type': route.contentType }, route.body);
        return;
      case 'flaky': {
        const count = (attempts.get(path) ?? 0) + 1;
        attempts.set(path, count);
        if (count <= route.failures) {
          const headers: Record<string, string> = route.retryAfter
            ? { 'Retry-After': route.retryAfter }
            : {};
          sendHtml(req, res, route.status, '<!doctype html><title>Try again</title>', headers);
          return;
        }
        serveRoute(req, res, path, route.then);
        return;
      }
      case 'slow': {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!res.destroyed) serveRoute(req, res, path, route.then);
        }, slowMs);
        timers.add(timer);
        return;
      }
    }
  };

  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    res.on('close', () => {
      inFlight--;
    });
    requests.push({
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      userAgent: req.headers['user-agent'],
      headers: req.headers,
      at: performance.now(),
    });

    const url = new URL(req.url ?? '/', origin);
    const path = routeKey(url.pathname);

    if (path === '/robots.txt') {
      if (options.robots === 'redirect-loop') {
        send(req, res, 301, { Location: '/robots.txt' });
        return;
      }
      const body = robotsBody(site, options, origin);
      if (typeof body === 'number')
        sendHtml(req, res, body, '<!doctype html><title>robots.txt</title>');
      else send(req, res, 200, { 'Content-Type': 'text/plain; charset=utf-8' }, body);
      return;
    }

    const sitemap = site.sitemaps.get(path);
    if (sitemap) {
      serveSitemap(req, res, sitemap);
      return;
    }

    const rule = options.redirects?.get(`${path}${url.search}`) ?? options.redirects?.get(path);
    if (rule) {
      const keepQuery = !rule.location.includes('?') && url.search !== '';
      send(req, res, rule.status, { Location: `${rule.location}${keepQuery ? url.search : ''}` });
      return;
    }

    const route = site.routes.get(path);
    if (route) {
      serveRoute(req, res, path, route);
      return;
    }

    if (site.trailingSlash === 'add' && !path.endsWith('/') && site.routes.has(`${path}/`)) {
      send(req, res, 301, { Location: `${path}/${url.search}` });
      return;
    }
    if (
      site.trailingSlash === 'remove' &&
      path.length > 1 &&
      path.endsWith('/') &&
      site.routes.has(path.slice(0, -1))
    ) {
      send(req, res, 308, { Location: `${path.slice(0, -1)}${url.search}` });
      return;
    }
    sendHtml(req, res, 404, '<!doctype html><title>Not found</title><h1>Page not found</h1>');
  };

  const server = createServer(handle);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  origin = `http://${address.family === 'IPv6' ? `[${address.address}]` : address.address}:${address.port}`;

  return {
    origin,
    site,
    requests,
    maxInFlight: () => maxInFlight,
    url: (path) => new URL(path, origin).href,
    close: async () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    },
  };
}
