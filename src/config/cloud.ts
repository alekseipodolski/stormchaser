// The shape of the cloud, docs/SPEC.md section 10, "Shape of the cloud". Sizes given "in mesoR" are shares of the radius of
// the mesocyclone, 2 to 3 km. The published sizes are listed in that section.

/** The tower: the updraft of the storm, which stands on the flat base without rain. */
export const tower = {
  radius: 1.8, // TUNE, in mesoR
  ahead: 0.4, // TUNE, in mesoR, from the mesocyclone forward to the middle of the tower: the rotation is at its rear edge
  startRadius: 0.35, // TUNE, share of the full radius when the phase `tower` begins
  startDepth: -800, // TUNE, m, height of the top over the base at that moment, so far below 0 that the sky is empty
  shoulder: 1.3, // TUNE, in radii of the tower, over which the side bends into the top
  overshootShare: 0.3, // TUNE, share of the greatest speed the parcel could have that is left at the EL
  stability: 0.02, // 1/s, buoyancy frequency of the lower stratosphere, a common textbook value
  maxOvershoot: 2000, // m, highest measured over the anvil, https://www.ssec.wisc.edu/~jasono/papers/bedka_jamc_feb2010.pdf
  leanShare: 0.5, // TUNE, lean = this * mean wind relative to the storm / greatest speed of the parcel
  maxLean: 0.5, // TUNE, m sideways for every m up
} as const;

/** The flat top that spreads downwind at the EL. */
export const anvil = {
  thickness: 2500, // TUNE, m, near the tower
  newThickness: 0.3, // TUNE, share of the thickness when it appears
  thicknessShare: 0.3, // TUNE, at most this share of the height of the storm
  thinning: 48_000, // TUNE, m downwind over which the thickness halves
  edge: 8000, // TUNE, m from the rim inward to the full thickness
  spread: 8000, // TUNE, m, how far it reaches beyond the tower on all sides when it is new
  ageSpread: 7000, // TUNE, m, the same added with time
  ageTime: 1200, // TUNE, s, over which that happens
  drift: 120, // TUNE, s, the wind moves its middle this far from the tower
  start: 300, // TUNE, s from the start of the run, when it begins to stretch downwind: the shortest phase `tower`
  opening: 0.85, // TUNE, share of the growth of the tower at which it appears
  maxLength: 70_000, // TUNE, m, that it approaches; real ones reach 300 km
  widening: 0.25, // TUNE, m to each side for every m downwind
  overhang: 6000, // TUNE, m, how much farther than the rain it reaches on all sides
  overRain: 0.2, // TUNE, how far it covers the cloud over the rain on a day without a neck, 1 for all of it
  corner: 7000, // TUNE, m, over which its rear and its sides bend into each other there
  flare: 1500, // TUNE, m, over which tower and anvil merge at the top of the anvil
  // Below that they merge in a wide curve that is steep at the tower and nearly level at the rim: ice that flows out of a neck at middle heights.
  neck: 0.6, // TUNE, this width as a share of the height from the base to the underside of the anvil
  neckFrom: 3000, // TUNE, m under the top, over which this width is reached
  neckSoft: 450, // TUNE, m that this curve adds to the cloud, from which it is smooth ice without the heads of the tower
  rainFlare: 3400, // TUNE, m, the same for the cloud over the rain
  rainFlareFrom: 1500, // TUNE, m under the top, and m from the tower, over which that begins
  rainFlareTo: [0.3, 0.8], // TUNE, shares of `edge` from the rim inward, between which it ends: only there the anvil is thin
  remnant: 0.6, // TUNE, share of its density and thickness that stays when the storm has ended
  frays: 360, // TUNE, m, by how much more than elsewhere the noise moves its thin rim
  frayed: 0.45, // TUNE, share of `edge` from the rim inward over which this ends
  farDown: 15_000, // TUNE, m downwind over which `frays` and `rainFlare` begin: toward the wind the rim has round heads
  fraysBelow: 600, // TUNE, m of height around the EL over which it ends upward
} as const;

