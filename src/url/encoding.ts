const ESCAPE = /%([0-9A-Fa-f]{2})/g;
const ESCAPE_SPLIT = /(%[0-9A-Fa-f]{2})/;
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

/**
 * Normalizes percent-encoding as described in RFC 3986 section 6.2.2.2:
 * escapes of unreserved characters are decoded, and the hex digits of every
 * other escape are uppercased. Malformed escapes such as `%zz` are left alone.
 */
export function normalizePercentEncoding(value: string): string {
  return value.replace(ESCAPE, (_match, hex: string) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16));
    return UNRESERVED.test(char) ? char : `%${hex.toUpperCase()}`;
  });
}

/**
 * Lowercases ASCII letters outside percent-escapes. Escapes keep their
 * uppercase hex digits so the result stays in normalized form.
 */
export function lowercaseOutsideEscapes(value: string): string {
  return value
    .split(ESCAPE_SPLIT)
    .map((part, index) => (index % 2 === 1 ? part : part.toLowerCase()))
    .join('');
}

/**
 * Decodes a query-string key for comparison. Falls back to the raw value when
 * it contains malformed escapes.
 */
export function decodeQueryComponent(value: string): string {
  try {
    return decodeURIComponent(value.replaceAll('+', ' '));
  } catch {
    return value;
  }
}
