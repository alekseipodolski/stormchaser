// The funnel, the dust and the debris of the tornado, docs/SPEC.md section 10, task 2.6. The shape of the funnel itself has
// no tuned values: it follows from the pressure, src/storm/vortex.ts.

/** The surface of the funnel and how it meets the cloud. */
export const funnel = {
  // Where the pressure lowers the base by less than this, the wall cloud alone is drawn. In between, both are.
  leastDepth: [8, 25], // TUNE, m
  rim: [20, 70], // TUNE, m of lowering over which the drawn funnel gives way to the base of the cloud, which has a relief of its own
  tornRim: 0.6, // TUNE, by which share the detail changes this, so that the rim ends in scraps
  /**
   * A tornado stands on the ground in the picture, although the pressure of most of them does not lower the cloud that far: decision of Aleksei
   * of 2026-12-25. Between these speeds `vm`, m/s, the lowering is stretched more and more until the column reaches the ground with this
   * radius, in `rm`. Part of the reason is real: air from the wet ground and the rain becomes cloud lower than the base.
   */
  touchdown: { speeds: [30, 44], radius: 0.25 }, // TUNE
  /**
   * A vortex with an `rm` between `radii`, m, becomes a wedge: a dark, calm body in the tone of the wall cloud, nearly as wide at the ground as above, as in
   * the photo of Binger, Oklahoma, 1981 (NSSL, https://www.spc.noaa.gov/faq/tornado/binger.htm). `foot`: its radius at the ground instead of
   * `touchdown.radius`, in `rm`. `narrower`: share by which it is narrower at the base than the pressure tells, the opposite of `flares`. `key`: `key.least` for it and for the dust around it, so that its
   * side is light only where the sun reaches it. `waves`: share of `waves` that is left, which else would undercut it by 100 m.
   * `climbs`: share of the dust that climbs around it, whose clumps would be patches before the calm surface.
   */
  wedge: { radii: [300, 500], foot: 1.1, narrower: 0.2, key: [0, 0.05], waves: 0.5, climbs: 0.3 }, // TUNE
  /** Only in the picture: a vortex with an `rm` below the second of these, m, has a slimmer funnel, down to this share of the width at the first. */
  slim: { share: 0.75, radii: [20, 150] }, // TUNE
  /**
   * Only in the picture: the funnel of a wide vortex, between these `rm`, m, opens toward the cloud from this share of the height of the base on. At the
   * base it is then wider by one of these shares, drawn for every tornado. Below, the width is that from the pressure. It ends again for a `wedge`,
   * which is about as wide as the base is high, or wider, and with a flare would be a bowl.
   */
  flares: { radii: [80, 180], share: [0.1, 0.5], from: 0.5 }, // TUNE
  /** Only in the picture: a tip in the air is pointed over this height, m, down to this share of its width, complete when it hangs this high, m. */
  point: { height: 130, blunt: 0.35, near: 80 }, // TUNE
  taper: 0.35, // TUNE, share of the radius of the wall cloud or the collar over which the lowering ends toward its edge
  edge: [2, 12], // TUNE, m, over which the density grows from 0 to 1, half of it on each side of the surface
  edgeShare: 0.15, // TUNE, the same as a share of the radius, between these limits
  detail: 0.07, // TUNE, how far the detail moves the surface in and out, share of the radius
  mostDetail: 30, // TUNE, m, on the column
  calm: 0.55, // TUNE, share of the detail that is left on the lowest part of the column
  /** Where the funnel leaves the wall cloud the detail moves the surface up and down by this much, m. */
  flareDetail: 40, // TUNE
  flareShare: 0.2, // TUNE, but by no more than this share of how far the funnel hangs down
  flare: [50, 120], // TUNE, m below the base over which the first kind of detail gives way to the second
  /** The detail and the waves together move the surface of the column by at most this, m and share of the radius. */
  most: [2.5, 0.145], // TUNE
  /** Slow waves that go around the vortex, as shares of the radius: they push it aside, make it oval, and swell and pinch it. */
  waves: [0.08, 0.05, 0.04], // TUNE
  waveTimes: [23, 17, 31], // TUNE, s, in which each goes around once: the wind at `rm` needs 23 s on the day of the start
  waveLengths: [900, 520, 330], // TUNE, m of height, after which each repeats
  softness: [0.6, 2.4], // TUNE, `edge` is this much wider or narrower from place to place
  blurs: { by: 2, heights: [20, 160] }, // TUNE, how much wider `edge` is at the ground, where the funnel goes over into the dust, and m of height over which this ends
  tip: { density: 0.42, height: 90, uneven: 0.35, below: 100 }, // TUNE, density at the tip, m over which it becomes complete, how much the detail changes that, and how far scraps hang below
  /**
   * From a tip that hangs lower than `tip.below` a narrow foot of thin cloud goes on into the dust: there droplets come and go. Radius in
   * `rm`, and density. Below a higher tip a column of thin dust winds up to it, once the lowering is `young`, m: its density, how far it
   * winds, in its radius, and over how many m of height.
   */
  foot: { density: 0.55, radius: 0.15, young: [140, 230], dusty: 0.9, winds: 2, winding: 120 }, // TUNE
  /**
   * Light of a low sun from the side, which gives the tornado a light and a dark side also where the cloud hides most of the sun.
   * It is there for the picture, not from a calculation: its share of the red, green and blue sunlight, the part of it that no cloud takes away, how
   * much it comes from the brightest side of the horizon and from above, between which cosines the surface
   * becomes light, and the share of it on a thin rope, which else is the brightest thing in the picture, with the radii, m, between
   * which it grows to all of it. A funnel that only begins to hang down gets less, `young`, m. Between the depths `fades`, shares of the height of
   * the base, it grows from nothing at the cloud, but not on a thin rope, which would be lost before the cloud. At the outline only `limb` of it is left.
   * Seen from places between `behind`, cosines between the directions to the light and to the eye, it begins to come from the front by `turns` of this
   * cosine. A rope with an `rm` between `ropes`, m, gets at least the shares `rope` of it all around: less at the ground, where the sky
   * behind it is bright, more before the cloud, changing between `ropeHeights`, shares of the height of the base.
   */
  key: { color: [0.15, 0.135, 0.11], least: 0.4, fromSky: 0.25, up: 0, edge: [-0.35, 1], thin: [0.85, 15, 90], young: [0, 350], fades: [0.05, 0.6], limb: 0.35, behind: [-0.98, -0.75], turns: 0.3, rope: [0.15, 0.5], ropeHeights: [0.1, 0.6], ropes: [25, 70] }, // TUNE
  crevice: 0.75, // TUNE, share of the light of the sky that reaches the deepest creases of the detail
  relief: 0.2, // TUNE, share of the radius, distance over which the slope of the surface toward the light is taken
  // TUNE, m, at most, on a column and on a wedge. The cells of the noise get wider with the vortex, and over less than one of them it is a facet with hard edges.
  mostRelief: [25, 160],
  level: 0.35, // TUNE, share of `rough` and of `key` that is left where the surface is level: from the side its strands would shine there like rays
  rough: [0.3, 0.2], // TUNE, how much the detail changes this slope, on the column and where it leaves the wall cloud
  sameHue: 0.9, // TUNE, share of the light from the horizon that has the color of the cloud beside it on the shaded side
  shaded: 0.42, // TUNE, share of the light of the sun and the sky above that the side gets which is turned away from the brightest light
  darkSide: 0.03, // TUNE, share of the light of the horizon that a surface gets which is turned away from its brightest part
  /**
   * Elevation, degrees, up to which the sky at the horizon is open under the base of the storm. The grid of the light does not
   * know this strip: its lowest direction is 28 degrees up. On an upright wall it is the brightest light there is.
   */
  horizon: 4, // TUNE
  shadow: 450, // TUNE, m below the wall cloud, whose edge hides this strip from what is higher
  rainGlow: 0.24, // TUNE, light of a curtain of rain that hides the horizon, as a share of the mean light of the clear sky
  glow: 0.03, // TUNE, share of the light behind thin cloud that comes through it
  glowHue: 0.75, // TUNE, share of it that has the color of the cloud beside the funnel: the clear sky behind the rain would make blue edges
  dense: 1.2, // TUNE, how fast this light is lost on its way through the funnel, as a share of the extinction
  baseBehind: 0.4, // TUNE, light of the base of the storm behind the funnel, as a share of that of the sky that reaches it
  lightToWall: [0.04, 0.5], // TUNE, shares of the height of the base: lowering over which the light of the cloud changes into that of the funnel
  wallSlope: 0.5, // TUNE, share of its slope with which the flare gets the light of the horizon, and none at the cloud, whose base is flat: with all of it a rim shines
  // The same around a wide tornado, whose funnel begins near the rim of the wall cloud: the slope of this rim toward the open side, the share of the light on the
  // side turned away, and the cosines toward the open side between which it becomes all of it.
  wideRim: { slope: 0.7, shaded: 0.3, turns: [-0.3, 0.5] }, // TUNE
  widestShadow: 800, // TUNE, m, greatest radius of its shadow in the haze
  wallShade: { slopes: [-0.05, 0.25], way: 440 }, // TUNE, slopes away from the sun between which the way through the cloud, m, grows to all of it
  toWall: [30, 130], // TUNE, m of lowering over which the detail of the wall cloud changes into that of the funnel
  // A vortex with an `rm` below the first of these is a thin rope, m. Its top is wider, dissolves in the cloud around the height of the base, m, and
  // is lit like the cloud, more and more over these m below the base.
  ropes: [60, 200], // TUNE
  ropeRim: 0.25, // TUNE, share of `rim`
  melt: 35, // TUNE
  melts: [0, 110], // TUNE
  overlap: 60, // TUNE, m, how far the funnel is drawn into the cloud above it
} as const;

