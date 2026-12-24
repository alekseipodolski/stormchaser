import { describe, expect, it } from 'vitest';
import golden from '../reference/golden.json';
import { hodographs, startDay } from '../src/config/day';
import { createRun, defaultSeed, parseSeed, withSeed } from '../src/game/run';

describe('seed', () => {
  it.each([['0', 0], ['42', 42], ['007', 7], ['4294967295', 4294967295]])('reads %s', (text, seed) => {
    expect(parseSeed(text)).toBe(seed);
  });

  it.each(['', ' 1', '-1', '1.5', '1e3', '0x10', 'storm', '4294967296'])('rejects "%s"', (text) => {
    expect(parseSeed(text)).toBeNull();
  });

  it('comes from the address', () => {
    expect(createRun('?renderer=webgl&seed=42').seed).toBe(42);
    expect(createRun('').seed).toBe(defaultSeed);
    expect(createRun('?seed=1.5').seed).toBe(defaultSeed);
  });

  it('replaces the seed in the address and keeps the rest', () => {
    expect(withSeed('https://example.com/stormchaser/?renderer=webgl&seed=1#top', 42))
      .toBe('https://example.com/stormchaser/?renderer=webgl&seed=42#top');
  });
});

describe('generated day', () => {
  it('has the hodographs of the reference calculation', () => {
    const reference = golden.wind.map(({ name, params: { sfc: [u0, v0], L, S } }) => [name, { u0, v0, L, S }]);
    expect(hodographs).toEqual(Object.fromEntries(reference));
  });

  it('can be changed without changing the initial values', () => {
    const { day } = createRun('');
    expect(day).toEqual(startDay);
    day.hodograph.L = 0;
    expect(createRun('').day).toEqual(startDay);
  });
});
