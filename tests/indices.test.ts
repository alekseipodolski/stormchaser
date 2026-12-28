import { describe, expect, it } from 'bun:test';
import golden from '../reference/golden.json';
import { generateSounding } from '../src/atmosphere/hodograph';
import { bulkShear6, bunkersRight, dayIndices, significantTornadoParameter, stormRelativeHelicity } from '../src/atmosphere/indices';
import { liftParcel } from '../src/atmosphere/parcel';
import { weismanKlemp } from '../src/atmosphere/profile';
import type { Sounding, Vec2 } from '../src/atmosphere/types';
import { hodographs, startDay } from '../src/config/day';
import { expectShare, expectWithin, keepLevels } from './helpers/soundings';

const cases = golden.wind.map((row) => ({ ...row, hodograph: hodographs[row.name as keyof typeof hodographs] }));

function expectMotion([u, v]: Vec2, [expectedU = NaN, expectedV = NaN]: readonly number[], distance: number): void {
  expectWithin(Math.hypot(u - expectedU, v - expectedV), 0, distance);
}

/** The profile of the start day with another wind. */
function withWind(wind: (z: number) => Vec2): Sounding {
  const profile = weismanKlemp(startDay.qv0);
  return { ...profile, u: profile.z.map((z) => wind(z)[0]), v: profile.z.map((z) => wind(z)[1]) };
}

// The tolerances are those of docs/SPEC.md section 4. The reference uses the profile with 14 g/kg for the wind.
describe.each(cases)('indices of the $name hodograph', ({ hodograph, shear6, srh1, srh3, motion, stp, metpy }) => {
  const sounding = generateSounding({ qv0: 0.014, hodograph });
  const result = dayIndices(sounding);

  it('agree with the reference calculation', () => {
    expectShare(result.shear6, shear6, 0.005);
    expectShare(result.srh1, srh1, 0.005);
    expectShare(result.srh3, srh3, 0.005);
    result.motion.forEach((speed, i) => expectShare(speed, motion[i] ?? NaN, 0.005));
  });

  it('agree with MetPy', () => {
    // MetPy got the storm motion of the reference for SRH.
    expectShare(result.srh1, metpy.srh1, 0.025);
    expectShare(result.srh3, metpy.srh3, 0.025);
    expectMotion(result.motion, metpy.motion, 0.6);
  });

  it.each(Object.entries(stp))('have the STP of the reference with %s kg/kg at the ground', (qv0, expected) => {
    expectShare(dayIndices(generateSounding({ qv0: Number(qv0), hodograph })).stp, expected, 0.005);
  });

  it('are nearly the same on uneven levels that miss the bounds of the layers', () => {
    // Gaps of 100 to 250 m up to 3 km, then of 250 to 600 m, and none of the heights that bound a layer.
    // Chords replace the arc of the hodograph: a gap of 250 m, an angle of 0.2, cuts 0.2² / 6 = 0.7% off its sector.
    // Hence 1% for SRH. Without interpolation at 1 km the error of SRH1 is 9 to 11%.
    const bounds = [500, 1000, 3000, 5500, 6000].map((height) => height / 50);
    const kept = new Set<number>();
    for (let i = 0, n = 0; i <= 300; n++) {
      if (!bounds.includes(i)) kept.add(i);
      i += (i < 60 ? [2, 3, 4] : [5, 8, 12])[n % 3] ?? NaN;
    }
    const uneven = dayIndices(keepLevels(sounding, (i) => kept.has(i)));
    expectShare(uneven.shear6, shear6, 0.005);
    expectShare(uneven.srh1, srh1, 0.01);
    expectShare(uneven.srh3, srh3, 0.01);
    expectMotion(uneven.motion, motion, 0.02);
  });
});

