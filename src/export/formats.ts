import { csvRow } from '../output/csv.ts';
import type { Redirect } from './redirects.ts';

/** A host format: how redirects are written, and what the host allows. */
export interface ExportFormat {
  readonly name: string;
  readonly description: string;
  /** Renders the whole file. */
  readonly render: (redirects: readonly Redirect[]) => string;
  /** Warnings about host limits or unsupported redirects. Empty when all is well. */
  readonly check: (redirects: readonly Redirect[]) => string[];
}

const csvFormat: ExportFormat = {
  name: 'csv',
  description: 'source, target and status columns, for review or other tools',
  render: (redirects) =>
    csvRow(['source', 'target', 'status'], { escapeFormulas: false }) +
    redirects.map((redirect) => csvRow([redirect.from, redirect.to, redirect.status])).join(''),
  check: () => [],
};

export const FORMATS: readonly ExportFormat[] = [csvFormat];

export function findFormat(name: string): ExportFormat | undefined {
  return FORMATS.find((format) => format.name === name);
}
