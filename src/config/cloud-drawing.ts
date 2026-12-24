// How the cloud is lit and drawn, docs/SPEC.md section 10, "Drawing the cloud". Its shape is in src/config/cloud.ts.

/** What the cloud does to light. Droplets and ice absorb almost nothing of the visible light, so they only scatter it. */
export const cloudOptics = {
  /**
   * 1/m where the density is 1. OPAC has 0.054 to 0.122 for cumulus: M. Hess, P. Koepke, I. Schult (1998), Bulletin of the
   * AMS 79, 831-844, Table 2. With the density of the anvil this gives it 0.021; near the top of an overshooting storm up to
   * 0.03 was measured: J.-F. Gayet et al. (2012), Atmos. Chem. Phys. 12, 727-744, known from a search summary.
   */
  extinction: 0.072,
  /** Mean cosine of the angle of scattering, the same table, cumulus. */
  asymmetry: 0.866,
  /**
   * Light that was scattered many times. The formula and the values were fitted to a simulation of single photons in flat
   * clouds, docs/SPEC.md section 10.
   */
  second: { attenuation: 0.3, asymmetry: 0.85 }, // TUNE, fitted; the second term of the sum of Wrenninge et al. (2013)
  diffuse: { strength: 2.2, fading: 0.035 }, // TUNE, fitted
  deepCosine: 0.4, // TUNE, deep in the cloud the light has forgotten under which angle it came in
} as const;

/**
 * The light inside and around the cloud, in a box that moves with the storm. Its cells are small around the updraft and grow
 * outward. The box reaches from the ground to above the highest dome.
 */
export const cloudLight = {
  cells: [128, 112, 40], // TUNE, along the wind of the anvil, across it, upward
  columns: 8, // levels next to each other in the texture
  from: [-34_000, -42_000], // TUNE, m from the mesocyclone, along the wind of the anvil and across it
  to: [110_000, 46_000], // TUNE, m
  fine: 12_000, // TUNE, m, up to about this distance the cells stay small
  headroom: 1500, // TUNE, m above the highest dome
  parts: 10, // TUNE, frames until every cell is computed again; `cells[2]` is a multiple of it
  sunSteps: 20, // TUNE
  skySteps: 7, // TUNE
  groundSteps: 4, // TUNE
  sideSteps: 3, // TUNE
  sideElevation: 3, // TUNE, degrees, of the way to the strip of open sky under the base
} as const;

export const cloudDrawing = {
  scale: 2, // TUNE, a ray for a square of this many pixels along each side, another pixel of it in every frame
  steps: 128, // TUNE, the most steps of a ray
  // A ray along the surface of the cloud would need more, up to about 170, and without them it would show the sky behind. So
  // after `patience` steps the shortest step grows by (steps since then / `haste`)² times its length.
  patience: 70, // TUNE
  haste: 12, // TUNE
  leastStep: 18, // TUNE, m
  stepAngle: 0.0025, // TUNE, m of the shortest step for every m of the distance
  surfaceShare: 0.55, // TUNE, a step in front of the surface as a share of the distance to it, which the lumps make inexact
  depthPerStep: 0.6, // TUNE, optical thickness
  sunSteps: [30, 110, 300], // TUNE, m toward the sun, where the density close to a point of the cloud is read
  deepShadow: 50, // TUNE, optical thickness of the cloud toward the sun from which these are not read
  uneven: 8000, // TUNE, m, up to which the shortest steps have random lengths, or their ends are seen as lines on the relief
  crevice: 0.35, // TUNE, share of the light of the sky and the ground that reaches the deepest creases of the surface
  creaseContrast: 1.2, // TUNE, 0.5 would keep that share for the lowest value of the noise, which hardly ever occurs
  /**
   * The strip of sky at the horizon that is open under the base on the side without rain. It comes from the side, so it shows the
   * relief of the base. The grid of the light keeps how much of it arrives.
   */
  horizon: 5, // TUNE, degrees, its height as a light
  horizonBack: 0.15, // TUNE, share of it on a surface that faces the other way
  horizonDepth: 1200, // TUNE, m above the base, over which it ends: higher up the light of the whole sky contains it
  slopeStep: 1, // index of the one of them that also tells how the surface is turned to the sun
  lastLight: 0.15, // TUNE, the light is computed while more than this share of it would pass
  opaque: 0.01, // TUNE, a ray ends when less than this share of the light would pass
  hazeSteps: 8, // TUNE, places along a ray where the shadow on the haze is read
  hazeReach: 60_000, // TUNE, m, farther away the shadow on the haze is not computed
  hazeSunShare: [0.6, 0.97], // TUNE, how much of the light of the haze is sunlight that was scattered once: aside and toward the sun
  hazeForward: 6, // TUNE, power of the cosine from the sun with which the first becomes the second
  /** The picture is put together from several frames. */
  newest: 0.3, // TUNE, share of the newest frame in a pixel that has a ray of its own in it
  /** Rays that end at the ground this close to the horizon, in pixels, are changed to the distance of their pixel. */
  horizonRows: 16, // TUNE
  horizonHeight: 500, // TUNE, m, for a camera below this height, where there is no cloud under the horizon
  spread: 1.25, // TUNE, standard deviations around the new pixels in which the old picture is believed
  jumpTime: 20, // TUNE, s of the storm between two frames after which the old picture is dropped
  jumpDistance: 1000, // TUNE, m, the same for the way of the camera
} as const;
