import { InvalidArgumentError } from 'commander';
import { loadConfig } from '../config/load.ts';
import type { LoadedConfig } from '../config/load.ts';
import { createLogger } from '../io.ts';
import type { Io, LogLevel, Logger } from '../io.ts';

export interface GlobalOptions {
  readonly config?: string;
  readonly quiet?: boolean;
  readonly verbose?: boolean;
}

export interface CommandContext {
  readonly io: Io;
  readonly logger: Logger;
}

export function logLevel(options: GlobalOptions): LogLevel {
  if (options.quiet) return 'quiet';
  if (options.verbose) return 'verbose';
  return 'normal';
}

export function createContext(io: Io, options: GlobalOptions): CommandContext {
  return { io, logger: createLogger(io.stderr, logLevel(options)) };
}

export function loadCommandConfig(
  io: Io,
  options: GlobalOptions,
  overrides: Record<string, unknown> = {},
): Promise<LoadedConfig> {
  return loadConfig({ configPath: options.config, cwd: io.cwd, overrides });
}

/** Commander argument parser for whole numbers. Range checks happen in the config schema. */
export function parseInteger(value: string): number {
  if (!/^-?\d+$/.test(value.trim())) {
    throw new InvalidArgumentError('Expected a whole number.');
  }
  return Number.parseInt(value, 10);
}