/**
 * The cloud above the rain, ahead and to the left of the updraft. Its place, direction and size are fitted to the rain of the
 * day; these values say how. Its underside rises outward and downwind from the heaviest rain. Heights are shares of the
 * height of the body, from the LCL to the middle of the anvil.
 */
export const forwardFlank = {
  rain: 1, // TUNE, mm/h at the ground; there is cloud wherever it rains more
  heavyRain: 10, // TUNE, mm/h; where it rains more the cloud is low
  mesoSpeeds: [2.5, 5, 10, 20, 30], // TUNE, m/s, `mesoV` for which the rain is computed
  mesoRadius: 2500, // the middle of the range in src/config/storm.ts
  margin: 1800, // TUNE, m, how much farther it reaches than the rain
  rise: 0.5, // TUNE, height of the underside over the farthest rain; it grows with the square of the distance
  heavyHeight: 0.25, // TUNE, height by which it covers the heavy rain, beside that
  fullHeight: 0.45, // TUNE, height by which it covers all of the rain, beside that
  shoulder: 0.3, // TUNE, in heights of the body, over which its side bends into its top
  corner: 6000, // TUNE, m, over which its rear end and its sides bend into each other
  // Over the heavy rain it is a low wide body, whose roof goes in and up to a neck: there it is only as wide as `neck`, a share of its width at the LCL, and
  // from there the ice of the anvil flows out. The light rain falls from the anvil.
  roof: { from: 0.25, slope: 1.6 }, // TUNE, height of its edge; m inward for every m up
  lowerEdge: 1800, // TUNE, m, rounding of the edge between its side and its underside where the storm has a neck; without it that was a straight hard line
  lowerEdgeFrom: [2000, 8000], // TUNE, m from the side of the tower, between which this rounding begins: the thin end of the body beside the tower got a hole
  // Beside the tower the low body is lower, or it hid the neck: it begins this high over the base, m, and rises by `slope` for every m away from the tower.
  bay: { height: 1200, slope: 0.4 }, // TUNE
  neck: 0.45, // TUNE
  /**
   * The sheet is wider than the rain below it, which gets narrower to the far end and ends soon behind the tower, `behind` times as fast. From `from` m
   * before the border of the rain on the sheet dissolves, by e times over every `fades` m, torn by long waves of `torn` m. Not nearer to the tower than
   * `besideTower`, m. Only in the picture: for the light it is whole and stands there for the light rain, whose shadow the grid of the light does not have.
   */
  sheetRim: { from: -2500, fades: 600, torn: 1500, behind: 3, besideTower: [300, 2300] }, // TUNE
  /**
   * A trial until the author has decided, `?shelf=1`. The left rear corner of the sheet stuck out of the rain as a tongue of 3 to 4 km. There it dissolves `by` m
   * earlier: more to the left of the axis of the rain between the m of `left`, and less along it between those of `along`. The bright face of the sheet toward
   * the evening sun is right beside that corner and stays; with the whole rim shorter it lost its light.
   */
  sheetShorter: { isOn: false, by: 3000, left: [3000, 8000], along: [2000, 9000] }, // TUNE
  /**
   * Under the anvil the tower and the core of the heavy rain are one round column: its middle lies `toRain` m from that of the tower toward the heaviest
   * rain, its radius is `radius` m at the base and grows by `widening` for every m up. That gives 13 km at a height of 6 km, an estimate of the research.
   */
  column: { toRain: 3000, radius: 4700, widening: 0.32 }, // TUNE
  /**
   * The cloud over the rain is a flat sheet: it reaches `wide` m farther than the narrow part of the rain, and its top is at `height`, m above the base.
   * Long waves make its top uneven by `bumps` m and its rim by `ragged` m. It frays over `soft` m. `even`: share of `rise` that is left of its underside.
   */
  sheet: { wide: 3500, height: 1850, bumps: 500, ragged: 1300, soft: 1300, even: 0.15 }, // TUNE
  toTower: 3500, // TUNE, m, over which it and the tower bend into each other
  neckMerge: 3000, // TUNE, m, over which roof and neck bend into each other
  // Without an anvil that is thick enough to rain, it covers all of the rain itself, as a cone up to its top: before the anvil has opened and when the storm ends.
  // The same on a day whose anvil is thin, because the storm is low, or is not carried over the rain: the light rain cannot fall from it.
  neckDepths: [4000, 8500], // TUNE, m, height of the storm above the base, between which the neck forms
  neckAlong: [0.6, 0.88], // TUNE, cosine of the angle between the rain and the wind that carries the anvil, between which it forms
  neckTime: 700, // TUNE, s from `anvil.start`, over which it forms
  neckSpeeds: [2, 10], // TUNE, m/s, `mesoV` between which the neck forms
  youngBehind: 12_000, // TUNE, m, how much farther it reaches to the rear without a neck
} as const;

