import { csvRow } from '../output/csv.ts';
import { apacheFormat, apacheMapFormat } from './apache.ts';
import { cloudflareFormat } from './cloudflare.ts';
import { netlifyFormat } from './netlify.ts';
import { nginxFormat } from './nginx.ts';
import type { Redirect } from './redirects.ts';
import { nextFormat, vercelBulkFormat, vercelFormat } from './vercel.ts';

export interface FormatCheck {
  /** Problems: redirects left out, or host limits exceeded. */
  readonly warnings: readonly string[];
  /** Expected adjustments worth knowing about. */
  readonly notes: readonly string[];
  /** Redirects the format leaves out of its file. */
  readonly omitted: number;
}

export const NO_FINDINGS: FormatCheck = { warnings: [], notes: [], omitted: 0 };

/** A host format: how redirects are written, and what the host allows. */
export interface ExportFormat {
  readonly name: string;
  readonly description: string;
  /** Renders the whole file. */
  readonly render: (redirects: readonly Redirect[]) => string;
  /** Host limits exceeded and redirects the format cannot hold. */
  readonly check: (redirects: readonly Redirect[]) => FormatCheck;
}

const csvFormat: ExportFormat = {
  name: 'csv',
  description: 'source, target and status columns, for review or other tools',
  render: (redirects) =>
    csvRow(['source', 'target', 'status'], { escapeFormulas: false }) +
    redirects.map((redirect) => csvRow([redirect.from, redirect.to, redirect.status])).join(''),
  check: () => NO_FINDINGS,
};

export const FORMATS: readonly ExportFormat[] = [
  csvFormat,
  nextFormat,
  vercelFormat,
  vercelBulkFormat,
  netlifyFormat,
  cloudflareFormat,
  nginxFormat,
  apacheFormat,
  apacheMapFormat,
];

export function findFormat(name: string): ExportFormat | undefined {
  return FORMATS.find((format) => format.name === name);
}
