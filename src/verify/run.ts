import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config/schema.ts';
import { HttpClient } from '../http/client.ts';
import type { Io, Logger } from '../io.ts';
import { csvRow } from '../output/csv.ts';
import type { VerifyCase } from './cases.ts';
import { FINDINGS, checkCase } from './check.ts';
import type { FindingCode, VerifyResult } from './check.ts';

export const VERIFY_FORMAT_VERSION = 1;

export const VERIFY_CSV_COLUMNS = [
  'source',
  'expect',
  'expected',
  'result',
  'findings',
  'expected_status',
  'first_status',
  'hops',
  'final_url',
  'final_status',
  'note',
] as const;

export interface VerifySummary {
  readonly total: number;
  readonly pass: number;
  readonly warning: number;
  readonly error: number;
  readonly findings: Partial<Record<FindingCode, number>>;
}

export interface VerifyOptions {
  readonly cases: readonly VerifyCase[];
  readonly base: string;
  readonly origin: string | null;
  readonly headers: Readonly<Record<string, string>>;
  readonly probeQuery: string | null;
  readonly config: Config;
  readonly logger: Logger;
}

export interface VerifyRun {
  readonly results: readonly VerifyResult[];
  readonly summary: VerifySummary;
}

export function summarize(results: readonly VerifyResult[]): VerifySummary {
  const findings: Partial<Record<FindingCode, number>> = {};
  for (const result of results) {
    for (const code of result.findings) findings[code] = (findings[code] ?? 0) + 1;
  }
  return {
    total: results.length,
    pass: results.filter((result) => result.result === 'pass').length,
    warning: results.filter((result) => result.result === 'warning').length,
    error: results.filter((result) => result.result === 'error').length,
    findings,
  };
}

/** Checks every case, politely, and returns results in input order. */
export async function runVerify(options: VerifyOptions): Promise<VerifyRun> {
  const client = new HttpClient(options.config.http, options.logger);
  const context = {
    client,
    base: options.base,
    origin: options.origin,
    maxRedirects: options.config.http.maxRedirects,
    headers: options.headers,
    probeQuery: options.probeQuery,
  };
  let done = 0;
  const results = await Promise.all(
    options.cases.map(async (item) => {
      const result = await checkCase(context, item);
      done++;
      if (done % 500 === 0) {
        options.logger.debug(`Checked ${String(done)} of ${String(options.cases.length)} URLs`);
      }
      return result;
    }),
  );
  return { results, summary: summarize(results) };
}

function hopChain(result: VerifyResult): string {
  return result.hops.map((hop) => `${String(hop.status)} ${hop.location ?? '?'}`).join(' > ');
}

export function verifyCsv(results: readonly VerifyResult[]): string {
  return (
    csvRow(VERIFY_CSV_COLUMNS) +
    results
      .map((result) =>
        csvRow([
          result.source,
          result.expect,
          result.expected,
          result.result,
          result.findings.join(';'),
          result.expectedStatus,
          result.hops[0]?.status ?? result.finalStatus,
          hopChain(result),
          result.finalUrl,
          result.finalStatus,
          result.note,
        ]),
      )
      .join('')
  );
}

export function verifyJson(
  run: VerifyRun,
  inputs: { readonly redirects: string; readonly base: string },
): string {
  return `${JSON.stringify(
    {
      kind: 'verify',
      version: VERIFY_FORMAT_VERSION,
      inputs,
      summary: run.summary,
      results: run.results,
    },
    null,
    2,
  )}\n`;
}

export async function writeOutput(io: Io, target: string, text: string): Promise<string> {
  if (target === '-') {
    io.stdout.write(text);
    return 'stdout';
  }
  await writeFile(path.resolve(io.cwd, target), text);
  return target;
}

export function describeSummary(summary: VerifySummary): string[] {
  const lines = [
    `${String(summary.pass)} passed, ${String(summary.warning)} with warnings, ` +
      `${String(summary.error)} with errors.`,
  ];
  for (const code of Object.keys(FINDINGS) as FindingCode[]) {
    const count = summary.findings[code];
    if (count !== undefined) {
      lines.push(
        `  ${FINDINGS[code].severity.padEnd(7)} ${code}: ${String(count)} (${FINDINGS[code].label})`,
      );
    }
  }
  return lines;
}
