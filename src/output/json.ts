import { once } from 'node:events';

function indent(json: string, spaces: number): string {
  return json.replaceAll('\n', `\n${' '.repeat(spaces)}`);
}

function fields(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(([key, value]) => `  ${JSON.stringify(key)}: ${indent(JSON.stringify(value, null, 2), 2)}`)
    .join(',\n');
}

/**
 * Streams one JSON object of the form `{ ...head, [arrayKey]: [...items], ...tail }`.
 * Items are written one per line as they arrive; head and tail are pretty-printed.
 */
export class JsonStreamWriter<T> {
  readonly #stream: NodeJS.WritableStream;
  #count = 0;

  constructor(stream: NodeJS.WritableStream, head: Record<string, unknown>, arrayKey: string) {
    this.#stream = stream;
    const prefix = Object.keys(head).length > 0 ? `${fields(head)},\n` : '';
    stream.write(`{\n${prefix}  ${JSON.stringify(arrayKey)}: [`);
  }

  async write(item: T): Promise<void> {
    const separator = this.#count === 0 ? '\n' : ',\n';
    this.#count++;
    if (!this.#stream.write(`${separator}    ${JSON.stringify(item)}`))
      await once(this.#stream, 'drain');
  }

  async finish(tail: Record<string, unknown>): Promise<void> {
    const close = this.#count === 0 ? ']' : '\n  ]';
    const suffix = Object.keys(tail).length > 0 ? `,\n${fields(tail)}` : '';
    if (!this.#stream.write(`${close}${suffix}\n}\n`)) await once(this.#stream, 'drain');
  }
}
