// Serves a fixture site for manual runs, for example:
//   node fixtures/acme-cloud/serve.ts --site old --port 4100
//   node fixtures/acme-cloud/serve.ts --site new --port 4200
//   node fixtures/acme-cloud/serve.ts --site new --port 4200 --redirects redirects.csv
import { parseArgs } from 'node:util';
import type { Scale } from './catalog.ts';
import { loadRedirectRules } from './redirects.ts';
import { startFixtureServer } from './server.ts';

const { values } = parseArgs({
  options: {
    site: { type: 'string', default: 'old' },
    scale: { type: 'string', default: 'full' },
    count: { type: 'string', default: '10000' },
    port: { type: 'string', default: '4100' },
    host: { type: 'string', default: '127.0.0.1' },
    redirects: { type: 'string' },
  },
});

if (!['old', 'new', 'large'].includes(values.site) || !['full', 'small'].includes(values.scale)) {
  process.stderr.write(
    'Usage: serve.ts --site old|new|large [--scale full|small] [--count N] [--port N]\n' +
      '                [--redirects export.csv]\n',
  );
  process.exit(2);
}

const server = await startFixtureServer({
  site: values.site as 'old' | 'new' | 'large',
  scale: values.scale as Scale,
  count: Number(values.count),
  port: Number(values.port),
  host: values.host,
  ...(values.redirects !== undefined && { redirects: loadRedirectRules(values.redirects) }),
});
process.stdout.write(
  `Acme Cloud fixture (${values.site}) on ${server.origin}\n` +
    `  sitemap: ${server.origin}/sitemap.xml\n` +
    `  ${String(server.site.routes.size)} routes` +
    (values.redirects === undefined ? '' : `, redirects from ${values.redirects}`) +
    '. Press Ctrl+C to stop.\n',
);

const stop = (): void => {
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