/**
 * The small vortices of a wide tornado: narrow, dark columns of dust and cloud that wind around the calm body. A ray does not go through them in steps: how much
 * of each it meets is known at once from its shortest distance to the middle of the column. The wind has them closer to the axis, inside the drawn body
 * where nobody would see them, so they are drawn on its surface, at the angle of the wind.
 */
export const whirls = {
  out: { from: 0.55, by: 0.65, least: -0.1 }, // TUNE, in `rm`: one whose `orbit` is `from` is at the surface, others are farther out by this share of the difference
  joins: 0.7, // TUNE, share of the height of the base at which all of them have reached the surface
  winds: [0.15, 0.65], // TUNE, radians by which one winds around the body up to the base, in the direction of the wind
  radius: 0.55, // TUNE, of its cloud, in its own `rm`
  widens: 0.9, // TUNE, by which share it is wider at the base
  cloud: 4, // TUNE, optical thickness through its middle
  dust: { thickness: 4, wider: 1.9, height: 0.5 }, // TUNE, the same for the dust around its foot, times wider than its cloud, and height as a share of that of the base
  grows: 0.4, // TUNE, share of its life after which it reaches the cloud: it begins in the dust at the ground
  ends: [0.55, 1], // TUNE, shares of the height of the base between which it goes over into the cloud
  frays: { tile: 9, moves: 0.45, uneven: 0.45, climb: 0.35, spin: 0.12 }, // TUNE, size of a tile of the noise in its radius, how far it moves the outline, in the radius, how much it changes the density, and how fast it rises, as a share of `vm`, and turns, tiles/s
  light: 0.8, // TUNE, share of the light that the body gets at the same place
  round: 0.45, // TUNE, how much its own round shape changes this light, as a share of the direction of the surface of the body
  // It also hides the light behind the dust before it, which is thicker than what is seen of the column itself: by how much this dust gets darker, and the power of what
  // the dust lets through with which this ends.
  shades: { by: 0.6, power: 0.3 }, // TUNE
} as const;