/**
 * Three waves over the ground plan of a storm with a neck. They cut into the rim of its anvil, which was as even as that of a plate. They only take cloud away,
 * so the smooth shape is a safe bound for a ray. They are dear, so they are only computed near the surface of the rim. With a `depth` of 0 there are none.
 */
export const unevenStorm = {
  lengths: [14_500, 8900, 5300], // TUNE, m
  directions: [35, 118, 160], // TUNE, degrees
  // With 3500 m, most of it in the longest wave, the top was like folded cloth from 45 km: a rim that is nearer looks higher.
  rim: { shares: [0.2, 0.35, 0.45], depth: 1900 }, // TUNE, the shares are 1 in all; m
  period: 2400, // TUNE, s, in which the slowest of them comes back
} as const;

/** The lower base under the mesocyclone. */
export const wallCloud = {
  radius: 0.45, // TUNE, in mesoR, at the bottom
  // A wide tornado lowers the base beyond this too, so the wall cloud is at least this wide, in `rm`, or its rim would cut the funnel off.
  aroundTornado: 2.1, // TUNE
  // A tornado between these `rm`, m, takes up more and more of the wall cloud, which then ends all around it: no longer tilted and with small lumps.
  calmed: [210, 400], // TUNE
  slope: 0.7, // TUNE, m outward for every m up
  widest: 320, // TUNE, m outward at most, so that a deep one does not fill the clear slot
  above: 300, // TUNE, m, how far it reaches into the cloud above the base
  merge: 200, // TUNE, m
  collarRadius: 3, // TUNE, in `rm`: the lowering that carries the top of the tornado when it leaves the wall cloud
  minCollar: 250, // TUNE, m
  collarSpeed: 20, // TUNE, m/s, `vm` from which the collar has its full depth
  // It is lopsided: its radius changes along the rim by these shares, once and twice around it, and its bottom is tilted.
  lopsided: [0.2, 0.13], // TUNE
  tilt: 0.25, // TUNE, how much lower the bottom is at one side of the rim, as a share of its depth under the base
  mostTilt: 100, // TUNE, m
  lumps: 210, // TUNE, m, how far the noise moves its rim, whose lower edge is torn
  lumpsShare: 0.55, // TUNE, at most this share of its depth
  lumpsFrom: [0.4, 0.8], // TUNE, in radii from its middle, where it has the lumps of the base, to where these are complete
} as const;

/**
 * The tail cloud: a low, flat band of scud from the side of the rain into the wall cloud, which gets thinner outward and ends in shreds.
 * It comes and goes with the wall cloud.
 */
