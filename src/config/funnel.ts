// The funnel, the dust and the debris of the tornado, docs/SPEC.md section 10, task 2.6. The shape of the funnel itself has
// no tuned values: it follows from the pressure, src/storm/vortex.ts.

/** The surface of the funnel and how it meets the cloud. */
export const funnel = {
  // Where the pressure lowers the base by less than this, the wall cloud alone is drawn. In between, both are.
  leastDepth: [8, 25], // TUNE, m
  taper: 0.35, // TUNE, share of the radius of the wall cloud or the collar over which the lowering ends toward its edge
  edge: [2, 12], // TUNE, m, over which the density grows from 0 to 1, half of it on each side of the surface
  edgeShare: 0.15, // TUNE, the same as a share of the radius, between these limits
  detail: 0.1, // TUNE, how far the detail moves the surface in and out, share of the radius
  mostDetail: 14, // TUNE, m
  crevice: 0.6, // TUNE, share of the light of the sky that reaches the deepest creases of the detail, which are shallow here
  /**
   * Elevation, degrees, up to which the sky at the horizon is open under the base of the storm. The grid of the light does not
   * know this strip: its lowest direction is 28 degrees up. On an upright wall it is the brightest light there is.
   */
  horizon: 4, // TUNE
  toWall: [30, 150], // TUNE, m of lowering over which the detail of the wall cloud changes into that of the funnel
  overlap: 60, // TUNE, m, how far the funnel is drawn into the cloud above it
} as const;

/** How the detail of the funnel and the dust turns with the wind. */
export const swirl = {
  // Air turns faster near the axis, so one pattern would be wound up. There are two, each of which begins anew after this
  // time while the other one is seen.
  period: 8, // TUNE, s
  mostShear: 2.5, // TUNE, radians by which a pattern is wound up at most before it begins anew
  tiles: [4, 1.3], // TUNE, in `rm`, after which the large and the small detail repeat; the largest lumps are an eighth of it
  smallShare: 0.35, // TUNE
  stretch: 0.35, // TUNE, the detail is longer upward by 1 / this
  climb: 0.3, // TUNE, speed at which it rises, as a share of `vm`
  leastRadius: 30, // TUNE, m, a thinner vortex keeps the detail of this one
} as const;

/** Dust that the wind of the tornado lifts from the field. */
export const dust = {
  /**
   * m/s, wind of the tornado at the ground from which dust rises. Bare dry soil begins to move at a friction velocity of 0.2 to
   * 1 m/s (D. Gillette et al. (1980), J. Geophys. Res. 85, 5621-5630, from memory), which over this field is 3 to 13 m/s at a
   * height of 10 m. Most of the field is covered with plants, so it takes more.
   */
  threshold: 20, // TUNE
  fullSpeed: 60, // TUNE, m/s, at which the dust has its full density; it follows the flux of B. White (1979)
  extinction: 0.007, // TUNE, 1/m, where it is densest
  heightPerSpeed: 2.5, // TUNE, m of height for every m/s over the threshold
  mostHeight: 250, // TUNE, m
  widest: 3, // TUNE, in `rm`: the dust ends where the wind falls below the threshold, but not farther out
  spread: 0.5, // TUNE, how much wider it is above than at the ground
  sheath: { share: 0.35, height: 3, width: 0.4 }, // TUNE, the dust that climbs around the vortex: density, height, width in `rm`
  billows: 0.5, // TUNE, how much of the density below the detail adds or takes away
  edge: [0.05, 0.75], // TUNE, density without the detail at which the dust begins and at which it is complete
  smallShare: 0.5, // TUNE, as in `swirl`
  stretch: 0.8, // TUNE, as in `swirl`
  shade: [0.75, 0.5], // TUNE, light in the billows: mean, and how much more or less there is on them and in the creases
  lucid: 0.5, // TUNE, share of the light at the horizon behind the dust that comes through to this side
  lightness: 2, // TUNE, airborne dust is dry and fine, so it is this much lighter than the soil of the field
} as const;

/** The ray through the funnel and the dust. */
export const vortexRay = {
  steps: 56, // TUNE
  leastStep: 2, // TUNE, m
  angle: 0.0008, // TUNE, m of the shortest step for every m of the distance
  radiusShare: 0.4, // TUNE, the shortest step as a share of the radius
  dustSteps: 10, // TUNE, along the radius of the dust
  depthPerStep: 0.6, // TUNE, optical thickness
  thinnest: 0.6, // TUNE, radius in distances between two rays. A thinner funnel is drawn this wide and more transparent
} as const;

/** Pieces that fly around the foot of the tornado. */
export const debris = {
  count: 900, // TUNE
  size: [0.3, 2.5], // TUNE, m
  threshold: 35, // TUNE, m/s, `vm` from which pieces fly; the lower limit of damage in the EF scale is 29 m/s for a gust of 3 s
  fullSpeed: 80, // TUNE, m/s, with which all of them fly
  life: [6, 16], // TUNE, s from the ground to the ground
  height: [15, 160], // TUNE, m, highest point with `fullSpeed`
  radius: [0.6, 2.2], // TUNE, in `rm`, where they start and where they land at the latest
  slip: 0.75, // TUNE, their speed around the vortex as a share of that of the wind: they lag behind it
  tumble: [2, 9], // TUNE, rad/s
  colors: [0x3b342b, 0x8a7f6c, 0x4b5530], // TUNE, wood, sheet metal and torn plants
} as const;