/** How the detail of the funnel and the dust turns with the wind. */
export const swirl = {
  // Air turns faster near the axis, so one pattern would be wound up. There are two, each of which begins anew after this
  // time while the other one is seen.
  period: 8, // TUNE, s
  mostShear: 2.5, // TUNE, radians by which a pattern is wound up at most before it begins anew
  /**
   * The noise is wound around the axis. It repeats `around` times in a turn and after `up` upward, in `rm`, and climbs `turns`
   * of that in a turn, like the air. Outward it repeats when the radius grows by e^`out`, and runs inward by `inward` tiles in a
   * turn. The largest lumps are an eighth of a tile.
   */
  strands: { around: 1, up: 3, turns: 0, out: 2, inward: 0 }, // TUNE, whole numbers but for `up` and `out`; no turns: faint bands across the column
  finer: 3, // TUNE, a whole number: how much smaller the small detail is
  smallShare: 0.26, // TUNE
  patches: 0.4, // TUNE, how much stronger the lumps are in some places than in others
  broad: 0.7, // TUNE, share of a smooth noise of the size of the large lumps, without which they look like scales
  // Two waves push the strands together and apart, or they would be as wide and as far from each other everywhere: by how many
  // tiles, how many of them there are in a tile upward and, a whole number, in a turn. The first also makes them stronger and weaker.
  uneven: [{ by: 0.09, up: 0.8, around: 1 }, { by: 0.05, up: 1.7, around: -2 }], // TUNE
  bunches: 0.4, // TUNE
  warp: 0.3, // TUNE, tiles, by which the large detail bends the small one
  climb: 0.3, // TUNE, speed at which it rises, as a share of `vm`
  leastRadius: 90, // TUNE, m, a thinner vortex keeps the detail of this one
} as const;

