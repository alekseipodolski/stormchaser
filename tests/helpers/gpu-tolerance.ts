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

// The same for the cloud, set before its first comparison:
//
// - The noise is read with the texture filter. Two neighboring texels differ by up to about 0.5, and each of the three
//   weights is off by up to 1/512, together up to 0.003 or 2.3 m of the lumps of 800 m. Where the density grows fastest, over
//   an edge of 100 to 200 m, that is 0.02 to 0.035 in the worst corner, and much less nearly everywhere.
// - The large shape has no textures, only the rounding of places up to 100 km away, about 1 cm, added up a few times.
//
// 0.03 of the density is invisible: it moves the surface of the cloud by 2 to 4 m.

// The same for the funnel and the dust, set on 2026-12-24 before their first comparison:
//
// - The depth in the funnel is the pressure divided by `rho g`, 11.8 Pa/m, so it may be off by as much as the pressure: 0.1 m
//   and 0.5%. Another 0.1 m is for the rounding of the shape of the wall cloud.
// - The radius grows like a square root at the tip, where the smallest error of the pressure moves it a lot. So it is compared
//   only from a tenth of `rm` on. There 0.5% of the pressure are up to 3% of the radius.
// - The dust has no textures. 0.01 of its density cannot be seen.

// The detail of the funnel, set on 2026-12-25 before its first comparison: three reads of the noise, whose neighbors differ by up
// to 1 from -1 to 1, with weights that are off by up to 1/512 on each axis, are off by up to 0.006 each. The small detail is read
// at a place that the large one moves by up to 0.3 tiles, which adds as much again. 0.02 moves the surface by 0.6 m at most.
// Where the angle jumps from -180 to 180 degrees single points may differ more, so the 99th percentile is compared.
export const swirlTolerance = 0.02;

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
  cloud: { fixed: 0.03, share: 0 },        // density, 0..1
  funnel: { fixed: 0.2, share: 0.005 },    // m, depth of a place in the funnel, and how far the base is lowered
  funnelRadius: { fixed: 0.2, share: 0.03 },   // m
  dust: { fixed: 0.01, share: 0 },         // density, 0..1
  cloudDistance: { fixed: 0.2, share: 1e-5 },  // m, of the large shape and of the way that a ray can skip
} as const satisfies Record<string, Tolerance>;

/**
 * The same for the share of the sunlight that the cloud leaves on the ground, set before the first comparison. The GPU keeps it
 * in cells of 0.4 to 4 km, so near the edge of the shadow single places are far off. The mean and the 90th percentile say
 * whether the shadow is in its place and as dark as it should be.
 */
export const cloudShadow = { mean: 0.04, p90: 0.15 } as const;

/**
 * Share of the pixels in the middle of a thick cloud that may show something behind it, in any view. Set before the test ran
 * for the first time. 0.1% are 1 to 10 pixels of the small picture: single rays may miss, a slit may not appear.
 */
export const cloudHoles = 0.001;

/**
 * The same for the share of the light that the rain lets through along a ray, set before the first comparison. The CPU adds up
 * the map of the radar every 25 m, the GPU takes up to 40 steps. One step may hold a thickness of about 0.5, so single rays that
 * touch the edge of a shaft are off by some hundredths.
 */
export const rainAlongRays = {
  mean: 0.03,
  p95: 0.1,
  /** Mean difference of the thickness as a share of it, for rays with a thickness of 0.2 to 4. Of single rays, not of their sum. */
  thickness: 0.1,
  /** Where the CPU finds less than this thickness the picture may hide at most `hidden` of what is behind. */
  dry: 0.005,
  hidden: 0.01,
  /** The shafts move rain from one place to another. The mean over all rays that are neither clear nor opaque changes by this. */
  meanWithShafts: 0.05,
} as const;

/**
 * How far the funnel in the picture may be from `funnelRadius`, set before the test ran for the first time. The detail moves the
 * surface by up to `funnel.detail` of the radius, half of the soft edge comes on top, and a ray is half a distance between two
 * rays away. `margin` is what the steps of the ray may add, m and share of the radius.
 *
 * A thin rope is seen between rays that are farther apart than it is wide, so it has to be as transparent as it is on average.
 * `faint` are the limits for this, as a factor on what follows from its width: a rope that breaks into pieces falls below them.
 */
export const drawnFunnel = { margin: { fixed: 3, share: 0.05 }, faint: [0.5, 2] } as const;