export const tailCloud = {
  depth: 330, // TUNE, m, at most this much of the depth of the wall cloud under the base counts for the sizes below
  length: 1.9, // TUNE, in mesoR, from the rim of the wall cloud to its tip
  halfWidth: 1.2, // TUNE, at the wall cloud, as a share of that depth
  halfHeight: 0.6, // TUNE, the same upward
  // How much of its half height it loses on the way to its end: evenly, and from the share `from` of the way on by `torn` more. In all this is more than
  // all of it, so only the lumps are left there as shreds. Without the second part it was a needle.
  thinner: { evenly: 0.4, from: 0.45, torn: 1.05 }, // TUNE
  height: 0.35, // TUNE, of its middle above the bottom of the wall cloud, as a share of that depth
  rise: -0.25, // TUNE, how much higher its tip is, as a share of that depth
  bend: 0.3, // TUNE, how far its tip bends to the right, seen from the wall cloud, as a share of its length: air that spirals in
  // Every storm has a tail of its own. These are the most by which it differs from the values above, up and down: `length` and `thickness` as shares of
  // them, the others in the same units. `arch` and `sway`: how far its middle is higher than its ends, a share of that depth, and more to the right, a share
  // of its length. A part of each, `moves`, comes and goes with the time, once in one of `periods`, s.
  varies: { length: 0.3, thickness: 0.25, height: 0.2, rise: 0.3, bend: 0.2, arch: 0.25, sway: 0.06 }, // TUNE
  moves: 0.4, // TUNE
  periods: [700, 1100], // TUNE
  // It goes on into the wall cloud, whose rim is uneven, and up: this far, in radii of that one, and m up for every m. With an end at
  // the rim it was a ball beside it.
  into: 0.7, // TUNE
  climb: 0.35, // TUNE
  // Its root is a wedge: air rises fast where it meets the wall cloud, so there it is cloud up to `above`, m over the base, and its upper side comes down
  // from there over the share `reach` of its length. It is also wider there, by the share `wider`. Without it a gap of sky was between it and the base.
  root: { above: 120, reach: 0.65, wider: 0.6 }, // TUNE
  // How far the noise moves its surface: at most this share of the lumps that the rim of the wall cloud has without a wide tornado, and at most
  // `lumpsOfSize` of half of its height there and `scraps`, m, which grows from the wall cloud to the end. With more the noise cuts it through. With the
  // small lumps around a wide tornado it was a blade with straight edges.
  lumps: 0.65, // TUNE
  lumpsOfSize: 0.85, // TUNE
  scraps: [20, 190], // TUNE
  // Share of the width of the edge of the base that is left at its end, whose shreds are thin: with all of it they would be a mist. It begins at `from` of the way.
  edge: { share: 0.45, from: 0.25 }, // TUNE
  // Its lumps are drawn out along it, like the air that flows in. The bands of the base go around the wall cloud, so they would cross
  // it, one after the other, like beads. How many times longer than wide the large ones are, how many times smaller the small ones are along it and
  // across it, whole numbers, the share of the large ones, that of the small ones at the wall cloud and at the end, not more than 1 in all, and how fast
  // they move toward the wall cloud, m/s. The large ones are as wide as the smallest of the wall cloud. Longer and stronger they cut the end off as a dark
  // lump, and with more of the small ones near the wall cloud the tail was a speckled patch beside it.
  detail: { longer: 2, finer: [3, 2], large: 0.5, small: [0.12, 0.35], speed: 10 }, // TUNE
  // Only the picture has these scraps: the same whole numbers, and their share.
  finest: { finer: [6, 5], share: 0.12 }, // TUNE
  merge: 160, // TUNE, m
  blend: 200, // TUNE, m, over which the lumps of the base and the wall cloud give way to its own
  hidden: 400, // TUNE, m, how much smaller than nothing its height is before it appears
} as const;

/**
 * Smooth grooves in the side of the lower tower, where the air rises and turns at once: bands that wind up around it
 * counterclockwise like the thread of a screw. And flat steps in the base.
 */
