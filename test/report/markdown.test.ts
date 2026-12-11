import { describe, expect, it } from 'vitest';
import { codeSpan, escapeCell } from '../../src/report/markdown.ts';

describe('escapeCell', () => {
  it('escapes Markdown syntax and table pipes from untrusted page text', () => {
    expect(escapeCell('Pricing | Acme *Cloud* [beta]')).toBe(
      'Pricing \\| Acme \\*Cloud\\* \\[beta\\]',
    );
    expect(escapeCell('<script>alert(1)</script>')).toBe('\\<script\\>alert(1)\\</script\\>');
    expect(escapeCell('two\nlines')).toBe('two lines');
  });
});

describe('codeSpan', () => {
  it('wraps text in backticks and escapes pipes', () => {
    expect(codeSpan('/a|b')).toBe('`/a\\|b`');
  });

  it('uses a longer fence when the text contains backticks', () => {
    expect(codeSpan('/a`b')).toBe('``/a`b``');
    expect(codeSpan('`x')).toBe('`` `x ``');
  });
});
