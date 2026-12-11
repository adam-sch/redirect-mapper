import { InvalidArgumentError } from 'commander';
import { errorCount } from './summary.ts';
import type { InventorySummary } from './summary.ts';

export const FAIL_ON_CONDITIONS = [
  'error',
  'loop',
  '4xx',
  '5xx',
  'redirect',
  'chain',
  'noindex',
  'sitemap',
] as const;
export type FailOnCondition = (typeof FAIL_ON_CONDITIONS)[number];

export const FAIL_ON_HELP =
  'comma-separated conditions that make the command exit with code 1: ' +
  'error (timeouts, network errors, broken redirects), loop, 4xx, 5xx, redirect, chain (2+ hops), ' +
  'noindex, sitemap (a sitemap failed to load)';

/** Commander parser for --fail-on. */
export function parseFailOn(value: string): FailOnCondition[] {
  const conditions = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const condition of conditions) {
    if (!(FAIL_ON_CONDITIONS as readonly string[]).includes(condition)) {
      throw new InvalidArgumentError(
        `Unknown condition "${condition}". Use: ${FAIL_ON_CONDITIONS.join(', ')}.`,
      );
    }
  }
  return conditions as FailOnCondition[];
}

export interface FailOnMatch {
  readonly condition: FailOnCondition;
  readonly count: number;
}

export function countFor(summary: InventorySummary, condition: FailOnCondition): number {
  switch (condition) {
    case 'error':
      return errorCount(summary);
    case 'loop':
      return summary.outcomes.redirect_loop;
    case '4xx':
      return summary.outcomes.client_error;
    case '5xx':
      return summary.outcomes.server_error;
    case 'redirect':
      return summary.redirected;
    case 'chain':
      return summary.chains;
    case 'noindex':
      return summary.noindex;
    case 'sitemap':
      return summary.sitemapErrors;
  }
}

/** The conditions that matched at least once. */
export function evaluateFailOn(
  summary: InventorySummary,
  conditions: readonly FailOnCondition[],
): FailOnMatch[] {
  return [...new Set(conditions)]
    .map((condition) => ({ condition, count: countFor(summary, condition) }))
    .filter((match) => match.count > 0);
}
