// Position of the sun, docs/SPEC.md section 10. The time is always an argument, never the clock of the computer.

const { asin, atan2, cos, floor, hypot, min, PI, sin, tan } = Math;
const degree = PI / 180;

/** Civil time in Kansas (Central Time), with daylight saving time when it is in force. */
export interface LocalTime {
  readonly year: number;
  /** 1 to 12. */
  readonly month: number;
  readonly day: number;
  /** Hours since midnight, with a fraction. 24 and more is the next day. */
  readonly hour: number;
}

/** Where the sun, the moon, a planet or a star stands. */
export interface SkyPosition {
  /** Radians, clockwise from north. */
  readonly azimuth: number;
  /** Radians above the horizon, of the center of the body, without refraction. */
  readonly elevation: number;
  /** The same as it is seen from the ground: refraction lifts a body by about half a degree at the horizon. */
  readonly apparentElevation: number;
}

export type SunPosition = SkyPosition;

/** Degrees north and east. */
export interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

/** Julian day number at the midnight, 0 h, with which a day of the Gregorian calendar begins. */
export function julianDay(year: number, month: number, day: number): number {
  // Meeus, "Astronomical Algorithms", 2nd edition, equation 7.1. January and February count as the end of the year before.
  const y = month > 2 ? year : year - 1;
  const m = month > 2 ? month : month + 12;
  const century = floor(y / 100);
  return floor(365.25 * (y + 4716)) + floor(30.6001 * (m + 1)) + day + 2 - century + floor(century / 4) - 1524.5;
}

/** Julian day of the nth Sunday of a month, at 0 h. */
function sunday(year: number, month: number, nth: number): number {
  const first = julianDay(year, month, 1);
  const weekday = (first + 1.5) % 7; // 0 is Sunday
  return first + (7 - weekday) % 7 + 7 * (nth - 1);
}

/**
 * Hours from Central Time to UTC: 5 with daylight saving time, 6 without. The rule in force since 2007, from the second
 * Sunday of March to the first Sunday of November, both at 2 h (15 U.S. Code § 260a), is used for every year.
 */
export function hoursToUtc({ year, month, day, hour }: LocalTime): 5 | 6 {
  const now = julianDay(year, month, day) + hour / 24;
  const isDaylight = now >= sunday(year, 3, 2) + 2 / 24 && now < sunday(year, 11, 1) + 2 / 24;
  return isDaylight ? 5 : 6;
}

/** Julian day in UTC of a moment in Kansas. */
export function toJulianDay(time: LocalTime): number {
  return julianDay(time.year, time.month, time.day) + (time.hour + hoursToUtc(time)) / 24;
}

/** Degrees by which the vernal equinox stands past the meridian of Greenwich, `days` after 2000 January 1, 12 h UTC. Meeus, equation 12.4, without nutation. */
export const siderealTime = (days: number): number => 280.46061837 + 360.98564736629 * days;

/**
 * Turns a place among the stars, of the equator and the equinox of the date, radians, to the horizon. Meeus, equations 13.5 and 13.6.
 * `sidereal`: degrees, at Greenwich.
 */
export function toHorizon(rightAscension: number, declination: number, sidereal: number, { latitude, longitude }: Place): SkyPosition {
  const hourAngle = (sidereal + longitude) * degree - rightAscension;
  const phi = latitude * degree;
  const elevation = asin(sin(phi) * sin(declination) + cos(phi) * cos(declination) * cos(hourAngle));
  const azimuth = PI + atan2(sin(hourAngle), cos(hourAngle) * sin(phi) - tan(declination) * cos(phi));
  return { azimuth, elevation, apparentElevation: elevation + refraction(elevation) };
}

/** Angle between two bodies, radians, without refraction. */
export function separation(a: SkyPosition, b: SkyPosition): number {
  // The chord between the unit vectors: the arc cosine of their product is not exact for small angles.
  const [x, y] = [cos(a.elevation), cos(b.elevation)];
  const flat = hypot(x * sin(a.azimuth) - y * sin(b.azimuth), x * cos(a.azimuth) - y * cos(b.azimuth));
  return 2 * asin(min(hypot(flat, sin(a.elevation) - sin(b.elevation)) / 2, 1));
}

/**
 * Position of the sun at a Julian day in UTC, for a place in degrees north and east. Meeus, "Astronomical Algorithms",
 * chapters 12, 13 and 25, the method of lower accuracy: 0.01 degrees. The solar calculator of NOAA uses the same.
 * The difference between UTC and the time of the planets, about 70 s, is ignored: the sun moves by 0.001 degrees in it.
 */
export function sunPosition(julian: number, place: Place): SunPosition {
  const days = julian - 2_451_545;
  const t = days / 36_525;
  const meanLongitude = 280.46646 + t * (36_000.76983 + t * 0.0003032);
  const anomaly = (357.52911 + t * (35_999.05029 - t * 0.0001537)) * degree;
  const center = (1.914602 - t * (0.004817 + t * 0.000014)) * sin(anomaly)
    + (0.019993 - t * 0.000101) * sin(2 * anomaly) + 0.000289 * sin(3 * anomaly);
  const node = (125.04 - 1934.136 * t) * degree; // of the orbit of the moon, for the nutation
  const nutation = -0.00478 * sin(node);
  const ecliptic = (meanLongitude + center - 0.00569 + nutation) * degree;
  const obliquity = (23.439291 - 0.0130042 * t + 0.00256 * cos(node)) * degree;

  const rightAscension = atan2(cos(obliquity) * sin(ecliptic), cos(ecliptic));
  const declination = asin(sin(obliquity) * sin(ecliptic));
  return toHorizon(rightAscension, declination, siderealTime(days) + nutation * cos(obliquity), place);
}

/**
 * How much the air lifts a body at this true elevation, radians. Sæmundsson's formula, Meeus, equation 16.4, for 1010 hPa
 * and 10 °C. It is meant for bodies above the horizon; below it, refraction fades out to 0 at -2 degrees.
 */
export function refraction(elevation: number): number {
  const h = elevation / degree;
  if (h <= -2) return 0;
  const shown = Math.max(h, -0.6);
  const arcminutes = 1.02 / tan((shown + 10.3 / (shown + 5.11)) * degree);
  return Math.max(arcminutes, 0) / 60 * degree * Math.min((h + 2) / 1.4, 1);
}
