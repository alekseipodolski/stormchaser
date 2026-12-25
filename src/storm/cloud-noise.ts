import { ease } from '../atmosphere/numeric';
import { randomAt, streams } from './random';

// The noise for the detail of the cloud: a cube of 64³ points with two values of 8 bits each, which repeats in every
// direction. On the GPU it is a 3D texture as it is, RG8 with linear filtering and repeat; the value `i` belongs to the
// middle of a texel, so the coordinate of the texture is (x + 0.5) / 64.
//
// `lumps` are round heads with narrow creases between them, from the distance to many random points: S. Worley, "A cellular
// texture basis function", SIGGRAPH 96, https://doi.org/10.1145/237170.237267. That clouds are drawn with such noise,
// inverted and in several sizes, is known from A. Schneider, "The real-time volumetric cloudscapes of Horizon Zero Dawn",
// SIGGRAPH 2015 (cited from memory). Here every point has its own size: a large one swallows its neighbors, so large and
// small heads lie next to each other. And there are regions, a quarter of the cube wide, where the heads are flat, and
// others where they stand far out with smaller ones on them. `wisps` is smooth noise without heads, for ice and rain cloud.

/** Points of the cube in each direction. A power of two. */
export const noiseSize = 64;
/** Offset of each value within a point. */
export const noiseChannels = { lumps: 0, wisps: 1 } as const;
export type NoiseChannel = (typeof noiseChannels)[keyof typeof noiseChannels];

export interface CloudNoise {
  readonly data: Uint8Array;    // lumps and wisps in turn; x is fastest, then y, then z
}

/** Cells across the cube in the two layers of the noise, and the share of each. */
const layers = [{ cells: 8, share: 0.65 }, { cells: 16, share: 0.35 }] as const;

/** The heads. Lengths in cells of their layer. */
const heads = {
  sizes: 0.6, // TUNE, how much the square of the radius of the largest head exceeds that of the smallest
  small: [0.12, 0.48], // TUNE, share of the second layer in the calmest and in the wildest region
  bent: 0.3, // TUNE, how far smooth noise pushes the places of the second layer around, so that its heads are not round
  calm: 0.45, // TUNE, share of the relief that is left in the calmest region
  regions: 4, // cells across the cube
  middle: 0.05, // TUNE, about the mean of the heads, toward which the calm regions go
} as const;

/** Range that is stretched over the 8 bits. Values outside it, less than 1 in 100, are cut off. */
const ranges = { lumps: [-0.32, 0.42], wisps: [0.18, 0.82] } as const;

/** Three random numbers with 10 bits each for every cell of a layer. */
function randomCells(seed: number, cells: number, part: number): Float32Array {
  const values = new Float32Array(cells ** 3 * 3);
  for (let i = 0; i < cells ** 3; i++) {
    let rest = randomAt(seed, streams.cloud, i, cells, part, 0) * 2 ** 10;
    for (let axis = 0; axis < 3; axis++) {
      const value = Math.floor(rest);
      values[i * 3 + axis] = value / 2 ** 10;
      rest = (rest - value) * 2 ** 10;
    }
  }
  return values;
}

/**
 * Height of the heads: the highest of the parabolas `size - distance²` around the points, one in every cell. A point farther
 * away than the neighboring cells gives less than the lower end of the range, so leaving it out makes no jump.
 */
function highestHead(points: Float32Array, sizes: Float32Array, cells: number, x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const mask = cells - 1;
  let most = -Infinity;
  for (let c = k - 1; c <= k + 1; c++) {
    for (let b = j - 1; b <= j + 1; b++) {
      for (let a = i - 1; a <= i + 1; a++) {
        const cell = (((c & mask) * cells + (b & mask)) * cells + (a & mask)) * 3;
        const dx = a + (points[cell] ?? NaN) - x;
        const dy = b + (points[cell + 1] ?? NaN) - y;
        const dz = c + (points[cell + 2] ?? NaN) - z;
        most = Math.max(most, heads.sizes * (sizes[cell] ?? NaN) - dx * dx - dy * dy - dz * dz);
      }
    }
  }
  return most;
}

