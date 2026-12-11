import type { ConfigInput } from '../../src/config/schema.ts';
import type { MapOptions } from '../../src/map/match.ts';
import type { Page } from '../../src/map/pages.ts';
import { normalizeOptions } from '../helpers/normalize.ts';

export const OLD = 'https://old.acme-cloud.example';
export const NEW = 'https://preview.acme-cloud.example';

/** A page that answered 200 without redirecting. */
export function page(origin: string, path: string, fields: Partial<Page> = {}): Page {
  const url = `${origin}${path}`;
  return {
    url,
    outcome: 'ok',
    status: 200,
    finalUrl: url,
    redirected: false,
    title: null,
    h1: null,
    ...fields,
  };
}

export function oldPage(path: string, fields: Partial<Page> = {}): Page {
  return page(OLD, path, fields);
}

export function newPage(path: string, fields: Partial<Page> = {}): Page {
  return page(NEW, path, fields);
}

export function mapOptions(
  overrides: Partial<Omit<MapOptions, 'normalize'>> = {},
  normalize: ConfigInput['normalize'] = {},
): MapOptions {
  return {
    normalize: normalizeOptions(normalize),
    reviewThreshold: 0.8,
    fallbackToHome: false,
    titleMinSimilarity: 0.8,
    rules: [],
    overrides: [],
    ...overrides,
  };
}

/** Strips the origins so expectations read like paths. */
export function paths<T extends { oldUrl: string }>(rows: readonly T[]): T[] {
  return rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const [key, value] of Object.entries(copy)) {
      if (typeof value === 'string') copy[key] = value.replace(OLD, '').replace(NEW, '');
    }
    return copy as T;
  });
}
