import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.ts';
import { ExitCode } from '../../src/errors.ts';
import { VERSION } from '../../src/version.ts';
import { captureIo } from '../helpers/io.ts';
import { useTempDirs } from '../helpers/temp.ts';

const tempDir = useTempDirs();

describe('cli', () => {
  it('prints the version', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['--version'], io)).toBe(ExitCode.Ok);
    expect(io.out().trim()).toBe(VERSION);
  });

  it('prints help with exit code 0', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['--help'], io)).toBe(ExitCode.Ok);
    expect(io.out()).toContain('Usage: redirect-mapper');
  });

  it('exits with the usage code for unknown commands and options', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['nope'], io)).toBe(ExitCode.Usage);
    expect(await run(['config', '--nope'], io)).toBe(ExitCode.Usage);
    expect(io.err()).toContain('unknown');
  });

  it('prints the effective config as JSON', async () => {
    const cwd = await tempDir();
    await writeFile(
      path.join(cwd, 'redirect-mapper.config.json'),
      JSON.stringify({ http: { delayMs: 0 } }),
    );
    const io = captureIo(cwd);
    expect(await run(['config'], io)).toBe(ExitCode.Ok);
    const printed = JSON.parse(io.out()) as { http: { delayMs: number; concurrency: number } };
    expect(printed.http).toMatchObject({ delayMs: 0, concurrency: 4 });
    expect(io.err()).toContain('Config file:');
  });

  it('prints the JSON Schema', async () => {
    const io = captureIo(await tempDir());
    expect(await run(['config', '--schema'], io)).toBe(ExitCode.Ok);
    expect(JSON.parse(io.out())).toHaveProperty('properties.http');
  });

  it('reports config errors with the usage exit code', async () => {
    const cwd = await tempDir();
    await writeFile(path.join(cwd, 'bad.json'), JSON.stringify({ http: { concurrency: -1 } }));
    const io = captureIo(cwd);
    expect(await run(['--config', 'bad.json', 'config'], io)).toBe(ExitCode.Usage);
    expect(io.err()).toMatch(/error: Invalid config/);
    expect(io.err()).toContain('http.concurrency');
  });
});
