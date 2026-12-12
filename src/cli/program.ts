import { Command, CommanderError } from 'commander';
import { CliError, ExitCode } from '../errors.ts';
import type { Io } from '../io.ts';
import { TOOL_NAME, VERSION } from '../version.ts';
import { registerConfigCommand } from './config-command.ts';
import { registerExportCommand } from './export-command.ts';
import { registerInventoryCommand } from './inventory-command.ts';
import { registerMapCommand } from './map-command.ts';
import { registerReportCommand } from './report-command.ts';
import { registerVerifyCommand } from './verify-command.ts';

export function createProgram(io: Io, setExit: (code: number) => void): Command {
  const program = new Command()
    .name(TOOL_NAME)
    .description('Inventory, map, export and verify URL redirects for website migrations.')
    .version(VERSION, '-V, --version')
    .option(
      '-c, --config <path>',
      'config file (default: ./redirect-mapper.config.json if present)',
    )
    .option('-q, --quiet', 'only print warnings and errors')
    .option('-v, --verbose', 'print debugging details')
    .showHelpAfterError('(run with --help for usage)')
    .exitOverride()
    .configureOutput({
      writeOut: (text) => io.stdout.write(text),
      writeErr: (text) => io.stderr.write(text),
    });

  registerInventoryCommand(program, io, setExit);
  registerMapCommand(program, io, setExit);
  registerExportCommand(program, io, setExit);
  registerVerifyCommand(program, io, setExit);
  registerReportCommand(program, io, setExit);
  registerConfigCommand(program, io, setExit);
  return program;
}

/**
 * Runs the CLI with the given arguments (without the node and script paths)
 * and returns the exit code. Never calls process.exit, so it can be tested
 * in-process.
 */
export async function run(args: readonly string[], io: Io): Promise<number> {
  let exitCode: number = ExitCode.Ok;
  const program = createProgram(io, (code) => {
    exitCode = code;
  });

  try {
    await program.parseAsync([...args], { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      // Help and version output end with a CommanderError when exitOverride() is set.
      if (error.exitCode === 0) return ExitCode.Ok;
      return ExitCode.Usage;
    }
    if (error instanceof CliError) {
      io.stderr.write(`error: ${error.message}\n`);
      return error.exitCode;
    }
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    io.stderr.write(`error: unexpected failure\n${detail}\n`);
    return ExitCode.Failure;
  }
}
