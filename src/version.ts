import { createRequire } from 'node:module';

interface PackageJson {
  readonly name: string;
  readonly version: string;
}

// Resolves to the package root from both src/ (tests) and dist/ (built CLI).
const pkg = createRequire(import.meta.url)('../package.json') as PackageJson;

export const TOOL_NAME = pkg.name;
export const VERSION = pkg.version;
export const DEFAULT_USER_AGENT = `${TOOL_NAME}/${VERSION}`;