describe('dayIndices', () => {
  const sounding = generateSounding(startDay);

  it('includes the results of the parcel ascent', () => {
    expect(dayIndices(sounding)).toMatchObject(liftParcel(sounding));
  });

  it('needs levels from the ground to 6 km', () => {
    const { motion, srh3, shear6 } = dayIndices(sounding);
    expect(dayIndices(keepLevels(sounding, (i) => i <= 120))).toMatchObject({ motion, srh3, shear6 });
    expect(() => dayIndices(keepLevels(sounding, (i) => i < 120))).toThrow(RangeError);
    expect(() => dayIndices(keepLevels(sounding, (i) => i > 0))).toThrow(RangeError);
    expect(() => dayIndices(keepLevels(sounding, () => false))).toThrow(RangeError);
  });
});

describe('bunkersRight', () => {
  it.each([[1, 0], [0, 1], [-1, 0], [0, -1], [0.6, -0.8]] as const)(
    'moves the storm 7.5 m/s to the right of a shear toward %d east, %d north', (east, north) => {
      // The hodograph is a straight line through (3, 5), so the mean wind is on it.
      const [u, v] = bunkersRight(withWind((z) => [3 + east * z / 300, 5 + north * z / 300]));
      expect(north * (u - 3) - east * (v - 5)).toBeCloseTo(7.5, 9);
    });

  it('moves the storm with the mean wind when there is no shear', () => {
    // Rounding leaves a shear of about 1e-15 m/s here, which must not get a direction.
    const calm = dayIndices(withWind(() => [-3, 7.3]));
    expectMotion(calm.motion, [-3, 7.3], 1e-9);
    expect(calm).toMatchObject({ shear6: 0, stp: 0 });
    expectWithin(calm.srh1, 0, 1e-9);
    expectWithin(calm.srh3, 0, 1e-9);
  });
});

describe('stormRelativeHelicity', () => {
  it('is positive when the wind turns clockwise with height and negative when it turns the other way', () => {
    // Twice the area of a sector with a radius of 10 m/s and an angle of 0.5.
    const clockwise = withWind((z) => [10 * Math.sin(z / 2000), 10 * Math.cos(z / 2000)]);
    const counterclockwise = withWind((z) => [10 * Math.sin(z / 2000), -10 * Math.cos(z / 2000)]);
    expect(stormRelativeHelicity(clockwise, [0, 0], 1000)).toBeCloseTo(50, 1);
    expect(stormRelativeHelicity(counterclockwise, [0, 0], 1000)).toBeCloseTo(-50, 1);
  });
});

describe('bulkShear6', () => {
  it('is the wind at 6 km relative to the ground, not to the layers around them', () => {
    expect(bulkShear6(withWind((z) => [z < 50 ? 2 : 5, z === 6000 ? 9 : 5]))).toBe(5);
  });
});

describe('significantTornadoParameter', () => {
  const unit = { cape: 1500, cin: -50, lcl: 1000, srh1: 150, shear6: 20 };
  const stp = (changes: Partial<typeof unit>) => significantTornadoParameter({ ...unit, ...changes });

  it('is 1 when every term is 1', () => {
    expect(stp({})).toBe(1);
  });

  it('is 0 with a shear below 12.5 m/s and does not grow above 30 m/s', () => {
    expect(stp({ shear6: 12.499 })).toBe(0);
    expect(stp({ shear6: 12.5 })).toBe(0.625);
    expect(stp({ shear6: 30 })).toBe(1.5);
    expect(stp({ shear6: 45 })).toBe(1.5);
  });

  it('limits the cloud base term to 1 below 1000 m and to 0 above 2000 m', () => {
    expect(stp({ lcl: 300 })).toBe(1);
    expect(stp({ lcl: 1500 })).toBe(0.5);
    expect(stp({ lcl: 2500 })).toBe(0);
  });

  it('limits the CIN term to 1 above -50 J/kg and to 0 below -200 J/kg', () => {
    expect(stp({ cin: 0 })).toBe(1);
    expect(stp({ cin: -125 })).toBe(0.5);
    expect(stp({ cin: -300 })).toBe(0);
  });

  it('is not negative', () => {
    expect(stp({ srh1: -100 })).toBe(0);
  });
});