/** Torn, thin cloud that hangs beside the funnel and turns with it. The noise is that of `swirl`, wound otherwise. */
export const wisps = {
  strands: { around: 2, up: 2, turns: 1, out: 2.4, inward: 0 }, // TUNE, as in `swirl`
  smallShare: 0.45, // TUNE
  density: 0.4, // TUNE
  reach: 0.8, // TUNE, how far from the surface, share of the radius
  most: 95, // TUNE, m, but no farther
  from: [-0.05, 0.4], // TUNE, values of the detail at which they begin and are complete
  thinner: 0.35, // TUNE, by how much less of the detail is left of them at their outer end
  low: [0.2, 0.5], // TUNE, shares of the height of the base: up to the first there are most of them, from the second on few
  high: [0.6, 0.9], // TUNE, and there it is the other way round
  middle: 0.25, // TUNE, share of them in between
  lit: 0.35, // TUNE, how much the side of the light counts for them
} as const;

/**
 * What the dust comes from. Over plants there should be little of it, gray-brown and see-through; Aleksei chose a denser, slightly warmer skirt for the picture. Bare or ploughed soil gives much more, which may
 * hide the lower funnel. There is no map with bare fields yet, so only grass is used.
 * `extinction`: 1/m, where it is densest. `higher`: its height as a share of that in `dust`. `climbs`: density of what climbs around the vortex when it is complete,
 * which it is only in the strongest wind. `gray`: how much paler its color is than that of the soil. `lightness`: airborne dust is dry and fine, so it is this much lighter than the soil.
 */
export const grounds = {
  grass: { extinction: 0.0068, higher: 0.7, climbs: 0.28, gray: 0.65, lightness: 2.9 }, // TUNE
  soil: { extinction: 0.014, higher: 1.5, climbs: 0.9, gray: 0.15, lightness: 2.6 }, // TUNE
} as const;
export type Ground = keyof typeof grounds;

