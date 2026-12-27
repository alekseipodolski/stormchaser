// Position, phase and brightness of the moon, docs/SPEC.md section 10. The time is always an argument, never the clock of the computer.

import { ease } from './numeric';
import { refraction, separation, siderealTime, sunPosition, toHorizon } from './sun';
import type { Place, SkyPosition } from './sun';

const { asin, atan2, cos, hypot, log10, PI, sin } = Math;
const degree = PI / 180;

export interface MoonPosition extends SkyPosition {
  /** Radius of its disc, radians. */
  readonly radius: number;
  /** Angle at the moon between the sun and the viewer, radians: 0 is a full moon, PI a new one. */
  readonly phase: number;
  /** Share of the disc that the sun lights, 0..1. */
  readonly lit: number;
  /** Brightness outside the air, V. Smaller is brighter. */
  readonly magnitude: number;
}

// m. Radii: IAU, B. A. Archinal et al. (2018), Celestial Mechanics and Dynamical Astronomy 130, 22. Distance of the sun: IAU 2012, resolution B2.
const earthRadius = 6_378_137; // WGS 84, at the equator
const moonRadius = 1_737_400;
const toSun = 149_597_870_700;

/** Days by which the time of the planets is ahead of UTC. 68 s in 2016 and 64 to 69 s from 2000 to 2026; the moon moves by 0.01 degrees in them. */
const aheadOfUtc = 68 / 86_400;

type Term = readonly [d: number, m: number, moon: number, f: number, size: number];

// The largest periodic terms of ELP-2000/82, Meeus, "Astronomical Algorithms", 2nd edition, tables 47.A and 47.B: multiples of the four angles
// below, and the size in millionths of a degree or in m. The terms that are left out are at most 0.004 degrees and 9 km each.
const longitudeTerms: readonly Term[] = [
  [0, 0, 1, 0, 6_288_774], [2, 0, -1, 0, 1_274_027], [2, 0, 0, 0, 658_314], [0, 0, 2, 0, 213_618], [0, 1, 0, 0, -185_116],
  [0, 0, 0, 2, -114_332], [2, 0, -2, 0, 58_793], [2, -1, -1, 0, 57_066], [2, 0, 1, 0, 53_322], [2, -1, 0, 0, 45_758],
  [0, 1, -1, 0, -40_923], [1, 0, 0, 0, -34_720], [0, 1, 1, 0, -30_383], [2, 0, 0, -2, 15_327], [0, 0, 1, 2, -12_528],
  [0, 0, 1, -2, 10_980], [4, 0, -1, 0, 10_675], [0, 0, 3, 0, 10_034], [4, 0, -2, 0, 8548], [2, 1, -1, 0, -7888],
  [2, 1, 0, 0, -6766], [1, 0, -1, 0, -5163], [1, 1, 0, 0, 4987], [2, -1, 1, 0, 4036],
];
const latitudeTerms: readonly Term[] = [
  [0, 0, 0, 1, 5_128_122], [0, 0, 1, 1, 280_602], [0, 0, 1, -1, 277_693], [2, 0, 0, -1, 173_237], [2, 0, -1, 1, 55_413],
  [2, 0, -1, -1, 46_271], [2, 0, 0, 1, 32_573], [0, 0, 2, 1, 17_198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324], [2, 0, 1, 1, 4200],
];
const distanceTerms: readonly Term[] = [
  [0, 0, 1, 0, -20_905_355], [2, 0, -1, 0, -3_699_111], [2, 0, 0, 0, -2_955_968], [0, 0, 2, 0, -569_925], [2, 0, -2, 0, 246_158],
  [2, -1, 0, 0, -204_586], [2, 0, 1, 0, -170_733], [2, -1, -1, 0, -152_138], [0, 1, -1, 0, -129_620], [1, 0, 0, 0, 108_743],
  [0, 1, 1, 0, 104_755], [0, 0, 1, -2, 79_661], [0, 1, 0, 0, 48_888], [4, 0, -1, 0, -34_782], [2, 1, 0, 0, 30_824],
  [2, 1, -1, 0, 24_208], [0, 0, 3, 0, -23_210], [4, 0, -2, 0, -21_636], [1, 1, 0, 0, -16_675], [2, 0, -3, 0, 14_403],
  [2, -1, 1, 0, -12_831], [4, 0, 0, 0, -11_650], [2, 0, 2, 0, -10_445], [2, 0, 0, -2, 10_321],
];

