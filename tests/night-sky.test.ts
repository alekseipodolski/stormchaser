import { describe, expect, it } from 'bun:test';
import { moonPosition } from '../src/atmosphere/moon';
import { planetPositions } from '../src/atmosphere/planets';
import { starTable } from '../src/atmosphere/star-table';
import { brighterThanFaintest, faintestShown, starPositions, throughAir } from '../src/atmosphere/stars';
import { julianDay, separation, sunPosition, toJulianDay } from '../src/atmosphere/sun';
import type { SkyPosition } from '../src/atmosphere/sun';

const degree = Math.PI / 180;
const kansas = { latitude: 38.5, longitude: -98.5 };

/** Julian day of an hour in Kansas on the evening of 21 May 2016. From 24 on it is 22 May. */
const evening = (hour: number) => toJulianDay({ year: 2016, month: 5, day: 21, hour });
const at = (azimuth: number, elevation: number): SkyPosition =>
  ({ azimuth: azimuth * degree, elevation: elevation * degree, apparentElevation: elevation * degree });

/** The sun, the moon, a planet or a star at an hour of that evening. */
function body(name: string, hour: number) {
  const julian = evening(hour);
  if (name === 'Sun') return sunPosition(julian, kansas);
  if (name === 'Moon') return moonPosition(julian, kansas);
  return light(name, hour);
}

function light(name: string, hour: number) {
  const found = [...planetPositions(evening(hour), kansas), ...starPositions(evening(hour), kansas)].find((one) => one.name === name);
  if (!found) throw new Error(`There is no ${name}.`);
  return found;
}

const margin = (name: string, hour: number, overhead?: number) =>
  brighterThanFaintest(light(name, hour), sunPosition(evening(hour), kansas), moonPosition(evening(hour), kansas), overhead);

// The reference values and their limits are those of the astronomer of 2026-12-28, made before this code. Places without refraction, as seen from
// 38.5 N, 98.5 W. Sources: moon, planets and sun from NASA/JPL Horizons, https://ssd.jpl.nasa.gov; stars from the U.S. Naval Observatory,
// https://aa.usno.navy.mil/data/celnav.
const limit = 0.1; // degrees

describe('the sky of the night of the game', () => {
  it.each([
    ['Moon', 21.5, 119.29, 8.32], ['Moon', 23, 136.02, 21.79], ['Moon', 26, 181.96, 34.22],
    ['Mars', 22, 130.72, 12.06], ['Saturn', 24, 143.56, 21.82], ['Jupiter', 21, 192.14, 58.68], ['Sun', 21.5, 304.73, -8.48],
    ['Arcturus', 24, 187.51, 70.46], ['Vega', 22, 56.6, 21.18], ['Antares', 24, 150.97, 18.91], ['Capella', 22, 316.16, 16.68],
    ['Polaris', 22, 359.5, 37.96], ['Eltanin', 22, 47.68, 33.37], ['Alphecca', 22, 92.36, 49], ['Kochab', 22, 14.69, 50.55],
  ])('has %s at its place at %f h', (name, hour, azimuth, elevation) => {
    expect(separation(body(name, hour), at(azimuth, elevation)) / degree).toBeLessThan(limit);
  });

  it('has the moon at its place from 20:00 to 04:00', () => {
    const horizons = [
      [105.375, -7.351], [114.432, 3.271], [124.458, 13.132], [136.019, 21.792], [149.567, 28.655], [165.139, 33.008], [181.964, 34.225],
      [198.563, 32.098], [213.589, 26.98],
    ] as const;
    for (const [i, [azimuth, elevation]] of horizons.entries()) {
      expect(separation(body('Moon', 20 + i), at(azimuth, elevation)) / degree).toBeLessThan(limit);
    }
  });

  it('has Mars beside the moon', () => {
    expect(Math.abs(separation(body('Mars', 23), body('Moon', 23)) / degree - 6.36)).toBeLessThan(limit);
  });

  it('lets Saturn rise at 21:32 within a minute', () => {
    const horizon = -34 / 60 * degree; // the refraction there
    const [rise, minute] = [21 + 32 / 60, 1 / 60];
    expect(body('Saturn', rise - minute).elevation).toBeLessThan(horizon);
    expect(body('Saturn', rise + minute).elevation).toBeGreaterThan(horizon);
  });

  it('has the brightness of the planets and the moon at 22:00', () => {
    for (const [name, magnitude] of [['Mars', -2.13], ['Saturn', 0.09], ['Jupiter', -2.1]] as const) {
      expect(Math.abs(light(name, 22).magnitude - magnitude)).toBeLessThan(0.05);
    }
    expect(Math.abs(moonPosition(evening(22), kansas).magnitude + 12.34)).toBeLessThan(0.15);
  });
});

