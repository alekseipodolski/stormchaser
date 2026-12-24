import { reflectivity as limits } from '../config/precipitation';

// Rain: Z = 300 R^1.4, the default of the American weather radars, https://www.weather.gov/tae/research-zrpaper. They
// ignore rates above 103.9 mm/h, because such echoes are mostly hail. That is 53 dBZ in this relation.
//
// Hail: sizes follow N(D) = A L^4.11 exp(-L D), and L Dmax is at least 7 in most storms: Cheng and English, and Ulbrich
// and Atlas, as quoted in J. Carlin and A. Ryzhkov (2013), eq. 9-12,
// https://ams.confex.com/ams/36Radar/webprogram/Manuscript/Paper228617/extended%20abstract.pdf. The sixth moment of this
// distribution is 720 A L^-2.89. This holds for stones much smaller than the wavelength, hence the cap.

const concentration = 200; // TUNE, the factor A for D in mm, 50 to 800 in the same paper
const slope = 7; // L Dmax
/** Ice reflects less than water of the same size: |K|² is 0.176 for ice and 0.93 for water. */
const iceShare = 0.176 / 0.93;

/** Radar reflectivity, dBZ, of rain in mm/h together with hail whose largest stones have the diameter `hail`, mm. */
export function reflectivity(rain: number, hail: number): number {
  const fromRain = Math.min(300 * rain ** 1.4, 10 ** (limits.rainCap / 10));
  const fromHail = Math.min(iceShare * 720 * concentration * (hail / slope) ** 2.89, 10 ** (limits.hailCap / 10));
  return Math.max(10 * Math.log10(fromRain + fromHail), limits.noEcho);
}
