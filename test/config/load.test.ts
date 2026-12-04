import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, mergeConfig, parseConfig } from '../../src/config/load.ts';
import { ConfigError, ExitCode } from '../../src/errors.ts';
import { DEFAULT_USER_AGENT } from '../../src/version.ts';
import { useTempDirs } from '../helpers/temp.ts';

const tempDir = useTempDirs();

describe('parseConfig', () => {
  it('fills in defaults for an empty config', () => {
    const config = parseConfig({});
    expect(config.http).toMatchObject({
      userAgent: DEFAULT_USER_AGENT,
      concurrency: 4,
      delayMs: 250,
      retries: 2,
    });
    expect(config.normalize.trailingSlash).toBe('strip');
    expect(config.normalize.query.drop).toContain('utm_*');
  });

  it('uses a generic default user agent with no contact details', () => {
    expect(DEFAULT_USER_AGENT).toMatch(/^redirect-mapper\/\d+\.\d+\.\d+$/);
    expect(DEFAULT_USER_AGENT).not.toContain('@');
  });

  it('rejects unknown keys so typos are caught', () => {
    expect(() => parseConfig({ http: { concurency: 2 } })).toThrow(/concurency/);
  });

  it('rejects out-of-range values', () => {
    expect(() => parseConfig({ http: { concurrency: 0 } })).toThrow(ConfigError);
  });

  it('rejects locale rewrites that would apply to their own output', () => {
    expect(() => parseConfig({ normalize: { localePrefixes: { '/de/': '/de/de/' } } })).toThrow(
      /would apply again/,
    );
    expect(() =>
      parseConfig({ normalize: { localePrefixes: { '/de/': '/at/', '/at/': '/de-at/' } } }),
    ).toThrow(/would apply again/);
    expect(() =>
      parseConfig({
        normalize: { localePrefixes: { '/de/': '/de-de/', '/de-de/old/': '/de-de/' } },
      }),
    ).toThrow(/could apply again/);
    expect(() =>
      parseConfig({
        normalize: { localePrefixes: { '/en/': '/', '/en-us/': '/', '/de/': '/de-de/' } },
      }),
    ).not.toThrow();
  });

  it('rejects a locale rewrite of the root path', () => {
    expect(() => parseConfig({ normalize: { localePrefixes: { '/': '/en/' } } })).toThrow(
      /root path/,
    );
  });

  it('compares locale prefixes case-insensitively when lowercase is on', () => {
    expect(() => parseConfig({ normalize: { localePrefixes: { '/de/': '/DE/x/' } } })).toThrow(
      /would apply again/,
    );
    expect(() =>
      parseConfig({ normalize: { lowercase: false, localePrefixes: { '/de/': '/DE/x/' } } }),
    ).not.toThrow();
  });

  it('rejects host alias chains', () => {
    expect(() =>
      parseConfig({
        normalize: { hostAliases: { 'a.example': 'b.example', 'b.example': 'c.example' } },
      }),
    ).toThrow(/itself an alias/);
  });

  it('rejects hosts that are not hosts', () => {
    expect(() =>
      parseConfig({ normalize: { hostAliases: { 'a.example/path': 'b.example' } } }),
    ).toThrow(/not a valid host/);
  });
});

describe('mergeConfig', () => {
  it('merges nested objects and lets overrides win', () => {
    expect(
      mergeConfig(
        { http: { concurrency: 2, delayMs: 100 } },
        { http: { concurrency: 8, retries: undefined } },
      ),
    ).toEqual({ http: { concurrency: 8, delayMs: 100 } });
  });

  it('replaces arrays instead of concatenating them', () => {
    expect(mergeConfig({ a: [1, 2] }, { a: [3] })).toEqual({ a: [3] });
  });
});

describe('loadConfig', () => {
  it('uses defaults when there is no config file', async () => {
    const cwd = await tempDir();
    const loaded = await loadConfig({ cwd });
    expect(loaded.source).toBeNull();
    expect(loaded.config.http.concurrency).toBe(4);
  });

  it('finds redirect-mapper.config.json in the working directory', async () => {
    const cwd = await tempDir();
    await writeFile(
      path.join(cwd, 'redirect-mapper.config.json'),
      JSON.stringify({ http: { delayMs: 0 } }),
    );
    const loaded = await loadConfig({ cwd });
    expect(loaded.source).toBe(path.join(cwd, 'redirect-mapper.config.json'));
    expect(loaded.config.http.delayMs).toBe(0);
  });

  it('applies overrides on top of the file and validates them', async () => {
    const cwd = await tempDir();
    await writeFile(
      path.join(cwd, 'custom.json'),
      JSON.stringify({ http: { delayMs: 0, concurrency: 2 } }),
    );
    const loaded = await loadConfig({
      cwd,
      configPath: 'custom.json',
      overrides: { http: { concurrency: 6 } },
    });
    expect(loaded.config.http).toMatchObject({ delayMs: 0, concurrency: 6 });
    await expect(loadConfig({ cwd, overrides: { http: { concurrency: 1000 } } })).rejects.toThrow(
      ConfigError,
    );
  });

  it('reports invalid JSON and missing files as usage errors', async () => {
    const cwd = await tempDir();
    await writeFile(path.join(cwd, 'broken.json'), '{ "http": ');
    await expect(loadConfig({ cwd, configPath: 'broken.json' })).rejects.toThrow(/not valid JSON/);
    const error = await loadConfig({ cwd, configPath: 'missing.json' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).exitCode).toBe(ExitCode.Usage);
  });

  it('requires a JSON object', async () => {
    const cwd = await tempDir();
    await writeFile(path.join(cwd, 'list.json'), '[]');
    await expect(loadConfig({ cwd, configPath: 'list.json' })).rejects.toThrow(/JSON object/);
  });
});
