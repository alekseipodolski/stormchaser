// Stars, and which of them are seen, docs/SPEC.md section 10. The time is always an argument, never the clock of the computer.

import { faintest } from '../config/night-sky';
import { starTable } from './star-table';
import { separation, siderealTime, toHorizon } from './sun';
import type { Place, SkyPosition } from './sun';

const { asin, atan2, cos, max, PI, sin } = Math;
const degree = PI / 180;

/** A point of light in the sky: a star or a planet. */
export interface SkyLight extends SkyPosition {
  readonly name: string;
  /** Brightness outside the air, V. Smaller is brighter. */
  readonly magnitude: number;
  /** B-V, magnitudes: -0.2 is bluish, 0 white, 1.5 orange. */
  readonly color: number;
}

/**
 * Right ascension and declination, radians, of the equator of the date, from those of J2000 in degrees. IAU 1976, Meeus, "Astronomical
 * Algorithms", equations 21.3 and 21.4. Nutation, aberration and the motion of the stars are left out, together below 0.02 degrees.
 */
export function precessed(rightAscension: number, declination: number, julian: number): [rightAscension: number, declination: number] {
  const t = (julian - 2_451_545) / 36_525;
  const second = degree / 3600;
  const zeta = t * (2306.2181 + t * (0.30188 + t * 0.017998)) * second;
  const z = t * (2306.2181 + t * (1.09468 + t * 0.018203)) * second;
  const theta = t * (2004.3109 - t * (0.42665 + t * 0.041833)) * second;
  const from = rightAscension * degree + zeta;
  const delta = declination * degree;
  const a = cos(delta) * sin(from);
  const b = cos(theta) * cos(delta) * cos(from) - sin(theta) * sin(delta);
  const c = sin(theta) * cos(delta) * cos(from) + cos(theta) * sin(delta);
  return [atan2(a, b) + z, asin(c)];
}

/** From J2000, degrees, to the horizon. */
export function fromJ2000(rightAscension: number, declination: number, julian: number, place: Place): SkyPosition {
  return toHorizon(...precessed(rightAscension, declination, julian), siderealTime(julian - 2_451_545), place);
}

/**
 * All stars of the table at a Julian day in UTC, also those below the horizon. Their places are right for every date from 1900 to 2100, but the
 * table has only the stars of an evening in May: on other dates a part of the sky has none.
 */
export function starPositions(julian: number, place: Place): SkyLight[] {
  return starTable.map(([name, , rightAscension, declination, magnitude, color]) =>
    ({ name, magnitude, color, ...fromJ2000(rightAscension, declination, julian, place) }));
}

/**
 * How much air the light passes, 1 straight up, for a body above the horizon. F. Kasten, A. T. Young (1989), Applied Optics 28, 4735-4738.
 * `elevation`: radians, without refraction.
 */
export function airMass(elevation: number): number {
  return 1 / (sin(elevation) + 0.50572 * (elevation / degree + 6.07995) ** -1.6364);
}

/** Magnitude after the air. */
export const throughAir = (magnitude: number, elevation: number): number => magnitude + faintest.extinction * airMass(elevation);

/**
 * Magnitude after the air of the faintest star that is shown. `sunElevation` and `toMoon`, the angle to the moon, in radians. While the moon is
 * below the horizon `toMoon` is Infinity.
 */
export function faintestShown(sunElevation: number, toMoon: number, overhead: number = faintest.overhead): number {
  const { extinction, dusk, moon } = faintest;
  const bright = max(sunElevation / degree - dusk.darkBelow, 0);
  return overhead + extinction - dusk.perSquare * bright ** 2 - moon.most * max(1 - toMoon / (moon.within * degree), 0);
}

/**
 * Magnitudes by which a star or a planet is brighter than the faintest one that is shown, for the sun and the moon of the same moment. From 0 on
 * it is seen, and one below the horizon never is.
 */
export function brighterThanFaintest(light: SkyLight, sun: SkyPosition, moon: SkyPosition, overhead?: number): number {
  if (light.elevation <= 0) return -Infinity;
  const toMoon = moon.elevation > 0 ? separation(light, moon) : Infinity;
  return faintestShown(sun.elevation, toMoon, overhead) - throughAir(light.magnitude, light.elevation);
}
