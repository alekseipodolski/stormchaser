import { describe, expect, it } from 'bun:test';
import { saturationMixingRatio, saturationPressure, virtualTemperature } from '../src/atmosphere/moisture';
import { meltingLevel, weismanKlemp } from '../src/atmosphere/profile';

describe('moisture', () => {
  it('has the saturation pressure of Bolton at the freezing point', () => {
    expect(saturationPressure(273.15)).toBe(611.2);
  });

  it('makes moist air lighter than dry air', () => {
    expect(virtualTemperature(300, 0)).toBe(300);
    expect(virtualTemperature(300, 0.014)).toBeCloseTo(300 * (1 + 0.608 * 0.014), 1); // the usual approximation
  });
});

describe('weismanKlemp', () => {
  const { z, p, t, qv, u, v } = weismanKlemp(0.014);
  const levels = Array.from(z, (height, i) => ({ z: height, p: p[i] ?? NaN, t: t[i] ?? NaN, qv: qv[i] ?? NaN }));

  it('has a level every 50 m up to 15 km and leaves the wind at zero', () => {
    expect(levels.map((level) => level.z)).toEqual(Array.from({ length: 301 }, (_, i) => i * 50));
    expect([p, t, qv, u, v].map((values) => values.length)).toEqual([301, 301, 301, 301, 301]);
    expect([...u, ...v].every((speed) => speed === 0)).toBe(true);
  });

  it('starts at 300 K and 1000 hPa and reaches 343 K of potential temperature at 12 km', () => {
    expect(levels[0]).toEqual({ z: 0, p: 1e5, t: 300, qv: 0.014 });
    const tropopause = levels.find((level) => level.z === 12_000) ?? { p: NaN, t: NaN };
    expect(tropopause.t * (1e5 / tropopause.p) ** (287.04 / 1005)).toBeCloseTo(343, 6);
  });

  it('has a relative humidity of 1 - 3/4 (z / 12 km)^(5/4) above the moist layer and 1/4 above 12 km', () => {
    const humidity = levels.map((level) => level.qv / saturationMixingRatio(level.t, level.p));
    expect(humidity[6000 / 50]).toBeCloseTo(1 - 0.75 * 0.5 ** 1.25, 3);
    expect(humidity[12_000 / 50]).toBeCloseTo(0.25, 3);
    expect(humidity[15_000 / 50]).toBeCloseTo(0.25, 3);
  });

  it('is in hydrostatic balance', () => {
    for (const [i, level] of levels.entries()) {
      const above = levels[i + 1];
      if (!above) continue;
      const [density, densityAbove] = [level, above].map((a) => a.p / (287.04 * virtualTemperature(a.t, a.qv)));
      const weight = 9.81 * 50 * ((density ?? NaN) + (densityAbove ?? NaN)) / 2;
      expect((level.p - above.p) / weight).toBeCloseTo(1, 3);
    }
  });
});

describe('meltingLevel', () => {
  const z = Float64Array.of(0, 1000, 2000);
  it('finds 0 °C between two levels, also at the ends', () => {
    expect(meltingLevel({ z, t: Float64Array.of(283.15, 275.15, 271.15) })).toBeCloseTo(1500, 6);
    expect(meltingLevel({ z, t: Float64Array.of(270, 280, 260) })).toBe(0);
    expect(meltingLevel({ z, t: Float64Array.of(300, 290, 280) })).toBe(2000);
  });

  it('lies about 4 km over the ground on a generated day', () => {
    expect(meltingLevel(weismanKlemp(0.014))).toBeGreaterThan(3500);
    expect(meltingLevel(weismanKlemp(0.014))).toBeLessThan(4500);
  });
});
