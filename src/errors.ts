/** Exit codes shared by every command. */
export const ExitCode = {
  /** The command finished and nothing matched `--fail-on`. */
  Ok: 0,
  /** The command finished, but findings matched `--fail-on`. */
  Findings: 1,
  /** Bad arguments or an invalid config file. */
  Usage: 2,
  /** The command could not finish (input unreachable, write failed, ...). */
  Failure: 3,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** An error with a message meant for the person running the CLI. */
export class CliError extends Error {
  readonly exitCode: ExitCode;

  constructor(message: string, exitCode: ExitCode = ExitCode.Failure, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export class ConfigError extends CliError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ExitCode.Usage, options);
    this.name = 'ConfigError';
  }
}
