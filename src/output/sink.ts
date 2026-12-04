import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { CliError, ExitCode } from '../errors.ts';
import type { Io } from '../io.ts';

export interface OutputSink {
  readonly stream: NodeJS.WritableStream;
  /** Where the output goes, for messages: a path or "stdout". */
  readonly label: string;
  close(): Promise<void>;
}

/** Opens a file for writing, or stdout when the path is "-". */
export async function openSink(target: string, io: Io): Promise<OutputSink> {
  if (target === '-') {
    return { stream: io.stdout, label: 'stdout', close: () => Promise.resolve() };
  }
  const file = path.resolve(io.cwd, target);
  let stream: WriteStream;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    stream = createWriteStream(file);
    await once(stream, 'open');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Cannot write ${target}: ${detail}`, ExitCode.Failure, { cause: error });
  }
  return {
    stream,
    label: path.relative(io.cwd, file) || file,
    close: async () => {
      stream.end();
      await finished(stream);
    },
  };
}
