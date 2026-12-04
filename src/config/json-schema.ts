import { z } from 'zod';
import { configSchema } from './schema.ts';

/** JSON Schema for the config file, describing what a person may write in it. */
export function configJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(configSchema, { io: 'input', target: 'draft-2020-12' });
}
