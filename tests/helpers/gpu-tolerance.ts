// How far the wind, the pressure and the precipitation on the GPU may be from those on the CPU at the same point. Set on
// 2026-12-24 before the first comparison, from what the GPU does differently, and not to be widened to make a test pass:
//
// - It calculates with 32 bits. Near the storm a place is known to about 4 mm, and the steepest wind, 100 m/s at 30 m from
//   the axis, changes by 0.02 m/s over that distance.
// - It reads the gusts and the rain maps with the texture filter, which on most hardware has only 256 steps between two
//   cells. For the gusts, whose neighbors differ by up to 2, this is an error of up to 0.5% of the speed.
// - Gusts and rain maps are stored as 16-bit floats, with an error of up to 0.05%.
//
// All of it is far below what a player can see: 1% of the wind is much less than a gust, 1 Pa moves the edge of the
// funnel by about 10 cm, and 0.3 mm/h is a drizzle.

export interface Tolerance {
  readonly fixed: number;
  /** Share of the value on the CPU, for the wind of the length of its vector. */
  readonly share: number;
}

export const tolerances = {
  wind: { fixed: 0.05, share: 0.01 },      // m/s, for the distance between the two vectors
  pressure: { fixed: 1, share: 0.005 },    // Pa
  rain: { fixed: 0.3, share: 0.01 },       // mm/h
  hail: { fixed: 0.1, share: 0.01 },       // mm
} as const satisfies Record<string, Tolerance>;
