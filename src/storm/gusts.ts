import { ease } from '../atmosphere/numeric';
import { gusts } from '../config/wind';
import { randomAt, streams } from './random';

// Smooth noise: random values on a lattice, blended between its points. The lattice is computed once for a run, because
// eight hashes per point would take longer than the rest of the wind. It repeats, so it can be a texture on the GPU.

/** Points of the lattice before it repeats: 6.4 km horizontally and 1.6 km vertically. Powers of two. */
export const latticeSize = { width: 64, height: 16 } as const;
const { width, height } = latticeSize;

/** Root mean square of the length of the vector [noise, noise]: 2 components, 1/3 at a lattice point, 26/35 per axis from blending. */
const noiseLength = Math.sqrt(2 / 3 * (26 / 35) ** 3);
/** From the blended values of a lattice to a share of the local speed. */
export const gustScale = gusts.share / noiseLength;

/** Two independent lattices with values from -1 to 1. */
export interface GustLattice {
  readonly east: Float32Array;
  readonly north: Float32Array;
}

export function createGustLattice(seed: number): GustLattice {
  const east = new Float32Array(width * width * height);
  const north = new Float32Array(width * width * height);
  for (let i = 0; i < east.length; i++) {
    const random = randomAt(seed, streams.gusts, i, 0, 0, 0) * 2 ** 16; // 32 random bits, 16 for each component
    const upper = Math.floor(random);
    east[i] = upper / 2 ** 15 - 1;
    north[i] = (random - upper) * 2 - 1;
  }
  return { east, north };
}

function value(lattice: Float32Array, x: number, y: number, z: number): number {
  return lattice[((z & (height - 1)) * width + (y & (width - 1))) * width + (x & (width - 1))] ?? NaN;
}

function mix(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

/** One component of the gusts as a share of the local speed. The place is in m in the coordinates of the pattern. */
export function gustShare(lattice: Float32Array, east: number, north: number, up: number): number {
  const x = east / gusts.size;
  const y = north / gusts.size;
  const z = up / gusts.size;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const a = ease(x - i);
  const b = ease(y - j);
  const c = ease(z - k);
  const lower = mix(
    mix(value(lattice, i, j, k), value(lattice, i + 1, j, k), a),
    mix(value(lattice, i, j + 1, k), value(lattice, i + 1, j + 1, k), a), b);
  const upper = mix(
    mix(value(lattice, i, j, k + 1), value(lattice, i + 1, j, k + 1), a),
    mix(value(lattice, i, j + 1, k + 1), value(lattice, i + 1, j + 1, k + 1), a), b);
  return mix(lower, upper, c) * gustScale;
}
