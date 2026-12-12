import { z } from 'zod';
import { FINDINGS } from './check.ts';
import type { FindingCode } from './check.ts';
import { VERIFY_FORMAT_VERSION } from './run.ts';

// Schema for reading a verify JSON file back in, for `report`. Unknown fields
// are allowed so newer files still load; the fields used are checked.

const findingSchema = z.enum(Object.keys(FINDINGS) as [FindingCode, ...FindingCode[]]);

const resultSchema = z.object({
  source: z.string(),
  url: z.string(),
  expect: z.enum(['redirect', 'page']),
  expected: z.string(),
  expectedStatus: z.int().nullable(),
  hops: z.array(z.object({ url: z.string(), status: z.int(), location: z.string().nullable() })),
  finalUrl: z.string().nullable(),
  finalStatus: z.int().nullable(),
  findings: z.array(findingSchema),
  result: z.enum(['pass', 'warning', 'error']),
  note: z.string(),
});

export const verifyFileSchema = z.object({
  kind: z.literal('verify'),
  version: z.literal(VERIFY_FORMAT_VERSION),
  inputs: z.object({ redirects: z.string(), base: z.string() }),
  summary: z.object({
    total: z.int(),
    pass: z.int(),
    warning: z.int(),
    error: z.int(),
    findings: z.partialRecord(findingSchema, z.int()),
  }),
  results: z.array(resultSchema),
});

export type VerifyFile = z.infer<typeof verifyFileSchema>;
