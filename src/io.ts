export interface Io {
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
  readonly cwd: string;
}

export type LogLevel = 'quiet' | 'normal' | 'verbose';

export interface Logger {
  /** Progress and summaries. Hidden with --quiet. */
  info(message: string): void;
  /** Details for debugging. Shown with --verbose. */
  debug(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Logs to stderr so stdout stays free for data (for example `--csv -`). */
export function createLogger(stderr: NodeJS.WritableStream, level: LogLevel): Logger {
  const write = (line: string): void => {
    stderr.write(`${line}\n`);
  };
  return {
    info: (message) => {
      if (level !== 'quiet') write(message);
    },
    debug: (message) => {
      if (level === 'verbose') write(message);
    },
    warn: (message) => {
      write(`warning: ${message}`);
    },
    error: (message) => {
      write(`error: ${message}`);
    },
  };
}

export const silentLogger: Logger = {
  info: () => undefined,
  debug: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
