// The small cumulus around the storm.
//
// Sources. [R]: read in the source, [S]: known only from a summary, [C]: own calculation.
// - Oktem and Romps 2021, stereo cameras at the ARM site in Oklahoma, near Kansas, 129 days with cumulus: https://escholarship.org/content/qt8vv2407d/qt8vv2407d.pdf
//   [R] The width weighted by the area is about the height of the LCL. 5% of the cover is from clouds below 480 m and 5% from those above 3.8 km; very
//   small and translucent ones were missed. Neighbors are 2.7 to 3.1 times the height of the LCL apart. The mean thickness of the field is 400 to 600 m.
// - Romps, Oktem, Endo, Vogelmann 2021, 158 tracked clouds there: https://www.arm.gov/publications/other/P012360.pdf
//   [R] Median width 480 m and thickness 500 +- 100 m. At the end of its life the base of a cloud lifts.
// - Neggers, Jonker, Siebesma 2003, simulations: https://cdn.knmi.nl/system/data_center_publications/files/000/066/549/original/neggers_03_jas.pdf
//   [R] The number goes with the width to the power of -1.7 up to a break and falls faster above it; the break is at 400 to 1250 m on the ARM day.
// - Lareau et al. 2018, https://www.osti.gov/biblio/1454653: 37% of 1791 cumuli there have sinking air at the base. [R] in the abstract. So about a third dissolve [C].
// - Banghoff et al. 2020, https://par.nsf.gov/servlets/purl/10167646: [R] rolls along the wind need about 6 m/s below the clouds. Streets of clouds are rarer than rolls.
// - Vogelmann et al. 2012, aircraft there: https://ntrs.nasa.gov/api/citations/20140011365/downloads/20140011365.pdf
//   [R] Water grows with the height over the base; from their figure 10, by eye, the extinction is 0.015 to 0.038 per m [C].
// - Berg et al. 2006, https://arm.gov/publications/proceedings/conf16/extended_abs/berg_lk.pdf: [R] at 17 to 18 CST they cover 0.1 to 0.23 of the sky,
//   at 14 CST 0.27 to 0.37 (Figure 1). Their widths are chords over one instrument, not a distribution per area.

