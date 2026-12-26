import type { Vec3 } from '../atmosphere/types';
import { precipitationMap, reflectivity as hailSizes } from '../config/precipitation';
import { rainOptics as config } from '../config/rain';
import type { MapPair } from './moment';
import { packedLevels } from './precipitation';
import { bandFactor, noBands } from './rain-bands';
import type { Bands } from './rain-bands';

// How much rain and hail hide, docs/SPEC.md section 10, task 2.7: the extinction, 1/m, is the cross-section of all drops in a
// m³ times two. The numbers of drops and stones are those behind the reflectivity of src/storm/reflectivity.ts, or close to it.

const { number, slope, power } = config.drops;

/** m²/m³ for each mm²/m³. */
const area = config.efficiency * Math.PI / 4 * 1e-6;

/** 1/m for 1 mm/h: the integral of D² N(D) over all sizes is 2 N0 / Λ³. */
export const rainFactor = area * 2 * number / slope ** 3;
/** Of the rain rate. */
export const rainPower = -3 * power;

/**
 * Hail: N(D) = A L^4.11 exp(-L D), L = 7 / Dmax, as in reflectivity.ts, from the smallest hail up. The integral of D² is
 * A L^1.11 (x² + 2x + 2) exp(-x), x = L * smallest.
 */
export const hailFactor = area * hailSizes.hailConcentration;
export const hailSlope = hailSizes.hailSlope;

/** Extinction of rain, mm/h, with hail whose largest stones have the diameter `hail`, mm, in 1/m. */
export function rainExtinction(rain: number, hail: number): number {
  const drops = rainFactor * Math.min((rain / config.least) ** rainPower, rain / config.least) * config.least ** rainPower;
  if (hail <= 0) return drops;
  const l = hailSlope / hail;
  const x = l * config.leastHail;
  return drops + hailFactor * l ** 1.11 * (x * x + 2 * x + 2) * Math.exp(-x);
}

const { cells, levels, spacing, levelSpacing, west, south } = precipitationMap;

/** Rain, mm/h, and hail, mm, at a place around the mesocyclone, from what the page has: `precipAt` without the storm. */
export function readPair({ data }: MapPair, share: number, [x, y, up]: Vec3, bands: Bands = noBands): { rain: number; hail: number } {
  const values = new Float16Array(data.buffer);
  const [column, row, height] = [(x - west) / spacing, (y - south) / spacing, Math.max(up, 0) / levelSpacing];
  const [i, j, k] = [Math.floor(column), Math.floor(row), Math.floor(height)];
  if (!(i >= 0 && j >= 0 && i < cells - 1 && j < cells - 1 && k < levels)) return { rain: 0, hail: 0 };
  const read = (channel: number) => {
    let sum = 0;
    for (const [a, wa] of [[0, 1 - column + i], [1, column - i]] as const) {
      for (const [b, wb] of [[0, 1 - row + j], [1, row - j]] as const) {
        for (const [c, wc] of [[0, 1 - height + k], [1, height - k]] as const) {
          sum += wa * wb * wc * (values[4 * (((k + c) * cells + j + b) * cells + i + a) + channel] ?? NaN);
        }
      }
    }
    return sum;
  };
  return { rain: (read(0) * (1 - share) + read(2) * share) * bandFactor(bands, x, y), hail: read(1) * (1 - share) + read(3) * share };
}

function placeOf([i = NaN, j = NaN, k = NaN]: readonly number[]): Vec3 {
  return [west + i * spacing, south + j * spacing, Math.max(k, 0) * levelSpacing];
}

/** The box around all cells with at least this much rain or hail in one of the two maps, m from the mesocyclone. null if there are none. */
export function wetBox({ data }: MapPair, least: number): { from: Vec3; to: Vec3 } | null {
  // Positive half floats have the same order as their bits, so nothing has to be converted.
  const [limit = 0] = new Uint16Array(new Float16Array([least]).buffer);
  const low = [cells, cells, packedLevels];
  const high = [-1, -1, -1];
  for (let k = 0; k < packedLevels; k++) {
    for (let j = 0; j < cells; j++) {
      const start = 4 * (k * cells + j) * cells;
      let [first, last] = [-1, -1];
      for (let i = 0; i < 4 * cells; i++) {
        if ((data[start + i] ?? 0) < limit) continue;
        if (first < 0) first = i >> 2;
        last = i >> 2;
      }
      if (first < 0) continue;
      for (const [axis, from, to] of [[0, first, last], [1, j, j], [2, k, k]] as const) {
        low[axis] = Math.min(low[axis] ?? NaN, from);
        high[axis] = Math.max(high[axis] ?? NaN, to);
      }
    }
  }
  if ((high[0] ?? -1) < 0) return null;
  // The rain reaches as far as the next cell.
  return { from: placeOf(low.map((index) => index - 1)), to: placeOf(high.map((index) => index + 1)) };
}
