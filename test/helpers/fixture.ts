import { afterAll, beforeAll } from 'vitest';
import { startFixtureServer } from '../../fixtures/acme-cloud/server.ts';
import type { FixtureServer, FixtureServerOptions } from '../../fixtures/acme-cloud/server.ts';
import { parseConfig } from '../../src/config/load.ts';
import type { Config, ConfigInput } from '../../src/config/schema.ts';
import { mergeConfig } from '../../src/config/load.ts';

/** Starts a fixture server before the tests in the file and stops it after. */
export function useFixtureServer(options: FixtureServerOptions): () => FixtureServer {
  let server: FixtureServer | undefined;
  beforeAll(async () => {
    server = await startFixtureServer(options);
  });
  afterAll(async () => {
    await server?.close();
  });
  return () => {
    if (!server) throw new Error('fixture server not started');
    return server;
  };
}

export const TEST_USER_AGENT = 'redirect-mapper-test/1.0';

/** Config for tests: no delay, short timeouts and backoff, a fixed user agent. */
export function testConfig(overrides: ConfigInput = {}): Config {
  const base = {
    http: {
      userAgent: TEST_USER_AGENT,
      concurrency: 6,
      delayMs: 0,
      timeoutMs: 500,
      retries: 2,
      retryBaseDelayMs: 10,
    },
  };
  return parseConfig(mergeConfig(base, overrides));
}

/** Replaces the random fixture origin so outputs can be compared across runs. */
export function stableOrigin(text: string, server: FixtureServer, replacement: string): string {
  return text.replaceAll(server.origin, replacement);
}
