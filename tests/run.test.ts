import { describe, expect, it } from 'vitest';
import golden from '../reference/golden.json';
import { hodographs, moistureOfDays, startDay } from '../src/config/day';
import { createRun, moistureOf, moistureWith, defaultSeed, parseSeed, withSeed } from '../src/game/run';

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

describe('moisture of the day', () => {
  const days = Array.from({ length: 4000 }, (_, seed) => moistureOf(seed));

  it('comes from the seed, and the usual day most often', () => {
    const total = moistureOfDays.reduce((sum, { share }) => sum + share, 0);
    for (const { qv0, share } of moistureOfDays) {
      expect(days.filter((day) => day === qv0).length / days.length).toBeCloseTo(share / total, 1);
    }
    expect(moistureOf(42)).toBe(moistureOf(42));
  });

  it('goes with the seed until it is changed by hand', () => {
    const run = createRun('?seed=42');
    expect(moistureWith(run, 7)).toBe(moistureOf(7));
    run.day.qv0 = 0.008;
    expect(moistureWith(run, 7)).toBe(0.008);
  });

  it('is the usual one for the seeds of the pictures and links made before', () => {
    expect([1, 17].map(moistureOf)).toEqual([startDay.qv0, startDay.qv0]);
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