describe('the moon on other dates', () => {
  // Horizons, the same place, taken on 2026-12-28: UT, azimuth and height in degrees, magnitude, lit share in %, diameter in seconds of arc.
  it.each([
    [2004, 2, 11, 7, 119.415446, 21.20278, -11.158, 73.94162, 1920.575],
    [2009, 4, 3, 0, 129.947042, 68.780548, -10.439, 54.85185, 1967.438],
    [2010, 4, 13, 13, 94.389429, 19.746353, -5.088, 1.04896, 1819.224],
    [2013, 5, 14, 4, 287.503717, 7.643551, -7.751, 14.64773, 1770.625],
    [2020, 7, 24, 23, 196.393871, 55.363557, -8.651, 22.13624, 1973.682],
    [2026, 9, 25, 5, 174.239632, 45.470055, -12.244, 97.39496, 1880.142],
    [2049, 5, 9, 3, 249.985321, 43.21848, -9.589, 40.72844, 1794.37],
  ])('is at its place with its phase on %i-%i-%i at %f h UT', (year, month, day, hour, azimuth, elevation, magnitude, lit, diameter) => {
    const moon = moonPosition(julianDay(year, month, day) + hour / 24, kansas);
    expect(separation(moon, at(azimuth, elevation)) / degree).toBeLessThan(limit);
    expect(Math.abs(moon.lit * 100 - lit)).toBeLessThan(0.1);
    expect(Math.abs(moon.radius * 2 / degree * 3600 / diameter - 1)).toBeLessThan(0.001);
    expect(Math.abs(moon.magnitude - magnitude)).toBeLessThan(0.15);
  });

  it('moves and changes its brightness smoothly over a month', () => {
    const start = julianDay(2016, 5, 8);
    const moons = Array.from({ length: 30 * 48 }, (_, i) => moonPosition(start + i / 48, kansas));
    for (const [i, moon] of moons.slice(1).entries()) {
      const before = moons[i] ?? moon;
      expect(separation(before, moon) / degree).toBeLessThan(8); // the sky turns by 7.5 degrees in half an hour
      expect(Math.abs(moon.magnitude - before.magnitude)).toBeLessThan(0.1);
    }
  });
});

describe('planets on other dates', () => {
  it('are there around the night of the game only', () => {
    expect(planetPositions(evening(-20), kansas)).toHaveLength(3);
    expect(planetPositions(evening(70), kansas)).toHaveLength(3);
    expect(planetPositions(evening(-30), kansas)).toEqual([]);
    expect(planetPositions(toJulianDay({ year: 2016, month: 5, day: 24, hour: 22 }), kansas)).toEqual([]);
  });
});

describe('the stars that are seen', () => {
  it('come from a table of 240', () => {
    expect(starTable).toHaveLength(240);
    expect(starTable.filter(([, , , , magnitude]) => magnitude <= 3.5)).toHaveLength(197);
    expect(new Set(starTable.map(([name]) => name)).size).toBe(240);
    expect(new Set(starTable.map(([, wikidata]) => wikidata)).size).toBe(240);
  });

  it('are one point of light where two stand close together', () => {
    for (const [name, magnitude] of [['Mizar', 2.01], ['Albireo', 2.93], ['Castor', 1.58]] as const) {
      const found = starTable.filter(([one]) => one.startsWith(name));
      expect(found).toHaveLength(1);
      expect(Math.abs((found[0]?.[4] ?? NaN) - magnitude)).toBeLessThan(0.1);
    }
  });

  it.each([[-20, 99, 3.75], [-7, 99, 2.75], [-20, 6, 2.61]])('are limited with the sun at %i and the moon %i degrees away', (sun, moon, magnitude) => {
    expect(Math.abs(faintestShown(sun * degree, moon * degree) - magnitude)).toBeLessThan(0.01);
  });

  it.each([
    ['Regulus', 21.1, 1.7, 1.51], ['Megrez', 21.4, 3.58, 2.94], ['Megrez', 22, 3.58, 3.75], ['Antares', 23, 2.07, 3.12], ['Acrab', 23, 3.2, 2.32],
  ])('%s at %f h', (name, hour, magnitude, faintest) => {
    const star = light(name, hour);
    const shown = margin(name, hour);
    // Both numbers of the astronomer are rounded to 0.01.
    expect(Math.abs(throughAir(star.magnitude, star.elevation) - magnitude)).toBeLessThan(0.01);
    expect(Math.abs(shown - (faintest - magnitude))).toBeLessThan(0.02);
    expect(shown >= 0).toBe(magnitude <= faintest);
  });

  it.each([[3.5, 74], [3, 41]])('down to magnitude %f are about %i at 22:30', (overhead, count) => {
    const seen = starPositions(evening(22.5), kansas).filter(({ name }) => margin(name, 22.5, overhead) >= 0);
    expect(Math.abs(seen.length - count)).toBeLessThanOrEqual(3);
  });

  it('are never below the horizon, and none are there by day', () => {
    for (const { name, elevation } of starPositions(evening(22.5), kansas)) if (elevation <= 0) expect(margin(name, 22.5)).toBe(-Infinity);
    for (const { name } of starPositions(evening(18.5), kansas)) expect(margin(name, 18.5)).toBeLessThan(0);
  });
});
