import { ease } from '../atmosphere/numeric';
import { randomAt, streams } from './random';

// The noise for the detail of the cloud: a cube of 64³ points with two values of 8 bits each, which repeats in every
// direction. On the GPU it is a 3D texture as it is, RG8 with linear filtering and repeat; the value `i` belongs to the
// middle of a texel, so the coordinate of the texture is (x + 0.5) / 64.
//
// `lumps` are round heads with narrow creases between them, one minus the distance to the nearest of many random points:
// S. Worley, "A cellular texture basis function", SIGGRAPH 96, https://doi.org/10.1145/237170.237267. That clouds are
// drawn with such noise, inverted and in several sizes, is known from A. Schneider, "The real-time volumetric cloudscapes
// of Horizon Zero Dawn", SIGGRAPH 2015 (cited from memory). `wisps` is smooth noise without heads, for ice and rain cloud.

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

/** Range that is stretched over the 8 bits. Values outside it, less than 1 in 100, are cut off. */
const ranges = { lumps: [0.12, 0.85], wisps: [0.18, 0.82] } as const;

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

/** Distance to the nearest point, in cells. There is one point in every cell. */
function nearest(points: Float32Array, cells: number, x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const mask = cells - 1;
  let least = Infinity;
  for (let c = k - 1; c <= k + 1; c++) {
    for (let b = j - 1; b <= j + 1; b++) {
      for (let a = i - 1; a <= i + 1; a++) {
        const cell = (((c & mask) * cells + (b & mask)) * cells + (a & mask)) * 3;
        const dx = a + (points[cell] ?? NaN) - x;
        const dy = b + (points[cell + 1] ?? NaN) - y;
        const dz = c + (points[cell + 2] ?? NaN) - z;
        least = Math.min(least, dx * dx + dy * dy + dz * dz);
      }
    }
  }
  return Math.sqrt(least);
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
    cells, share, points: randomCells(seed, cells, 0), values: randomCells(seed, cells, 1),
  }));
  const data = new Uint8Array(noiseSize ** 3 * 2);
  let index = 0;
  for (let z = 0; z < noiseSize; z++) {
    for (let y = 0; y < noiseSize; y++) {
      for (let x = 0; x < noiseSize; x++) {
        let lumps = 0;
        let wisps = 0;
        for (const { cells, share, points, values } of prepared) {
          const scale = cells / noiseSize;
          lumps += share * (1 - nearest(points, cells, x * scale, y * scale, z * scale));
          wisps += share * smooth(values, cells, x * scale, y * scale, z * scale);
        }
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