/** Dust that the wind of the tornado lifts from the field. */
export const dust = {
  /**
   * m/s, wind of the tornado at the ground from which dust rises. Bare dry soil begins to move at a friction velocity of 0.2 to
   * 1 m/s (D. Gillette et al. (1980), J. Geophys. Res. 85, 5621-5630, from memory), which over this field is 3 to 13 m/s at a
   * height of 10 m. Most of the field is covered with plants, so it takes more.
   */
  threshold: 20, // TUNE
  fullSpeed: 95, // TUNE, m/s, at which the dust has its full density; it follows the flux of B. White (1979)
  fluxPower: 0.35, // TUNE, power of that flux with which the density grows: less than 1 shows the dust of weak tornadoes too
  heightPerSpeed: 1.7, // TUNE, m of height for every m/s over the threshold
  leastStrength: { share: 0.5, over: 5 }, // TUNE, density in the weakest wind that lifts it, m/s over the threshold until it is reached: a weak whirl is seen too
  leastHeight: 25, // TUNE, m, in the weakest wind that lifts it
  mostHeight: 250, // TUNE, m
  widest: 3, // TUNE, in `rm`: the dust ends where the wind falls below the threshold, but not farther out
  hollow: 0.35, // TUNE, how much less dust there is at the axis than at the core
  spread: 0.5, // TUNE, how much wider it is above than at the ground
  // TUNE, the dust that climbs around the vortex: height as a share of that of the skirt and at most of the base of the cloud, width in `rm`
  // It comes in through the circle around the vortex and rises through a ring that is as many times wider as thicker, so over a radius of `full`, m, there is
  // less of it in every cubic meter: else it would hide a wide funnel.
  sheath: { height: 4, ofBase: 0.9, width: 0.55, full: 250 },
  // Dust around the tip of a funnel that nearly touches the ground: width in `rm`, density, m above the tip where it ends, and the
  // height of the tip, m, from which there is none.
  pillar: { width: 0.5, density: 0.7, above: 130, reach: 260 }, // TUNE
  strands: { around: 4, up: 2.4, turns: 1, out: 1.2, inward: 1 }, // TUNE, as in `swirl`
  billows: 0.36, // TUNE, how much of the density below the detail adds or takes away
  // Tongues of dust climb higher than the rest and wind around the vortex: how many of two sizes, m of height in which one winds by a radian, how much
  // they stretch the dust upward, and how much denser it is in them.
  tongues: { around: [4, 7], up: [70, 40], higher: 0.42, denser: 0.4 }, // TUNE
  uneven: [0.18, 0.4], // TUNE, by how much slow waves around the vortex change its radius and its height
  edge: [0.05, 0.75], // TUNE, density without the detail at which the dust begins and at which it is complete
  smallShare: 0, // TUNE, as in `swirl`
  shade: [0.75, 0.5], // TUNE, light in the billows: mean, and how much more or less there is on them and in the creases
  lucid: 0.4, // TUNE, share of the light at the horizon behind the dust that comes through to this side
  dark: 1, // TUNE, share of the light from all sides on the side turned away from the sun
  darkKey: 0.12, // TUNE, share of `funnel.key` there: the dust scatters it on, or it would be black under the storm
  onFunnel: 0.55, // TUNE, share of its light that the funnel gets at least inside the dust
  veil: [0.75, 0.62, 0.5], // TUNE, red, green and blue of the light from all sides that is left inside the thickest dust
} as const;

/** The ray through the funnel and the dust. */
export const vortexRay = {
  steps: 96, // TUNE
  leastStep: 2, // TUNE, m
  angle: 0.0008, // TUNE, m of the shortest step for every m of the distance
  radiusShare: 0.4, // TUNE, the shortest step as a share of the radius
  dustSteps: 10, // TUNE, along the radius of the dust
  mostDustStep: 120, // TUNE, m, but no longer: with longer ones the dust of a wide tornado shows the pattern of the random numbers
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
  colors: [0x3b342b, 0x59534a, 0x434b2d], // TUNE, wood, sheet metal and torn plants
} as const;