export const plates = {
  mesoSpeeds: [8, 24], // TUNE, m/s, `mesoV` with which they appear and are complete
  helicity: [0, 200], // TUNE, m²/s², storm-relative, 0-3 km: a day with less has only the share `least` of them
  least: 0.35, // TUNE
  spacing: 1700, // TUNE, m from one up to the next
  threads: 6, // TUNE, whole number, how many of them wind around the tower side by side: this many times `spacing` is what one climbs on the way around
  underside: 0.4, // TUNE, share of it that the steeper underside takes; above it the band slopes back
  size: 0.28, // TUNE, in lumps of the tower, how far they reach out and in
  uneven: 0.3, // TUNE, in bands, how far the large lumps bend them up and down
  height: [2200, 6000], // TUNE, m above the base, between which they give way to the heads
  within: [1.25, 1.8], // TUNE, in the same radii, between which they end: on the low body over the rain they were rings
  outside: [0.4, 0.8], // TUNE, in radii of the tower from the mesocyclone, between which they begin: closer in, on the wall behind the clear slot, they would be steep
  share: 1, // TUNE, how much of the heads they replace where the cloud is calm
  wild: 0.8, // TUNE, the same where it is wild
  // Under the outer base, where it is not torn, they sweep on toward the middle: whole numbers of tiers from one to the next, how many
  // wind in side by side, the share of one that its steeper side takes, and how far they reach down and up in lumps of the base.
  // They end between the distances `from`, m from the middle. Closer in they would be straight rays from one point for somebody
  // near the wall cloud, who looks along them.
  inBase: { tiers: 4, threads: 3, hollow: 0.45, size: 0.18, from: [3000, 4000] }, // TUNE
  baseSteps: 2, // TUNE, steps in the base for every lump of it
  baseShare: 0.4, // TUNE, how flat these are, 1 would be level
} as const;

/**
 * The underside near the tornado hangs down in tiers: rings around the middle, wound like a spiral, each with a lip that is torn
 * and a dark hollow behind it. Farther out the base is calm.
 */
export const tiers = {
  reach: [1.4, 2.15], // TUNE, in radii of the wall cloud from its middle, between which the torn part of the underside ends
  from: [100, 450], // TUNE, m from the middle, between which they begin; rings do not become spokes there like the bands
  spacing: 520, // TUNE, m outward from one lip to the next
  threads: 1, // TUNE, whole number, how many tiers farther out the lip is after a way around
  slant: 0.8, // TUNE, m outward that count for every m up, so that the wall has them too
  hollow: 0.4, // TUNE, share of a tier that its steep side takes
  size: 0.15, // TUNE, in lumps of the base, how far they reach down and up. With `scraps` and the first of `baseShares` not more than 1 in all
  lumps: 0.55, // TUNE, how much of the greater lumps of the wall cloud they have, 0 would be those of the base
  even: 0.6, // TUNE, share of it that is left where the cloud is calm, so that a tier ends somewhere on its way around
  crooked: 0.25, // TUNE, in tiers, how far the bands bend the lips
  scraps: [0.22, 0.3], // TUNE, shares of the two sizes of bands where the base is torn, in place of those in `baseShares`
  hollows: 0.3, // TUNE, share of them that is left in the hollows: most scraps hang at the lips
  below: [30, 160], // TUNE, m under the base, between which everything is as torn as here, also the tail cloud
  calm: 0.7, // TUNE, share of the bands that is left farther out
} as const;

/** The gap that the RFD clears behind the wall cloud. */
export const clearSlot = {
  distance: 0.95, // TUNE, in mesoR, from the center of the mesocyclone to the middle of the gap
  halfWidth: 0.4, // TUNE, in mesoR
  startWidth: 0.9, // TUNE, share of the width with which it begins
  from: -35, // TUNE, degrees counterclockwise from the rear: the end that stays
  to: 95, // TUNE, degrees, where the other end arrives with rfd = 1
  depth: 3000, // TUNE, m above the base
  depthShare: 0.4, // TUNE, at most this share of the height of the storm
  deepening: 1.75, // TUNE, how fast it gets deeper at first; 1 is an even rate
  edge: 250, // TUNE, m, rounding
  calm: 0.85, // TUNE, share of the lumps of the tower that is missing low beside the gap: behind it the tower is so thin that they would tear holes
  calmWithin: 900, // TUNE, m from the gap
  calmDepth: 1500, // TUNE, m above the base, where the lumps are whole again
} as const;

