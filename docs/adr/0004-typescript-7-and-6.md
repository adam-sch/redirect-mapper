# 4. TypeScript 7 for builds, TypeScript 6 for linting

- Status: accepted
- Date: 2026-12-04

## Context

TypeScript 7.0, the native compiler, is the current release. It has no programmatic API yet; one is expected in 7.1. typescript-eslint's type-aware rules need that API, and typescript-eslint 8 supports TypeScript up to 6.0.

## Decision

Follow the [TypeScript 7.0 release notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/):

```json
"@typescript/native": "npm:typescript@^7.0.2",
"typescript": "npm:@typescript/typescript6@^6.0.2"
```

`tsc` (typecheck and build) runs TypeScript 7. typescript-eslint loads the `typescript` package, which is the TypeScript 6 API. A `pnpm.peerDependencyRules` entry silences a peer warning: typescript-estree has an optional, experimental backend for TypeScript 7.1 under the same `@typescript/native` name, which 7.0.2 does not satisfy. That backend is only used when enabled explicitly.

The tsconfig uses only options both versions accept: `module` and `moduleResolution` `nodenext`, `erasableSyntaxOnly`, and `rewriteRelativeImportExtensions`. Sources import `.ts` files directly, so Node can run the fixture server and scripts without a build step.

## Consequences

- Two TypeScript versions are installed. When typescript-eslint supports TypeScript 7, the alias can go.
- Lint and typecheck could disagree in rare cases. CI runs both.
