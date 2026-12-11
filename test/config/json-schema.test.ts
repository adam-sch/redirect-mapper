import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { configJsonSchema } from '../../src/config/json-schema.ts';

describe('config.schema.json', () => {
  it('matches the zod schema (run `pnpm schema` to update it)', async () => {
    const committed = JSON.parse(
      await readFile(new URL('../../config.schema.json', import.meta.url), 'utf8'),
    ) as unknown;
    expect(committed).toEqual(configJsonSchema());
  });

  it('lists every top-level section', () => {
    const schema = configJsonSchema() as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual([
      '$schema',
      'http',
      'inventory',
      'normalize',
      'map',
    ]);
  });
});
