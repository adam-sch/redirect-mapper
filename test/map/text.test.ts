import { describe, expect, it } from 'vitest';
import { foldSlug, isDistinctiveSlug } from '../../src/map/text.ts';

describe('foldSlug', () => {
  it.each([
    ['cafe-launch-notes', 'cafe-launch-notes'],
    ['caf%C3%A9-launch-notes', 'cafe-launch-notes'],
    ['caf%c3%a9-launch-notes', 'cafe-launch-notes'],
    ['Cafe_Launch_Notes', 'cafe-launch-notes'],
    ['cafe-launch-notes.html', 'cafe-launch-notes'],
    ['--Über--uns--', 'uber-uns'],
    ['100%zz', '100-zz'],
  ])('%s becomes %s', (input, expected) => {
    expect(foldSlug(input)).toBe(expected);
  });
});

describe('isDistinctiveSlug', () => {
  it.each([
    ['pricing', true],
    ['v10', true],
    ['2', false],
    ['2024', false],
    ['en', false],
  ])('%s: %s', (slug, expected) => {
    expect(isDistinctiveSlug(slug)).toBe(expected);
  });
});