/** Where the clouds are and how large. Lengths in m. */
export const cumulusField = {
  /**
   * Height of the base, in heights of the LCL. The air of the day gives the LCL, and the measured bases follow it closely, so by them this would be 1.
   * It is raised for the look, a choice of Aleksei: at 997 m, on the usual day, the clouds seemed to hang too low. All else here still counts from the LCL itself.
   * For comparison: at the ARM site the mean base in the afternoon is 1.55 to 1.65 km, over all seasons and not for days with supercells. A drier
   * day of the game, with 12 g/kg of vapor near the ground, has its LCL at 1299 m.
   */
  base: 1.3, // TUNE
  tile: 40_960, // TUNE, after which the clouds repeat
  cells: 1024, // TUNE, of the map of the shapes along each side of the tile
  coarse: 512, // TUNE, the same of the map that says where the next cloud is; a divisor of `cells`
  widths: [150, 4500], // TUNE, the largest are towers and belong to the storm
  leastShare: 0.36, // TUNE, the smallest as a share of the height of the LCL
  /** The number goes with the width to these powers, below and above the break. The break is this share of the height of the LCL. */
  powers: [-1.7, -4.5], // the first from Neggers et al., the second [C] fitted to the widths of Oktem and Romps
  break: 0.8, // TUNE
  /** Share of the sky that they cover, for these heights of the base: the moister the air near the ground, the lower the base and the more clouds. */
  cover: { base: [600, 1600], share: [0.155, 0.035] }, // TUNE, near the 0.12 that Oktem and Romps measured on average at 14 h
  /** Thickness of a cloud 1 km wide. It grows with the root of the width, so large ones are flat. */
  thickness: 510, // Romps et al.: 450 to 500; `flat` takes a little off
  thicknessSpread: [0.6, 1.4], // TUNE, from the thinnest to the thickest of one width
  /** A few stand out, by this factor. */
  tall: { chance: 0.08, by: 1.5 }, // TUNE
  thickest: 1300, // TUNE
  flank: 1.2, // TUNE, height by which the distance to a wall is counted, as a share of the thickness, see `cumulusDistance`
  /**
   * Thickness as a share of the width, at most, for clouds up to this width; it grows with the width to twice of this. The tracked ones were
   * about as thick as wide [R], but only when they were largest, and at any moment few are. In the photo of ARM most small ones are flat.
   */
  flat: { width: 600, share: [0.26, 0.5] }, // TUNE

  /** Clouds from this share of the height of the LCL on stand apart, the smaller ones around them. */
  large: 0.6, // TUNE
  spacing: 2.83, // heights of the LCL, between large ones
  apart: 0.62, // TUNE, the least share of this
  empty: 0.3, // TUNE, share of the places for large ones that stay empty with their small ones: a gap
  /** The small ones: this share anywhere, the rest around a large one, on average this far from its edge, in heights of the LCL. */
  anywhere: 0.1, // TUNE
  around: 0.35, // TUNE
  crowded: 3, // TUNE, the higher, the more unequal are the groups
  free: 0.36, // TUNE, least distance of a small one to any other, as a share of the sum of their widths
  /**
   * Most clouds stand in banks, where they run into each other. `spacing`: between the banks, in heights of the LCL. `lone`: share of the clouds outside of them.
   * `sizes`: of the smallest and the largest bank, as shares of the mean. `touch`: distance of two neighbors, as a share of the mean of their widths.
   * `turn`: how far a bank and its parts turn away from the wind, rad. `overlap`: share of the area that they lose where they cover each other.
   */
  banks: { spacing: 10, lone: 0.07, sizes: [0.4, 1.8], touch: [0.4, 0.65], turn: [0.5, 0.6], overlap: 0.55 }, // TUNE
  /** Wind below the clouds, m/s, between which the groups are drawn out along it, and by how much. */
  streets: { wind: [5, 9], stretch: 1.7 }, // 6 m/s divides days with rolls from those without, Banghoff et al.; the stretch is TUNE

  /** A cloud is a heap of domes: low wide ones, and heads on it on the side against the shear. Radius and place as shares of the width. */
  body: { spacing: 480, most: 8, radius: [0.2, 0.36], outer: 0.34, stretch: [1.1, 2.1], height: [0.3, 0.72] }, // TUNE
  heads: { from: 900, spacing: 420, most: 7, radius: [0.1, 0.2], outer: 0.27, height: [0.5, 1], upshear: 0.1 }, // TUNE
  /** A small cloud is a row of low bumps instead, `count` of them on a foot. `across` is how far they stand beside the row. */
  bumps: { count: [3, 5], radius: [0.13, 0.24], along: 0.27, across: 0.12, height: [0.6, 0.9] }, // TUNE
  /** Under the bumps lies one low foot of domes that overlap. Without it two bumps were two round balls stuck together. */
  foot: { count: 4, radius: [0.26, 0.34], along: 0.32, across: 0.1, height: [0.5, 0.65] }, // TUNE
  /** Sides of the domes: the square of the height falls with (1 - r^2) to this power, of a thin cloud and of a thick one, `thick` in m. */
  sides: { power: [1.6, 1], thick: [200, 600] }, // TUNE
  /** The domes are bent out of their round shape by hills of these sizes, by at most `by`, m, and `most` of the radius of a dome. */
  bent: { sizes: [{ size: 1100, by: 260 }, { size: 380, by: 120 }, { size: 170, by: 45 }], most: 1.4 }, // TUNE
  narrowest: 75, // TUNE, m, radius of a dome, or the map could not show it
  tallestDome: 1.7, // TUNE, height of a dome as a share of its radius
  /** Lumps of these sizes, m, change the square of the height by this share, and that of the outline by a share of the square of the thickness. */
  relief: [{ size: 430, share: 0.35, outline: 0.1 }, { size: 190, share: 0.3, outline: 0 }], // TUNE
  /** Along the outline, up to this share of the square of the thickness, the surface is smoothed over so many cells to each side, or the creases would cut into the rim. */
  softRim: { until: 0.3, cells: 2 }, // TUNE
  reliefFor: 350, // TUNE, m, up to this thickness they have all of it
  merge: [0.5, 0.4], // TUNE, over which two domes join, as a share of the square of the height, for the same `thick`. With less a bank is a heap of balls

  /** A third of them dissolve: thin, torn, with a base that lifts. The age goes from 0, the end of growing, to 1. */
  dissolving: { share: 0.37, density: 0.2, lift: 130, highestLift: 0.2, flatter: 0.7 }, // TUNE, except the share. At the end: the density, and the lift, m, at most this share of the height
  /** How torn a growing cloud is on the side against the shear and on the other one. A dissolving one is torn everywhere. */
  torn: [0, 0.75], // TUNE
  /** Small ones are torn at least this much, on the same two sides: all of it up to the first thickness, m, and nothing from the last on. */
  tornSmall: { least: [0.35, 0.8], thickness: [220, 480] }, // TUNE

  smoothOver: 2, // TUNE, cells to each side over which the thickness and the age of neighbors blend. When they jumped, the rim of a bank had teeth, one for each cell
  /** Light that has passed a cloud is spread sideways by about its thickness: radii, m, for a thin and a thick one, and this thickness. */
  spread: { radii: [90, 190], thick: 900 }, // Marshak et al. 1998, https://ntrs.nasa.gov/api/citations/19980237538/downloads/19980237538.pdf [R]; the numbers are TUNE
  level: 400, // TUNE, m over the base: above it a ray only looks for clouds that are higher
  cellMargin: 0.9, // TUNE, cells of the coarse map by which a way is shorter
  reachMargin: 1.5, // TUNE, factor for the reach of the lumps
  farthest: 1275, // TUNE, m, the largest distance to the next cloud in the map
  /** The tops lean with the shear, m per m of height, at most. */
  lean: { perShear: 45, most: 0.6, from: 300 }, // TUNE. [C] shift = shear * height^2 / (2 * updraft) would give 400 m for 500 m and 5 m/s per km
} as const;

