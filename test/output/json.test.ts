import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { JsonStreamWriter } from '../../src/output/json.ts';

async function write(
  items: unknown[],
  head: Record<string, unknown>,
  tail: Record<string, unknown>,
) {
  const stream = new PassThrough();
  let text = '';
  stream.on('data', (chunk: Buffer) => (text += chunk.toString()));
  const writer = new JsonStreamWriter<unknown>(stream, head, 'items');
  for (const item of items) await writer.write(item);
  await writer.finish(tail);
  stream.end();
  return text;
}

describe('JsonStreamWriter', () => {
  it('produces one valid JSON document', async () => {
    const text = await write(
      [{ a: 1 }, { b: [2, 3] }],
      { kind: 'test', nested: { x: true } },
      { total: 2 },
    );
    expect(JSON.parse(text)).toEqual({
      kind: 'test',
      nested: { x: true },
      items: [{ a: 1 }, { b: [2, 3] }],
      total: 2,
    });
    // One item per line keeps large files diff- and grep-friendly.
    expect(text).toContain('\n    {"a":1},\n    {"b":[2,3]}\n  ]');
  });

  it('handles an empty array and empty head or tail', async () => {
    expect(JSON.parse(await write([], {}, {}))).toEqual({ items: [] });
  });
});
