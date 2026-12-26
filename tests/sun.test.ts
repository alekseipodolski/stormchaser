import { describe, expect, it } from 'bun:test';
import { hoursToUtc, julianDay, sunPosition, toJulianDay } from '../src/atmosphere/sun';
import type { LocalTime } from '../src/atmosphere/sun';

const { acos, cos, PI, sin } = Math;
const degree = PI / 180;
const kansas = { latitude: 38.5, longitude: -98.5 };

// U.S. Naval Observatory, https://aa.usno.navy.mil/api/celnav?date=2016-05-24&time=23:00:00&coords=38.5,-98.5, taken on
// 2026-12-24: UT, computed altitude and azimuth, and refraction, all in degrees. The refraction is missing below the horizon.
const observatory: [year: number, month: number, day: number, hour: number, altitude: number, azimuth: number, refraction?: number][] = [
  [2016, 5, 24, 23, 30.343427, 273.69414, 0.028481],
  [2016, 5, 24, 12, 7.114583, 68.900788, 0.124555],
  [2016, 5, 24, 18.5, 72.442823, 179.309444, 0.005322],
  [2016, 5, 25, 1.5, 2.107839, 295.395446, 0.292967],
  [2024, 12, 21, 18, 27.597542, 171.608148, 0.031877],
  [2024, 12, 21, 14.5, 6.028878, 126.518697, 0.14375],
  [2024, 3, 20, 13, 3.759406, 92.787025, 0.207039],
  [2024, 3, 20, 23, 19.750404, 253.868983, 0.04618],
  [2024, 2, 29, 20, 40.869781, 204.467483, 0.019308],
  [2007, 5, 5, 2, -6.474407, 296.553589],
  [2026, 6, 21, 18 + 35 / 60, 74.936138, 179.225439, 0.004534],
  [2026, 9, 23, 22, 27.533325, 244.937773, 0.031956],
];

// The tolerances were set before the first comparison. Meeus gives 0.01 degrees for the method; the sun is 0.53 wide.
const tolerance = 0.02;

const hours = (text: string) => Number(text.slice(0, 2)) + Number(text.slice(3)) / 60;

describe('position of the sun', () => {
  it.each(observatory)('agrees with the Naval Observatory on %i-%i-%i at %f h UT', (...row) => {
    const [year, month, day, hour, altitude, azimuth, refraction] = row;
    const sun = sunPosition(julianDay(year, month, day) + hour / 24, kansas);
    const [a, b] = [sun.elevation, altitude * degree];
    const separation = acos(Math.min(sin(a) * sin(b) + cos(a) * cos(b) * cos(sun.azimuth - azimuth * degree), 1));
    expect(separation / degree).toBeLessThan(tolerance);
    if (refraction === undefined) return;
    expect(Math.abs((sun.apparentElevation - sun.elevation) / degree - refraction)).toBeLessThan(tolerance);
  });

  // https://aa.usno.navy.mil/api/rstt/oneday, the same place, civil time in Kansas, rounded to a minute by the observatory.
  it.each([
    [2016, 5, 24, '06:15', '13:31', '20:47'],
    [2024, 12, 21, '07:48', '12:32', '17:17'],
    [2024, 3, 20, '07:37', '13:41', '19:47'],
    [2024, 3, 10, '07:52', '13:44', '19:37'], // the first day of daylight saving time
    [2024, 11, 3, '07:03', '12:18', '17:31'], // the first day without it
  ])('rises, culminates and sets within a minute on %i-%i-%i', (year, month, day, rise, noon, set) => {
    const at = (hour: number) => sunPosition(toJulianDay({ year, month, day, hour }), kansas);
    const minute = 1 / 60;
    // The observatory counts from the upper edge of the sun with 34' of refraction: the center is at -50'.
    const horizon = -50 / 60 * degree;
    expect(at(hours(rise) - minute).elevation).toBeLessThan(horizon);
    expect(at(hours(rise) + minute).elevation).toBeGreaterThan(horizon);
    expect(at(hours(set) - minute).elevation).toBeGreaterThan(horizon);
    expect(at(hours(set) + minute).elevation).toBeLessThan(horizon);
    expect(at(hours(noon) - minute).azimuth).toBeLessThan(PI);
    expect(at(hours(noon) + minute).azimuth).toBeGreaterThan(PI);
  });

  it('moves smoothly through the horizon', () => {
    const start = toJulianDay({ year: 2016, month: 5, day: 24, hour: 20 });
    const heights = Array.from({ length: 121 }, (_, i) => sunPosition(start + i / 1440, kansas).apparentElevation);
    for (const [i, height] of heights.slice(1).entries()) {
      const change = height - (heights[i] ?? NaN);
      expect(change).toBeLessThan(0);
      expect(change).toBeGreaterThan(-0.4 * degree);
    }
  });
});

describe('time in Kansas', () => {
  it('counts days like the calendar of the computer', () => {
    for (const [year, month, day] of [[1999, 12, 31], [2000, 2, 29], [2016, 5, 24], [2026, 1, 1]] as const) {
      expect(julianDay(year, month, day)).toBe(Date.UTC(year, month - 1, day) / 86_400_000 + 2_440_587.5);
    }
  });

  it('knows daylight saving time as the browser does', () => {
    const format = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'shortOffset' });
    const check = (time: LocalTime) => {
      const moment = new Date((toJulianDay(time) - 2_440_587.5) * 86_400_000);
      expect(format.format(moment)).toContain(`GMT-${hoursToUtc(time)}`);
    };
    for (const year of [2007, 2011, 2016, 2024, 2026]) {
      for (let month = 1; month <= 12; month++) {
        for (let day = 1; day <= 28; day++) check({ year, month, day, hour: 12 });
      }
    }
    check({ year: 2024, month: 3, day: 10, hour: 1.5 });
    check({ year: 2024, month: 3, day: 10, hour: 3.5 });
    check({ year: 2024, month: 11, day: 3, hour: 0.5 });
    check({ year: 2024, month: 11, day: 3, hour: 2.5 });
  });

  it('goes on after midnight', () => {
    expect(toJulianDay({ year: 2016, month: 5, day: 31, hour: 25 }))
      .toBeCloseTo(toJulianDay({ year: 2016, month: 6, day: 1, hour: 1 }), 9);
  });
});
