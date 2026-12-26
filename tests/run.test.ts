import { describe, expect, it } from 'bun:test';
import golden from '../reference/golden.json';
import { hodographs, moistureOfDays, startDay } from '../src/config/day';
import { createRun, dayWith, isOvercast, isWrapped, moistureOf, defaultSeed, parseSeed, withSeed } from '../src/game/run';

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
    expect(dayWith(run, 7)).toEqual(createRun('?seed=7').day);
    run.day.qv0 = 0.008;
    run.day.wrapped = !isWrapped(42);
    expect(dayWith(run, 7)).toMatchObject({ qv0: 0.008, wrapped: !isWrapped(42) });
  });

  it('is the usual one for the seeds of the pictures and links made before', () => {
    expect([1, 17].map(moistureOf)).toEqual([startDay.qv0, startDay.qv0]);
  });
});

const share = (from: readonly number[]) => from.filter(isWrapped).length / from.length;

describe('a tornado wrapped in rain', () => {
  it('comes on a quarter of the days, more often on moist ones', () => {
    const seeds = Array.from({ length: 4000 }, (_, seed) => seed);
    expect(share(seeds)).toBeCloseTo(0.25, 1);
    expect(share(seeds.filter((seed) => moistureOf(seed) > 0.0145))).toBeGreaterThan(2 * share(seeds.filter((seed) => moistureOf(seed) < 0.0135)));
    expect([1, 17].some(isWrapped)).toBe(false);
  });

  it('can be chosen in the address', () => {
    expect(createRun('?rain=wrapped').day.wrapped).toBe(true);
    const wrapped = Array.from({ length: 50 }, (_, seed) => seed).find(isWrapped);
    expect(createRun(`?seed=${wrapped}`).day.wrapped).toBe(true);
    expect(createRun(`?seed=${wrapped}&rain=open`).day.wrapped).toBe(false);
  });
});

const shareOf = (from: readonly number[]) => from.filter(isOvercast).length / from.length;

describe('an overcast day', () => {
  it('is one in eight, more often a moist one', () => {
    const seeds = Array.from({ length: 4000 }, (_, seed) => seed);
    expect(Math.abs(shareOf(seeds) - 1 / 8)).toBeLessThan(0.02);
    expect(shareOf(seeds.filter((seed) => moistureOf(seed) > 0.0145))).toBeGreaterThan(2 * shareOf(seeds.filter((seed) => moistureOf(seed) < 0.0135)));
    expect([1, 17].some(isOvercast)).toBe(false);
  });

  it('can be chosen in the address and by hand', () => {
    expect(createRun('?sky=overcast').day.overcast).toBe(true);
    const seed = Array.from({ length: 100 }, (_, i) => i).find(isOvercast) ?? NaN;
    expect(createRun(`?seed=${seed}`).day.overcast).toBe(true);
    const open = createRun(`?seed=${seed}&sky=open`);
    expect(open.day.overcast).toBe(false);
    expect(dayWith(open, seed + 1).overcast).toBe(false);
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
