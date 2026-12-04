import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { CliError, ExitCode } from '../errors.ts';
import { inventoryFileSchema } from '../inventory/format.ts';
import type { InventoryFile } from '../inventory/format.ts';

/** Reads and validates an inventory JSON file written by `inventory --json`. */
export async function loadInventoryFile(file: string, cwd: string): Promise<InventoryFile> {
  const resolved = path.resolve(cwd, file);
  let data: unknown;
  try {
    data = JSON.parse(await readFile(resolved, 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot read inventory ${file}: ${detail}`, ExitCode.Usage, {
      cause: error,
    });
  }
  const result = inventoryFileSchema.safeParse(data);
  if (!result.success) {
    throw new CliError(
      `${file} is not an inventory JSON file from this version of the tool:\n${z.prettifyError(result.error)}`,
      ExitCode.Usage,
    );
  }
  return result.data;
}
