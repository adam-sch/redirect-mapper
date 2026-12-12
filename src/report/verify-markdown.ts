import { FINDINGS } from '../verify/check.ts';
import type { FindingCode } from '../verify/check.ts';
import type { VerifyFile } from '../verify/format.ts';
import { MarkdownBuilder, codeSpan, count } from './markdown.ts';
import type { MarkdownOptions } from './markdown.ts';

/**
 * Renders a `verify --json` file: totals, counts by finding, and every URL
 * with an error or a warning.
 */
export function renderVerifyMarkdown(file: VerifyFile, options: MarkdownOptions): string {
  const { summary } = file;
  const md = new MarkdownBuilder(
    [file.inputs.base],
    options.limit,
    'See the verify CSV or JSON for the full list.',
  );

  md.heading(1, 'Redirect check');
  md.line(`- Checked ${codeSpan(file.inputs.base)} against ${codeSpan(file.inputs.redirects)}.`);
  md.line(
    `- ${count(summary.total)} URLs: ${count(summary.pass)} passed, ` +
      `${count(summary.warning)} with warnings, ${count(summary.error)} with errors.`,
  );

  const codes = (Object.keys(FINDINGS) as FindingCode[]).filter(
    (code) => (summary.findings[code] ?? 0) > 0,
  );
  if (codes.length > 0) {
    md.heading(2, 'Findings');
    md.table(
      ['Finding', 'Severity', 'URLs'],
      codes.map((code) => [
        `${FINDINGS[code].label} (${codeSpan(code)})`,
        FINDINGS[code].severity,
        count(summary.findings[code] ?? 0),
      ]),
      ['l', 'l', 'r'],
      true,
    );
  }

  for (const level of ['error', 'warning'] as const) {
    const rows = file.results.filter((result) => result.result === level);
    if (rows.length === 0) continue;
    md.heading(2, `${level === 'error' ? 'Errors' : 'Warnings'} (${count(rows.length)})`);
    md.table(
      ['Old URL', 'Expected', 'Ended at', 'Status', 'Findings', 'Note'],
      rows.map((row) => [
        codeSpan(row.source),
        md.url(row.expected),
        md.url(row.finalUrl),
        row.finalStatus === null ? '' : String(row.finalStatus),
        row.findings.map((code) => codeSpan(code)).join(', '),
        md.text(row.note),
      ]),
    );
  }
  if (summary.error + summary.warning === 0) {
    md.line();
    md.line('Every URL ended where it should.');
  }
  return md.toString();
}
