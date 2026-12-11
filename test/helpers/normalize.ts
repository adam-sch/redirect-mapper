import { parseConfig } from '../../src/config/load.ts';
import type { ConfigInput } from '../../src/config/schema.ts';
import { compileNormalizeOptions } from '../../src/url/normalize.ts';
import type { NormalizeOptions } from '../../src/url/normalize.ts';

/** Compiles normalize options from (partial) config input, applying defaults and validation. */
export function normalizeOptions(input: ConfigInput['normalize'] = {}): NormalizeOptions {
  return compileNormalizeOptions(parseConfig({ normalize: input }).normalize);
}
