import type { Command } from 'commander';
import { configJsonSchema } from '../config/json-schema.ts';
import { ExitCode } from '../errors.ts';
import type { Io } from '../io.ts';
import { createContext, loadCommandConfig } from './options.ts';
import type { GlobalOptions } from './options.ts';

interface ConfigCommandOptions extends GlobalOptions {
  readonly schema?: boolean;
}

export function registerConfigCommand(
  program: Command,
  io: Io,
  setExit: (code: number) => void,
): void {
  program
    .command('config')
    .description('print the effective config (defaults merged with the config file) as JSON')
    .option('--schema', 'print the JSON Schema for the config file instead')
    .action(async (_options: unknown, command: Command) => {
      const options = command.optsWithGlobals<ConfigCommandOptions>();
      if (options.schema) {
        io.stdout.write(`${JSON.stringify(configJsonSchema(), null, 2)}\n`);
        setExit(ExitCode.Ok);
        return;
      }
      const { logger } = createContext(io, options);
      const { config, source } = await loadCommandConfig(io, options);
      logger.info(source ? `Config file: ${source}` : 'No config file found; showing defaults.');
      io.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
      setExit(ExitCode.Ok);
    });
}