/** Smaller towers that grow to the right rear and are drawn into the main one. */
export const flankingLine = {
  towers: 4, // TUNE
  length: 9000, // TUNE, m, from the middle of the main tower to where they begin
  period: 480, // TUNE, s, between two of them
  height: 0.6, // TUNE, share of the height of the storm that they would reach at the main tower
  heightSpread: 0.3, // TUNE, how much lower than that the lowest can be
  radius: [0.3, 0.65], // TUNE, in mesoR, at the far end and at the main tower
  growth: 0.3, // TUNE, share of the way over which they grow to that radius
  fullMesoSpeed: 15, // TUNE, m/s, `mesoV` from which the line is complete
  merge: 500, // TUNE, m
  // Below, their side bends into their flat base over `foot`, m, and their lumps are complete this far above the base, `lumpsFrom`, m. With the sharp corner and
  // the smooth lowest 700 m of the main tower the foot of a far one was a box with straight edges under the nearer base.
  foot: 1000, // TUNE
  lumpsFrom: 250, // TUNE
  lumps: 0.55, // TUNE, share of the lumps of the main tower that the others have: they are only 0.4 to 1 km wide and would be one round head
  fineShare: 0.6, // TUNE, share of the small heads in them, without the grooves of the main tower
  alone: [800, 1400], // TUNE, m along the line from the side of the main tower, whose lumps reach 800 m, between which its detail gives way to theirs
  aloneBelow: [2000, 3500], // TUNE, m above the base, between which this ends: those that stand beside it are lower
} as const;

/** The small cumulus of a day without an LFC. */
export const cumulus = {
  depth: 700, // TUNE, m
  radius: 900, // TUNE, m
} as const;

