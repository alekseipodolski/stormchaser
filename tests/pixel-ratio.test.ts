import { expect, it } from 'bun:test';
import { parsePixelRatio, withPixelRatio } from '../src/debug/pixel-fields';
import { raySquare } from '../src/render/cloud';

it('reads the pixel ratio from the address', () => {
  expect(parsePixelRatio('?ratio=2')).toBe(2);
  expect(parsePixelRatio('?ratio=1.5&seed=1')).toBe(1.5);
  for (const wrong of ['', '?ratio=', '?ratio=3', '?ratio=0', '?ratio=sharp']) expect(parsePixelRatio(wrong)).toBe(1.5);
});

it('writes the pixel ratio back and keeps the rest of the address', () => {
  expect(withPixelRatio('https://example.org/a/?seed=4&ratio=1.5#x', 2)).toBe('https://example.org/a/?seed=4&ratio=2#x');
});

it('keeps one ray of the cloud for 16 pixels at both ratios', () => {
  expect([2, 1.5].map(raySquare)).toEqual([4, 4]);
});