/**
 * Extinction, 1/m, `at100` 100 m above the base, and grows with the height to this power: with a constant number of droplets, whose water grows evenly [C].
 * The aircraft gives 0.015 to 0.038, see above. In the upper half of this, or the large bases were as bright as the tops.
 */
export const cumulusOptics = { at100: 0.035, power: 2 / 3 } as const; // TUNE

/**
 * The storm keeps the air around it from rising, so there are fewer cumulus or none:
 * - Under the anvil and in its shadow the ground is up to 5 or 6 K cooler, and in the cold air of the rain thermals are weak too.
 *   Outside of the shadow they are as strong as elsewhere: C. Nowotarski, P. Markowski, Y. Richardson, G. Bryan, simulations of 2010,
 *   https://ams.confex.com/ams/pdfpapers/176026.pdf, section 3.3, and of 2011,
 *   https://ams.confex.com/ams/14Meso15ARAM/webprogram/Manuscript/Paper190799/meso11.pdf, section 3.3 and Figure 12.
 * - Near the updraft, because the air around it sinks, also without a shadow: C. Nowotarski, P. Markowski (2016), Mon. Wea. Rev. 144,
 *   273-293, known from a search summary, which gives no distance. In Figure 10 of the paper of 2011 the nearest cumulus congestus in the
 *   south are about 8 to 10 km away from the updraft.
 */
export const cumulusNearStorm = {
  distance: [6000, 15_000], // TUNE, m from the mesocyclone, where there are none and where there are all, around the 8 to 10 km above
  /**
   * m outward from the rim of the anvil, where there are none and where there are all. In between the first to go are gone at 6 km already, and
   * the last ones at 1.8 km. Aleksei wants none there: before the dark underside a small cloud looks as if it were pasted on.
   */
  anvil: [1800, 7500], // TUNE
  shadow: [-4000, 1500], // TUNE, the same for the rim of its shadow. In the evening that is far away, and the clouds there have the open sky behind them
  farthestShadow: 40_000, // TUNE, m, how far a low sun moves the shadow: later it is too weak to matter
  fading: 0.2, // TUNE, share of this way over which one cloud shrinks to nothing
} as const;