/** The fine detail: noise that moves the surface in and out. `lumps` is the furthest it gets, m. */
export const cloudDetail = {
  towerLumps: 800, // TUNE, m
  lowLumps: 650, // TUNE, m, on the low body over the rain, together with:
  /** There the largest size, `x`, is only x / (1 + this * |x|), or single heads stood out as balls 1 km wide, like bubbles before the cloud. */
  lowEven: 1.8, // TUNE
  /**
   * The detail of the low body fades downward: between these heights above the base, m, the small heads and the round large ones give way to
   * smooth swellings, as on photos, where the shaded lower part is quiet. `round`: share of the smooth ones above, or the border of a head is a circle.
   */
  lowCalm: { height: [600, 3400], round: 0.3 }, // TUNE
  flankLumps: 600, // TUNE, m, on the cloud over the rain, whose underside is ragged
  anvilLumps: 140, // TUNE, m
  flankCalm: [0.1, 0.55], // TUNE, shares of the height of the cloud over the rain, between which its lumps become those of the anvil
  fullDepth: 8000, // TUNE, m, height of a storm from which the lumps have their full size
  baseLumps: 75, // TUNE, m, on the flat base and the middle of the wall cloud
  endLumps: 800, // TUNE, m, on the underside while the cloud dissolves from below
  baseDepth: 700, // TUNE, m above the base, over which the lumps of the tower grow
  flankDepth: 300, // TUNE, m, the same for the cloud over the rain
  coarseTile: 12_800, // TUNE, m, after which the large lumps repeat; the largest are an eighth of it
  fineTile: 2900, // TUNE, m, the same for the small ones
  /**
   * The smooth noise that is read with the large lumps says where the cloud is calm and where it is wild: up to the first value
   * and from the second.
   */
  wild: [-0.45, 0.45], // TUNE
  fineShares: [0.27, 0.32], // TUNE, of the round heads of the tower where it is calm and wild; toward the streaks of the anvil it goes to 0
  warp: 160, // TUNE, m, how far the large lumps push the small ones aside, which crowds them here and spreads them there
  fineWisps: 0.3, // TUNE, the same in the anvil and the cloud over the rain
  // Round heads like those of the tower on the sides of the anvil and of the cloud over the rain next to it; the rest is smooth.
  billows: 0.8, // TUNE, share of them beside the tower
  billowLumps: 480, // TUNE, m
  billowReach: [2000, 15_000], // TUNE, m from the side of the tower, between which they end
  lowHeads: [0.06, 0.2], // TUNE, shares of the height of the cloud over the rain, between which its low body gets the heads of the tower
  billowDepth: [300, 2200], // TUNE, m under the top, between which they begin: the upper face is smooth
  /**
   * The underside has a third size of lumps, and shares of its own for the large, the small and these. All curve inward
   * counterclockwise, like the air that flows in: the middle is turned by `spiral` radians against the surroundings, half of them
   * within `spiralFrom`. The last two are also drawn out to bands: their noise goes around the middle in `around` tiles. The
   * large ones bend these bands a little and make them wide here and narrow there. The smallest are torn scraps along them.
   */
  baseTile: 1700, // TUNE, m, after which the smallest lumps repeat; the largest of them are an eighth of it
  baseShares: [0.12, 0.56, 0.26], // TUNE; the last one times `scraps`
  baseRise: 3, // TUNE, m/s, at which the smallest climb
  // The turning also shears the lumps, by up to half of this. With 2.6 they were three times as long as wide, a fan of rays from one
  // point for somebody near the wall cloud, who looks along them.
  spiral: 0.75, // TUNE
  spiralFrom: 2000, // TUNE, m from the middle
  around: [2, 6], // TUNE, whole numbers, or there would be a seam
  bent: [0.02, 350], // TUNE, how far the large lumps push the bands: in turns around the middle, and outward in m
  scraps: [0.75, 1], // TUNE, times the share of the smallest, where the cloud is calm and where it is wild
  bandsFrom: [150, 900], // TUNE, m from the middle, between which the bands begin: in the middle they would be spokes
  inward: 5, // TUNE, m/s, at which the bands move toward the middle
  wallRing: [1.9, 2.4], // TUNE, in radii of the wall cloud, over which its turning gives way to that of the tower
  // Only the picture has these: they are too small for the light and for the CPU.
  /**
   * Small heads on the low body over the rain, and from outside also on the tower and the flanking line: up to this share of them, where
   * the cloud is wild. With all of them everywhere the low body was like gravel, and with none its heads were smooth balls, like cotton wool.
   */
  smallHeads: 0.2, // TUNE
  /**
   * The round column under the anvil, see `forwardFlank.column`, has none of the small heads: up to the first distance outside of it, m, and from the second on
   * the tower has all of its own. Each threw a shadow of its own in a low sun, and the side toward it was full of dark specks and ragged patches.
   * Its large heads are as even as those of the low body, see `lowEven`, or a deep notch between two of them stayed as one dark speck.
   */
  calmColumn: [700, 1800], // TUNE
  // Only the picture: from here on, m from the eye, the tower and the flanking line have no more of them than the low body.
  smallHeadsReach: [9000, 16_000], // TUNE, m
  finestTile: 320, // TUNE, m, the same for the smallest scraps
  finestShare: 0.12, // TUNE, in lumps of the base, how far they are cut into the surface
  finestCalm: 0.9, // TUNE, share of it where the base is not torn
  finestReach: [3500, 9000], // TUNE, m from the eye, over which they fade out before they are smaller than the rays
  smallestReach: [14_000, 30_000], // TUNE, m, the same for the lumps of `baseTile`
  streaks: 4.5, // TUNE, how much longer the detail of the anvil is along the wind
  /**
   * The anvil is not the same everywhere: in large areas its streaks are nearly smooth, and there it can have mammatus. With streaks of one
   * strength its side toward the evening sun was as even as corrugated iron. For the same reason the noise of the areas pushes the streaks
   * aside by `bend`, m along them and across: they turn a little and are longer here and shorter there. With twice as much they were swirls.
   */
  areas: { tile: 51_200, streaks: [0.12, 1], from: [-0.2, 0.6], bend: [400, 700] }, // TUNE, m, after which they repeat, the largest are an eighth of it; the share of the streaks, and the noise between
  rise: 8, // TUNE, m/s, at which the lumps climb the tower
  towerTurn: 0.004, // TUNE, rad/s, counterclockwise
  wallTurn: 0.015, // TUNE, rad/s: 25 m/s in 2.5 km give 0.018 at the center
  turningEdge: 2000, // TUNE, m, width of the ring around the tower over which the turning ends
  mix: 1500, // TUNE, m, over which the look of the tower changes into that of the anvil
} as const;

