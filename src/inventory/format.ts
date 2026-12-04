import { z } from 'zod';
import { INVENTORY_FORMAT_VERSION, OUTCOMES } from './record.ts';
import type { Outcome } from './record.ts';

// Schemas for reading an inventory JSON file back in. Unknown fields are
// allowed so newer files still load; the fields used are checked.

const redirectHopSchema = z.object({
  url: z.string(),
  status: z.int(),
  location: z.string().nullable(),
});

const recordSchema = z.object({
  url: z.string(),
  normalizedUrl: z.string(),
  source: z.enum(['sitemap', 'list', 'seed', 'crawl']),
  inSitemap: z.boolean(),
  depth: z.int().min(0),
  foundOn: z.string().nullable(),
  lastmod: z.string().nullable(),
  outcome: z.enum(OUTCOMES as [Outcome, ...Outcome[]]),
  status: z.int().nullable(),
  finalUrl: z.string().nullable(),
  finalStatus: z.int().nullable(),
  redirects: z.array(redirectHopSchema),
  contentType: z.string().nullable(),
  title: z.string().nullable(),
  h1: z.string().nullable(),
  h1Count: z.int().nullable(),
  canonical: z.string().nullable(),
  metaRobots: z.string().nullable(),
  xRobotsTag: z.string().nullable(),
  noindex: z.boolean(),
  responseMs: z.number().nullable(),
  error: z.string().nullable(),
});

const sitemapInfoSchema = z.object({
  url: z.string(),
  parent: z.string().nullable(),
  kind: z.enum(['urlset', 'sitemapindex', 'unknown']).nullable(),
  status: z.int().nullable(),
  compressed: z.boolean(),
  urlCount: z.int(),
  childCount: z.int(),
  error: z.string().nullable(),
});

const robotsInfoSchema = z.object({
  origin: z.string(),
  url: z.string(),
  status: z.int().nullable(),
  outcome: z.enum(['parsed', 'missing', 'unreachable']),
  crawlDelaySeconds: z.number().nullable(),
  sitemaps: z.array(z.string()),
  error: z.string().nullable(),
  respected: z.boolean(),
});

export const inventoryFileSchema = z.object({
  tool: z.string(),
  version: z.string(),
  kind: z.literal('inventory'),
  formatVersion: z.literal(INVENTORY_FORMAT_VERSION),
  inputs: z.array(z.string()),
  startedAt: z.string(),
  config: z.object({
    http: z.object({ userAgent: z.string(), concurrency: z.int(), delayMs: z.int() }),
    inventory: z.object({ crawlDepth: z.int(), robots: z.enum(['respect', 'ignore']) }),
  }),
  sitemaps: z.array(sitemapInfoSchema),
  urls: z.array(recordSchema),
  finishedAt: z.string(),
  robots: z.array(robotsInfoSchema),
});

export type InventoryFile = z.output<typeof inventoryFileSchema>;
