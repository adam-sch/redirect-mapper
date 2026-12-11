// Writes config.schema.json from the zod config schema.
// Run with `pnpm schema` after changing src/config/schema.ts.
import { writeFile } from 'node:fs/promises';
import { configJsonSchema } from '../src/config/json-schema.ts';

const target = new URL('../config.schema.json', import.meta.url);
await writeFile(target, `${JSON.stringify(configJsonSchema(), null, 2)}\n`);
process.stdout.write(`Wrote ${target.pathname}\n`);
