import { lowercaseOutsideEscapes, normalizePercentEncoding } from '../url/encoding.ts';

/** A path-segment rule as written in the config. */
export interface RuleInput {
  readonly from: string;
  readonly to: string;
}

type PatternPart =
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'param'; readonly name: string }
  | { readonly kind: 'rest'; readonly name: string };

export interface PathRule {
  readonly from: string;
  readonly to: string;
  readonly match: (segments: readonly string[]) => string[] | null;
}

const PARAM = /^:([A-Za-z_][A-Za-z0-9_]*)(\*?)$/;

function splitPattern(pattern: string): string[] {
  return pattern.split('/').filter((segment) => segment !== '');
}

function parsePart(segment: string, lowercase: boolean): PatternPart {
  const param = PARAM.exec(segment);
  if (param) {
    const [, name = '', star] = param;
    return star === '*' ? { kind: 'rest', name } : { kind: 'param', name };
  }
  // Encode the segment the way a URL parser encodes a path, so a rule can be
  // written with "Über" and still match the "%C3%9Cber" in a normalized path.
  const encoded = new URL(`/${segment}`, 'http://config.invalid').pathname.slice(1);
  const literal = normalizePercentEncoding(encoded);
  return { kind: 'literal', value: lowercase ? lowercaseOutsideEscapes(literal) : literal };
}

/**
 * Problems with a rule, as messages. Used by the config schema, so a rule
 * that compiles is known to be valid.
 */
export function ruleProblems(rule: RuleInput): string[] {
  const problems: string[] = [];
  if (!rule.from.startsWith('/')) problems.push('"from" must start with /');
  if (!rule.to.startsWith('/')) problems.push('"to" must start with /');
  const fromParts = splitPattern(rule.from).map((segment) => parsePart(segment, false));
  const names = new Set<string>();
  fromParts.forEach((part, index) => {
    if (part.kind === 'literal') {
      if (part.value.startsWith(':') || part.value.includes('*')) {
        problems.push(`"${part.value}" in "from" is not a valid parameter (use :name or :name*)`);
      }
      return;
    }
    if (names.has(part.name)) problems.push(`parameter :${part.name} is used twice in "from"`);
    names.add(part.name);
    if (part.kind === 'rest' && index !== fromParts.length - 1) {
      problems.push(`:${part.name}* must be the last segment of "from"`);
    }
  });
  for (const segment of splitPattern(rule.to)) {
    const part = parsePart(segment, false);
    if (part.kind === 'literal') {
      if (part.value.startsWith(':'))
        problems.push(`"${part.value}" in "to" is not a valid parameter`);
      continue;
    }
    if (!names.has(part.name))
      problems.push(`"to" uses :${part.name}, which "from" does not define`);
  }
  return problems;
}

/**
 * Compiles a rule such as `/blog/:year/:month/:slug` → `/resources/blog/:slug`.
 * `:name` matches one segment and `:name*` (last only) matches the rest,
 * including nothing. Literal segments are compared after the same
 * percent-encoding and case rules as normalized paths.
 */
export function compileRule(rule: RuleInput, lowercase: boolean): PathRule {
  const from = splitPattern(rule.from).map((segment) => parsePart(segment, lowercase));
  const to = splitPattern(rule.to).map((segment) => parsePart(segment, false));

  return {
    from: rule.from,
    to: rule.to,
    match(segments) {
      const params = new Map<string, string[]>();
      let position = 0;
      for (const part of from) {
        if (part.kind === 'rest') {
          params.set(part.name, segments.slice(position));
          position = segments.length;
          break;
        }
        const segment = segments[position];
        if (segment === undefined) return null;
        if (part.kind === 'literal' && part.value !== segment) return null;
        if (part.kind === 'param') params.set(part.name, [segment]);
        position++;
      }
      if (position !== segments.length) return null;
      return to.flatMap((part) =>
        part.kind === 'literal' ? [part.value] : (params.get(part.name) ?? []),
      );
    },
  };
}
