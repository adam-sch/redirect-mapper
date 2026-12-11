import { z } from 'zod';
import { MAP_FORMAT_VERSION, MATCH_TYPES, UNMAPPED_REASONS } from './record.ts';
import type { MatchType, UnmappedReason } from './record.ts';

// Schema for reading a map JSON file back in. Unknown fields are allowed so
// newer files still load; the fields used are checked.

const matchTypeSchema = z.enum(MATCH_TYPES as [MatchType, ...MatchType[]]);
const reasonSchema = z.enum(UNMAPPED_REASONS as [UnmappedReason, ...UnmappedReason[]]);

const mappingSchema = z.object({
  oldUrl: z.string(),
  newUrl: z.string(),
  matchType: matchTypeSchema,
  confidence: z.number().min(0).max(1),
  needsReview: z.boolean(),
  oldTitle: z.string().nullable(),
  newTitle: z.string().nullable(),
  note: z.string().nullable(),
});

const unmappedSchema = z.object({
  oldUrl: z.string(),
  oldStatus: z.int().nullable(),
  oldTitle: z.string().nullable(),
  reason: reasonSchema,
  suggestedFallback: z.string().nullable(),
  fallbackFrom: z.string().nullable(),
  note: z.string().nullable(),
});

export const mapFileSchema = z.object({
  tool: z.string(),
  version: z.string(),
  kind: z.literal('map'),
  formatVersion: z.literal(MAP_FORMAT_VERSION),
  inputs: z.object({ old: z.string(), new: z.string(), overrides: z.string().nullable() }),
  config: z.object({ map: z.object({ reviewThreshold: z.number() }) }),
  summary: z.object({
    oldUrls: z.int(),
    newPages: z.int(),
    mapped: z.int(),
    needsReview: z.int(),
    unmapped: z.int(),
    withFallback: z.int(),
    byMatchType: z.record(matchTypeSchema, z.int()),
    byReason: z.record(reasonSchema, z.int()),
  }),
  mappings: z.array(mappingSchema),
  unmapped: z.array(unmappedSchema),
});

export type MapFile = z.output<typeof mapFileSchema>;