export const cumulusDrawing = {
  /**
   * The soft edge of their shadows. `places`: where the clouds are read besides the middle of the sun, in radii of its disc; five even weights at
   * these places spread the light as far as a whole disc does. Only with the sun below this sine of its height: higher up it is less than 60 m.
   */
  penumbra: { places: [-0.7, -0.35, 0.35, 0.7], below: 0.35 }, // TUNE
  steps: 256, // TUNE, the most of a ray. Only rays through the thin rim of a near cloud need more than 100
  leastStep: 20, // TUNE, m
  headroom: 45, // TUNE, m, how far the lumps can reach over the highest dome
  stepAngle: 0.004, // TUNE, m of the shortest step for every m of the distance
  longerInside: 3.5, // TUNE, the longest step in a thin cloud, in shortest ones
  deeper: 0.5, // TUNE, and at most this share of the way to the surface: a longer step jumps over thin rims, which made dotted edges
  longestStep: 260, // TUNE, m, near a cloud, or small clouds behind it get holes
  /** Thin ones, m, get faint far away, or the smallest would be a row of white dots along the horizon. */
  faint: { thickness: [180, 420], distance: [8000, 18_000], most: 1 }, // TUNE
  farthest: [10_000, 28_000], // TUNE, m, between which they fade into the haze
  edge: [65, 200], // TUNE, m, way inward to the full density: of a crisp cloud and of a torn one
  baseEdge: { width: 320, until: 260 }, // TUNE, m, the edge of a crisp cloud at the base, and from where it is no longer wider: the rim is thin and translucent
  thickEdge: { thickness: 550, range: [0.25, 1.2] }, // TUNE, m, a cloud of this thickness has this edge, others in proportion within this range
  tile: 2100, // TUNE, m, of the noise for the heads; the largest are an eighth
  smallHeads: 420, // TUNE, m, thickness of a cloud up to which they are half as large
  lumps: [140, 200], // TUNE, m, how far they move the surface of a crisp cloud and of a torn one
  lumpsBy: { thickness: 650, range: [0.7, 1.2] }, // TUNE, m, a cloud of this thickness has lumps of this size; others in proportion, within this range
  hollows: 0.6, // TUNE, share of this for the hollows between them
  /** Toward the outside of the large shape the lumps shrink to this share between these distances, m, or pieces of them would float free around it. */
  outside: { from: [-90, 40], share: 0.12 }, // TUNE
  lumpsAtBase: 220, // TUNE, m over the base, where they have their whole size. At the base itself there are none, or its rim had little teeth
  overBase: [90, 260], // TUNE, m above the base, over which the shade between the heads begins: the base has none
  lumpsFor: [150, 350], // TUNE, m, thickness from which a cloud has lumps, and has all of them. Near the eye all have them:
  lumpsNear: [6000, 9000], // TUNE, m from the eye, where those of the small ones fade
  lumpsUntil: [11_000, 18_000], // TUNE, m from the eye, where they fade: farther away they are smaller than a ray
  lumpsOfOld: 0.6, // TUNE, share that a dissolving one has: with all of them it fell into blobs
  raggedBase: 30, // TUNE, m, how far the noise moves the base of a torn cloud
  rise: 0.8, // TUNE, m/s, with which the lumps climb
  /** Steps after which the shortest one grows, as in cloud-drawing.ts. Too early, and rays that have passed a cloud jump deep into the next: speckles. */
  patience: 110, // TUNE
  haste: 40, // TUNE
  /** Toward the sun the thin edges shine. This share of it is left between these cosines, or every cloud would have an outline. */
  rims: { toSun: [0.55, 0.9], share: 0.3 }, // TUNE
  neutral: 0.9, // TUNE, how much of the color of the ground the light from below loses, or the bases would be green
  besides: 0.6, // TUNE, how much more light of the sky the highest parts get, because it also comes from the sides. In the shadow of the anvil nothing else shapes them
  /** Where the storm covers the sky they get this share of its light from the strip of sky under the anvil and from the storm itself, without the blue. */
  beside: 0.55, // TUNE
  /**
   * Share of the light of the open sky and of the ground that their sides and bases get in the shadow of the storm: an upright side faces half of
   * the one and half of the other. Upward the share of the sky grows to all of it. In the sun they get all of both, which there stands for the
   * sunlight scattered within them. With all of it in the shadow a small cloud had 3.4 times the light of the anvil behind it and hung white
   * before it; with 0.3 at every height the clouds before the open sky were slate gray.
   */
  inShadow: 0.5,
  crevice: 0.55, // TUNE, share of the light from everywhere that reaches the creases between the heads
  sunSteps: [60, 230, 600], // TUNE, m toward the sun, where the density is read, and from the second on the thickness of the column there. Without the
  // third a low sun lit places at the shaded side through the creases between two heads
  sunEdge: 260, // TUNE, m, around the surface at the farther place, over which the column there begins to count
  /**
   * Sunlight that comes through them to the eye: this share of what two streams give, to this power. With all of it the bases were as bright
   * as the tops; in the photo of ARM a large base has about half of the light of its top, but its colors were changed, so this is an indication only.
   */
  passed: 0.3, // TUNE
  passedPower: 1.4, // TUNE
  openGround: 0.25, // TUNE, share of the light from the ground that comes from outside of the cloud's own shadow
} as const;

/**
 * A trial until the author has decided, `?small=1`: the light of small clouds when the sun has left them. The light from above on their tops and the gray
 * light from the side went on as before, so a cloud before the dark tower was a pale fleck, twice as bright as the tower.
 */
export const cumulusAtDusk = {
  isOn: false,
  sun: [1.2, -0.5], // TUNE, degrees of the sun, between which this comes in. Before it their tops are pink
  tops: 0.7, // TUNE, share of the light from above that the tops lose. The bases, which get little of it, keep theirs
  blue: 1, // TUNE, how much of the light from the side and from the ground takes the color of the sky above
} as const;
