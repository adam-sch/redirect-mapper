import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { finished } from 'node:stream/promises';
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
  await mkdir(path.dirname(file), { recursive: true });
  const stream = createWriteStream(file);
  await new Promise<void>((resolve, reject) => {
    stream.once('open', () => {
      resolve();
    });
    stream.once('error', reject);
  });
  return {
    stream,
    label: path.relative(io.cwd, file) || file,
    close: async () => {
      stream.end();
      await finished(stream);
    },
  };
}
