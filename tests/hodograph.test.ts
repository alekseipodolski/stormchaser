import { describe, expect, it } from 'bun:test';
import { generateSounding, hodographWind } from '../src/atmosphere/hodograph';
import { weismanKlemp } from '../src/atmosphere/profile';

describe('hodograph', () => {
  const hodograph = { u0: -2, v0: 6, L: 8, S: 14 };

  it('turns by a quarter circle up to 2 km, goes straight above and is constant from 8 km', () => {
    const expected = [[0, -2, 6], [1000, 6 - 8 * Math.SQRT1_2, 6 + 8 * Math.SQRT1_2], [2000, 6, 14], [6000, 20, 14],
      [8000, 27, 14], [15_000, 27, 14]] as const;
    for (const [z, u, v] of expected) {
      const wind = hodographWind(hodograph, z);
      expect(wind[0]).toBeCloseTo(u, 12);
      expect(wind[1]).toBeCloseTo(v, 12);
    }
  });

  it('adds the wind to the profile and changes nothing else', () => {
    const { u, v, ...rest } = generateSounding({ qv0: 0.014, hodograph });
    const { u: _u, v: _v, ...profile } = weismanKlemp(0.014);
    expect(rest).toEqual(profile);
    expect([u[120], v[120]]).toEqual([...hodographWind(hodograph, 6000)]);
  });
});