/** Smooth noise between the first random values of the cells. */
function smooth(values: Float32Array, cells: number, x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const mask = cells - 1;
  const value = (a: number, b: number, c: number) => values[(((c & mask) * cells + (b & mask)) * cells + (a & mask)) * 3] ?? NaN;
  const [a, b, c] = [ease(x - i), ease(y - j), ease(z - k)];
  let sum = 0;
  for (let corner = 0; corner < 8; corner++) {
    const [right, up, far] = [corner & 1, corner >> 1 & 1, corner >> 2];
    sum += value(i + right, j + up, k + far) * (right ? a : 1 - a) * (up ? b : 1 - b) * (far ? c : 1 - c);
  }
  return sum;
}

function toByte(value: number, [lowest, highest]: readonly [number, number]): number {
  return Math.round(Math.min(Math.max((value - lowest) / (highest - lowest), 0), 1) * 255);
}

/** Computes the noise of a run. */
export function createCloudNoise(seed: number): CloudNoise {
  const prepared = layers.map(({ cells, share }) => ({
    cells, share, points: randomCells(seed, cells, 0), values: randomCells(seed, cells, 1), sizes: randomCells(seed, cells, 2),
  }));
  const regions = randomCells(seed, heads.regions, 3);
  const data = new Uint8Array(noiseSize ** 3 * 2);
  let index = 0;
  for (let z = 0; z < noiseSize; z++) {
    for (let y = 0; y < noiseSize; y++) {
      for (let x = 0; x < noiseSize; x++) {
        const region = heads.regions / noiseSize;
        const wild = ease((smooth(regions, heads.regions, x * region, y * region, z * region) - 0.25) / 0.5);
        const second = heads.small[0] + (heads.small[1] - heads.small[0]) * wild;
        let lumps = 0;
        let wisps = 0;
        for (const { cells, share, points, values, sizes } of prepared) {
          const scale = cells / noiseSize;
          const isFirst = cells === layers[0].cells;
          const [a, b, c] = [x * scale, y * scale, z * scale];
          const bent = (i: number) => (isFirst ? 0 : heads.bent * (2 * smooth(values, cells, a + 5 * i, b + 3 * i, c + 7 * i) - 1));
          lumps += (isFirst ? 1 - second : second) * highestHead(points, sizes, cells, a + bent(1), b + bent(2), c + bent(3));
          wisps += share * smooth(values, cells, x * scale, y * scale, z * scale);
        }
        lumps = heads.middle + (lumps - heads.middle) * (heads.calm + (1 - heads.calm) * wild);
        data[index++] = toByte(lumps, ranges.lumps);
        data[index++] = toByte(wisps, ranges.wisps);
      }
    }
  }
  return { data };
}

/** The noise at a place given in points of the cube, -1 to 1. Linear between the points. */
export function readCloudNoise({ data }: CloudNoise, channel: NoiseChannel, x: number, y: number, z: number): number {
  const mask = noiseSize - 1;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const a = x - i;
  const b = y - j;
  const left = (i & mask) * 2 + channel;
  const right = (i + 1 & mask) * 2 + channel;
  const near = (j & mask) * noiseSize * 2;
  const far = (j + 1 & mask) * noiseSize * 2;
  const lower = (k & mask) * noiseSize * noiseSize * 2;
  const upper = (k + 1 & mask) * noiseSize * noiseSize * 2;
  const below = ((data[lower + near + left] ?? NaN) * (1 - a) + (data[lower + near + right] ?? NaN) * a) * (1 - b)
    + ((data[lower + far + left] ?? NaN) * (1 - a) + (data[lower + far + right] ?? NaN) * a) * b;
  const above = ((data[upper + near + left] ?? NaN) * (1 - a) + (data[upper + near + right] ?? NaN) * a) * (1 - b)
    + ((data[upper + far + left] ?? NaN) * (1 - a) + (data[upper + far + right] ?? NaN) * a) * b;
  return (below + (above - below) * (z - k)) / 127.5 - 1;
}
