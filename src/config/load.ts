import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { ConfigError } from '../errors.ts';
import { DEFAULT_CONFIG_FILE } from './defaults.ts';
import { configSchema } from './schema.ts';
import type { Config } from './schema.ts';

export interface LoadConfigOptions {
  /** Explicit config path. When missing, `redirect-mapper.config.json` in `cwd` is used if present. */
  readonly configPath?: string | undefined;
  readonly cwd: string;
  /** Values from CLI flags. They win over the file and are validated the same way. */
  readonly overrides?: Record<string, unknown>;
}

export interface LoadedConfig {
  readonly config: Config;
  /** Absolute path of the file that was read, or null when only defaults were used. */
  readonly source: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deep-merges plain objects. Arrays and other values from `override` replace `base`. */
export function mergeConfig(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] =
      isPlainObject(current) && isPlainObject(value) ? mergeConfig(current, value) : value;
  }
  return result;
}

async function readJson(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new ConfigError(`Cannot read config file ${file}`, { cause: error });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ConfigError(`Config file ${file} is not valid JSON: ${detail}`, { cause: error });
  }
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Validates raw config data. Throws a {@link ConfigError} listing every problem. */
export function parseConfig(data: unknown, label = 'config'): Config {
  const result = configSchema.safeParse(data);
  if (!result.success) {
    throw new ConfigError(`Invalid ${label}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export async function loadConfig(options: LoadConfigOptions): Promise<LoadedConfig> {
  let source: string | null = null;
  let data: unknown = {};

  if (options.configPath !== undefined) {
    source = path.resolve(options.cwd, options.configPath);
    data = await readJson(source);
  } else {
    const candidate = path.resolve(options.cwd, DEFAULT_CONFIG_FILE);
    if (await isFile(candidate)) {
      source = candidate;
      data = await readJson(candidate);
    }
  }

  if (!isPlainObject(data)) {
    throw new ConfigError(`Config file ${source ?? ''} must contain a JSON object`);
  }
  const merged = mergeConfig(data, options.overrides ?? {});
  return { config: parseConfig(merged, source ? `config (${source})` : 'config'), source };
}
