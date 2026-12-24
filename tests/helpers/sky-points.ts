import type { Vec3 } from '../../src/atmosphere/types';
import type { LocalTime } from '../../src/atmosphere/sun';

// Where tests/browser/sky.spec.ts compares the tables of the GPU with the sums of the CPU.

/** Civil time in Kansas on 2016-05-24, and what the sun does then. */
export const moments: { name: string; time: LocalTime }[] = [
  { name: 'noon', hour: 13.5 },
  { name: 'late afternoon', hour: 18.5 },
  { name: 'just before sunset', hour: 20.5 },
  { name: 'dusk', hour: 21 },
].map(({ name, hour }) => ({ name, time: { year: 2016, month: 5, day: 24, hour } }));

/** Heights of the camera, m. */
export const heights = [2, 1000, 10_000];

const degree = Math.PI / 180;

/** Directions from the camera, unit vectors east, north, up, with the distance of a point there, m. */
export const points: { direction: Vec3; distance: number }[] = [-60, -10, -4, -1, 0.3, 1, 3, 10, 30, 80].flatMap((elevation, i) =>
  [250, 295, 340, 40, 115].map((heading, j) => ({
    direction: [
      Math.sin(heading * degree) * Math.cos(elevation * degree),
      Math.cos(heading * degree) * Math.cos(elevation * degree),
      Math.sin(elevation * degree),
    ] as const,
    distance: [500, 3000, 12_000, 40_000, 100_000][(i + j) % 5] ?? 0,
  })));

/** What the page returns for each point: red, green, blue. */
export type Colors = [number, number, number][];
export interface Measured {
  readonly sky: Colors;
  readonly hazeLight: Colors;
  readonly hazeTransmittance: Colors;
  /** At the height `distance` / 10 instead of along the direction. */
  readonly sunlight: Colors;
  readonly above: Colors;
  readonly below: Colors;
}