/**
 * Mammatus: smooth pouches that hang from the underside of the anvil and from the high part of the cloud over the rain. They are 1 to 3 km wide and about 0.5 km long, and one lasts about 10
 * minutes: https://en.wikipedia.org/wiki/Mammatus_cloud, a secondary source; the review behind it, Schultz et al. (2006), J. Atmos. Sci. 63,
 * 2409-2435, could not be read. The noise makes them from the large lumps, an eighth of `cloudDetail.coarseTile` wide.
 */
export const mammatus = {
  lumps: 520, // TUNE, m, how far they hang down and the creases between them go up
  edge: 130, // TUNE, m, over which they reach their density: they look firm, unlike the rest of the anvil
  under: [700, 1500], // TUNE, m under the top of the anvil, between which they begin: its upper face has none
  rim: [0.06, 0.25], // TUNE, shares of `anvil.edge` from the rim inward, between which they begin: at the rim the anvil is too thin
  besides: [1500, 5000], // TUNE, m from the side of the tower, between which they begin
  // The side of the cloud over the rain, which is all that one sees from the rear, has them between these shares of its height: they begin, are complete,
  // begin to end and end. At its upper rim they were stones that stuck out. They are only this share of those of the anvil, so they are lower and softer.
  overRain: { height: [0.08, 0.25, 0.55, 0.8], share: 0.6 }, // TUNE
  underAnvil: [0.45, 0.85], // TUNE, the same shares, between which that side begins to have those of the anvil where the anvil is over it
  patches: [-0.5, 0.1], // TUNE, of the smooth noise, between which a part of the underside gets them
  areas: [-0.15, 0.3], // TUNE, of the noise of `cloudDetail.areas`, between which they end: they hang where the streaks are weak
  flat: 0.35, // TUNE, how much slower their pattern changes upward: they are pouches and not balls
  from: [500, 1300], // TUNE, s after the anvil begins to spread, between which they form
} as const;

/**
 * The rear of the storm, which one sees face-on and lit by the evening sun: broad shallow folds, round pouches in patches and weak streaks. The heads
 * of `mammatus` have straight creases between them. From below the pouches hide these, but face-on they were paving stones. So here the
 * pouches are the smooth noise folded at 0, whose creases are curved and, by `soft`, rounded.
 */
export const rearFolds = {
  from: [-0.6, -0.25], // TUNE, in radii of the anvil downwind of its middle, between which the rear ends
  height: [0.08, 0.3], // TUNE, shares of the height of the cloud over the rain, between which they begin
  lumps: 740, // TUNE, m, how far all of it moves the surface, not more than `cloudDetail.towerLumps`
  edge: 800, // TUNE, m, over which the cloud reaches its density there. With 350 it had the hard skin of a rock
  // TUNE, whole numbers, how many times the folds and the pouches repeat in a tile of `cloudDetail.areas` along the wind and across it: they are up to 13 and
  // 4 km long and 6 and 2 km wide. As long as wide they were round pits like craters.
  finer: [[1, 2], [3, 6]],
  flat: 0.5, // TUNE, how much slower they change upward, or they stuck out of the outline as thin lobes
  shares: { folds: 0.55, pouches: 0.22, streaks: 0.13 }, // TUNE, at most 1 in all
  soft: 0.2, // TUNE, of that noise, over which a crease is rounded. With 0 they were cut in like the folds of a brain
  below: [1500, 4000], // TUNE, m under the top of the anvil, between which the pouches begin: at the rim they were knobs
} as const;

/** How dense the cloud is, 1 for the tower, and over how many meters it gets there from the surface. */
export const cloudDensity = {
  anvil: 0.3, // TUNE
  flank: 0.7, // TUNE
  towerEdge: 150, // TUNE, m
  leastScale: 0.5, // TUNE, the share of it that a low storm keeps
  baseEdge: 0.75, // TUNE, the share of it at the base, whose lumps are small
  flankEdge: 900, // TUNE, m
  thinEdge: 0.1, // TUNE, for `flankEdge` at most this share of the height of the body
  anvilEdge: 700, // TUNE, m
  softness: [1.6, 0.85], // TUNE, times the edge of the tower, where the cloud is calm and where it is wild
  baseWild: 0.6, // TUNE, share of this that the base has, whose steps are steep
} as const;