/**
 * Magnitude at a phase in radians and a distance in m. The curve is that of C. W. Allen, "Astrophysical Quantities", known from memory and within
 * 0.06 of Horizons on 93 dates. Horizons says of its own values that they are about 0.12 too bright within 7 degrees of the full moon, so that
 * much is taken away there. The distance of the sun is always the mean one, which is wrong by up to 0.04.
 */
function magnitudeAt(phase: number, distance: number): number {
  const angle = phase / degree;
  const nearFull = 1 - ease((angle - 7) / 7);
  return 0.21 + 5 * log10(distance / toSun) + 0.026 * angle + 4e-9 * angle ** 4 + 0.12 * nearFull;
}

/**
 * The moon at a Julian day in UTC, for a place in degrees north and east. Meeus, chapter 47, with the largest terms only. It holds for every date
 * of the game: at 93 moments from 2000 to 2050 it was within 0.021 degrees of NASA/JPL Horizons.
 */
export function moonPosition(julian: number, place: Place): MoonPosition {
  const days = julian - 2_451_545;
  const t = (days + aheadOfUtc) / 36_525;
  const mean = 218.3164477 + t * (481_267.88123421 - t * 0.0015786);
  const angles = [
    297.8501921 + t * (445_267.1114034 - t * 0.0018819), // from the sun
    357.5291092 + t * (35_999.0502909 - t * 0.0001536), // the sun from its nearest point
    134.9633964 + t * (477_198.8675055 + t * 0.0087414), // the moon from its nearest point
    93.272095 + t * (483_202.0175233 - t * 0.0036539), // from the node of its orbit
  ].map((angle) => angle * degree) as [number, number, number, number];
  const sum = (terms: readonly Term[], wave: (angle: number) => number) => terms.reduce((total, [d, m, moon, f, size]) =>
    total + size * wave(d * angles[0] + m * angles[1] + moon * angles[2] + f * angles[3]), 0);

  const node = (125.04 - 1934.136 * t) * degree;
  const nutation = -0.00478 * sin(node); // as in `sunPosition`
  const longitude = (mean + sum(longitudeTerms, sin) / 1e6 + nutation) * degree;
  const latitude = sum(latitudeTerms, sin) / 1e6 * degree;
  const fromCenter = 385_000_560 + sum(distanceTerms, cos);

  const obliquity = (23.439291 - 0.0130042 * t + 0.00256 * cos(node)) * degree;
  const [x, y, z] = [cos(latitude) * cos(longitude), cos(latitude) * sin(longitude), sin(latitude)];
  const rightAscension = atan2(y * cos(obliquity) - z * sin(obliquity), x);
  const declination = asin(y * sin(obliquity) + z * cos(obliquity));
  const { azimuth, elevation: ofCenter } = toHorizon(rightAscension, declination, siderealTime(days) + nutation * cos(obliquity), place);

  // The moon is so near that the viewer sees it up to 1 degree lower than the center of the Earth does. The Earth is a ball here: 0.003 degrees.
  const [flat, up] = [fromCenter * cos(ofCenter), fromCenter * sin(ofCenter) - earthRadius];
  const distance = hypot(flat, up);
  const elevation = atan2(up, flat);
  const position = { azimuth, elevation, apparentElevation: elevation + refraction(elevation) };

  const fromSun = separation(position, sunPosition(julian, place));
  const phase = atan2(toSun * sin(fromSun), distance - toSun * cos(fromSun)); // Meeus, equation 48.3
  return { ...position, radius: asin(moonRadius / distance), phase, lit: (1 + cos(phase)) / 2, magnitude: magnitudeAt(phase, distance) };
}
