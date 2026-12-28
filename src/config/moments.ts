import { eyeLevel } from './view';

// The cards with beautiful moments. The author chose the six of them on 2026-12-28. Their small pictures are made with
// `bun tools/moments/pictures.mjs`, which has to run again after a change here or of the look.

export interface Moment {
  readonly name: string;
  readonly seed: number;
  /** s from the start of the storm. */
  readonly storm: number;
  /** Minutes since midnight. */
  readonly minute: number;
  /** East, north, up, m. */
  readonly position: readonly [east: number, north: number, up: number];
  /** Degrees, clockwise from north, and up from the horizon: low enough that the horizon stays above the open cards, also on a phone. */
  readonly heading: number;
  readonly pitch: number;
}

const near = { seed: 1, storm: 1410, position: [16_609, 6244, eyeLevel], heading: 293, pitch: 10 } as const; // TUNE, 3 km from the tornado
const rear = { position: [-16_000, 16_000, eyeLevel], heading: 106, pitch: 13 } as const; // TUNE, 31 km from the storm

export const moments: readonly Moment[] = [
  { name: 'Tornado by day', minute: 18 * 60, ...near }, // TUNE, all of them
  { name: 'Tornado in gold', minute: 20 * 60, ...near },
  { name: 'Last light', minute: 20 * 60 + 45, ...near },
  { name: 'The whole storm', minute: 20 * 60 + 30, seed: 1, storm: 1410, ...rear },
  { name: 'Under the anvil', minute: 20 * 60 + 30, seed: 1, storm: 1600, position: [34_893, 54_485, eyeLevel], heading: 198, pitch: 13 },
  { name: 'Storm at sunset', minute: 20 * 60 + 45, seed: 42, storm: 1600, ...rear },
];
