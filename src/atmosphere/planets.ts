// Mars, Jupiter and Saturn around the night of the game, docs/SPEC.md section 10.

import { fromJ2000 } from './stars';
import type { SkyLight } from './stars';
import type { Place } from './sun';

/**
 * Lines through the places of NASA/JPL Horizons, https://ssd.jpl.nasa.gov, for the night of 21 to 22 May 2016 from 20:00 to 04:00 CDT, fitted by
 * the astronomer on 2026-12-28. Right ascension and declination of J2000 in degrees, as seen from Kansas, and their change in an hour.
 * Venus and Mercury are left out: that night they are below the horizon.
 */
const planets = [
  { name: 'Mars', rightAscension: [239.29079, -0.0166], declination: [-21.61497, 0.00071], magnitude: -2.13, color: 1.43 },
  { name: 'Jupiter', rightAscension: [165.09281, 0.00136], declination: [7.7948, -0.00075], magnitude: -2.1, color: 0.87 },
  { name: 'Saturn', rightAscension: [252.62667, -0.0032], declination: [-20.65218, 0.00033], magnitude: 0.09, color: 1.09 },
] as const;

/** Julian day of the hour 0 of the lines: midnight in Kansas, 2016 May 22, 5 h UTC. */
const middle = 2_457_530.5 + 5 / 24;
/** Hours before and after it in which they hold: within 0.05 degrees of Horizons. */
const reach = 48;

/**
 * The planets at a Julian day in UTC. Only for the nights around that of the game, from 20 to 23 May 2016 in Kansas. On other dates there are none:
 * lines would put them at wrong places.
 */
export function planetPositions(julian: number, place: Place): SkyLight[] {
  const hours = (julian - middle) * 24;
  if (Math.abs(hours) > reach) return [];
  return planets.map(({ name, magnitude, color, rightAscension: [a, perHourA], declination: [d, perHourD] }) =>
    ({ name, magnitude, color, ...fromJ2000(a + perHourA * hours, d + perHourD * hours, julian, place) }));
}
