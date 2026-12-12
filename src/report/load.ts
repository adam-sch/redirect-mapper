import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { CliError, ExitCode } from '../errors.ts';
import { inventoryFileSchema } from '../inventory/format.ts';
import type { InventoryFile } from '../inventory/format.ts';
import { mapFileSchema } from '../map/format.ts';
import type { MapFile } from '../map/format.ts';
import { verifyFileSchema } from '../verify/format.ts';
import type { VerifyFile } from '../verify/format.ts';

export type ReportInput =
  | { readonly kind: 'inventory'; readonly file: string; readonly data: InventoryFile }
  | { readonly kind: 'map'; readonly file: string; readonly data: MapFile }
  | { readonly kind: 'verify'; readonly file: string; readonly data: VerifyFile };

async function readJsonFile(file: string, cwd: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path.resolve(cwd, file), 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read ${label} ${file}: ${detail}`, ExitCode.Usage, {
      cause: error,
    });
  }
}

function validate<T>(schema: z.ZodType<T>, data: unknown, file: string, what: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new CliError(
      `${file} is not ${what} from this version of the tool:\n${z.prettifyError(result.error)}`,
      ExitCode.Usage,
    );
  }
  return result.data;
}

/** Reads and validates an inventory JSON file written by `inventory --json`. */
export async function loadInventoryFile(file: string, cwd: string): Promise<InventoryFile> {
  const data = await readJsonFile(file, cwd, 'inventory');
  return validate(inventoryFileSchema, data, file, 'an inventory JSON file');
}

/** Reads a file for `report`: inventory, map or verify JSON, told apart by its `kind`. */
export async function loadReportInput(file: string, cwd: string): Promise<ReportInput> {
  const data = await readJsonFile(file, cwd, 'file');
  const kind = typeof data === 'object' && data !== null ? (data as { kind?: unknown }).kind : null;
  if (kind === 'map') {
    return { kind, file, data: validate(mapFileSchema, data, file, 'a map JSON file') };
  }
  if (kind === 'verify') {
    return { kind, file, data: validate(verifyFileSchema, data, file, 'a verify JSON file') };
  }
  return {
    kind: 'inventory',
    file,
    data: validate(inventoryFileSchema, data, file, 'an inventory JSON file'),
  };
}
