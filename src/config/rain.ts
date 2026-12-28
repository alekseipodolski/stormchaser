// How rain, hail and lightning are drawn, docs/SPEC.md section 10, task 2.7. How much of them falls is in precipitation.ts.

/** What rain and hail do to light. Both only scatter it: water and ice absorb almost nothing of the visible light. */
export const rainOptics = {
  /**
   * Sizes of raindrops: J. S. Marshall and W. M. Palmer (1948), J. Meteor. 5, 165-166, N(D) = 8000 exp(-4.1 R^-0.21 D) per m³
   * and mm, with D in mm and R in mm/h (textbook values, the paper was not read again).
   */
  drops: { number: 8000, slope: 4.1, power: -0.21 },
  /**
   * mm/h. The distribution was measured for more rain than this. Below it the drops keep their sizes and there are fewer of
   * them, or a trace of rain that no radar shows would hide the horizon.
   */
  least: 1, // TUNE
  /** A drop much larger than the wavelength takes away twice the light that falls on it: half of that by diffraction. */
  efficiency: 2,
  /** mm, smaller ice is not called hail, by the definition of the World Meteorological Organization. */
  leastHail: 5,
} as const;

/** The curtains: rain that a ray through the cloud meets on its way. */
export const rainDrawing = {
  /**
   * Share of the extinction that is drawn, agreed with Aleksei on 2026-12-25. With all of it a gray wall closes the horizon under
   * the storm, and the bright strip of sky there is what makes the base and the tornado stand out. The radar, the maps and the
   * drops near the camera do not change, and the rain shades itself as much as before.
   */
  veil: 1 / 3, // TUNE
  /** Shares of the height of the base between which it becomes all of it: above, the rain hides the far side of the storm. */
  veilTop: [2, 4], // TUNE
  shadowTop: [1, 1.4], // TUNE, times the height of the base, between which `highShadow` begins
  /** 1/m, the same for the extinction: the core of about 40 mm/h and more stays a wall. */
  veilCore: [2e-3, 3.5e-3], // TUNE
  soft: 0.7, // TUNE, how the rain is smoothed between the cells of the map, 0..1, see `smoothRainAround`
  steps: 80, // TUNE, the most steps of a ray
  /**
   * m, the longest step in the bands of a tornado wrapped in rain, which are narrower than the rain of the map. Less than 0.6 of `coarse`, so
   * that a step of that length is always taken again: with 280 it depended on the way through the rain, and a sharp line was seen there.
   */
  bandStep: 240, // TUNE
  /**
   * m, the longest step; for long ways it grows to a `share` of them. One place stands for the whole step, and the shafts are 200 to 900 m
   * wide: with 900 m and 1/24 neighboring rays differed so much that the rain looked woven.
   */
  coarse: 450, // TUNE
  share: 1 / 48, // TUNE
  least: 60, // TUNE, m, the shortest step
  /**
   * The longest step of a ray that ends at the ground, as a share of its way. The ground has three times as much rain before it as the sky, see
   * `beforeGround`, so an error of a step counts three times: with `coarse` alone the row at the horizon had dashes.
   */
  toGround: 1 / 24, // TUNE
  depthPerStep: 0.45, // TUNE, optical thickness
  /**
   * A ray ends when less than this share of the light would pass, and the rest is left out. The sky behind can be 20 times as bright as
   * the rain in the shadow of the storm: with 0.01 the places where a ray just did not end were pale patches with ragged edges.
   */
  opaque: 0.0025, // TUNE
  hiding: 1.5e-3, // TUNE, 1/m at the camera, about 10 mm/h, from which on the rain soon hides the cloud
  wet: 0.02, // mm/h, where there is less in both maps nothing is looked for
  /** Rain and hail around a place take light from it. This is the way through them that stands for all directions, m. */
  highShadow: 4, // TUNE, times `ownShadow` above the base: there the sun comes to it only from the side, through more of it
  ownShadow: 1800, // TUNE
  fieldShadow: 300, // TUNE, m, the way through the rain at the camera that weakens the light from the horizon on the field
  ambient: 0.6, // TUNE, share of the light of the sky and the ground; 0.5 is the mean over all directions
} as const;

/**
 * The light strip: open sky under the base behind the storm, seen through rain. Rain scatters light mostly forward, so in front of a
 * bright sky it glows in the color of that sky and is no gray wall. Where the storm closes the sky behind, nothing changes.
 */
export const openStrip = {
  beyond: 9000, // TUNE, m behind the mesocyclone, seen from the camera, where the light of the sky is read
  height: 500, // TUNE, m, the same place
  open: [0, 0.2], // TUNE, shares of the light of the sky there between which it goes from closed to open
  strength: 2.5, // TUNE, brightness of the rain in units of the sky behind it. The next one takes away more than half in most rain
  shadow: 0.65, // TUNE, how much the rain around a place takes of this light: dense shafts are darker than the gaps
  spread: 0.1, // TUNE, sine of the elevation over which it fades away from the horizon
  elevation: 0.05, // TUNE, slope of the way to the point of the sky whose color it has: at the horizon it is pale, higher up blue
  /**
   * How much of it all of the rain along the ray leaves: 1 / (1 + (thickness / `half`)^`power`). Fitted to single photons in a curtain
   * 3 km deep and 1.5 km high, see docs/SPEC.md, 2.20: thick rain loses the light to the ground and to the cloud above. The thickness
   * is that of the map, without the veil and the shafts, from `reads` places over at most `reach` m, from where the light begins.
   */
  deep: { half: 15, power: 2.5, reads: 12, reach: 18_000 }, // TUNE
  /** Shares of the distance of the mesocyclone between which it begins: the storm hides that sky from the rain in front of it. */
  from: [0.65, 1], // TUNE
  /** Cosines of the angle between the ray and the way to the mesocyclone between which this counts. Past the storm all of the rain glows. */
  toStorm: [0.2, 0.8], // TUNE
} as const;

/**
 * Snow over the rain, which is only drawn. Particles of the map start within 4.5 km of the core and sink while the wind carries them away, so far from the core
 * the map ends some km under the anvil, and there was sky between the two. The snow is thinner and paler than rain and goes into the cloud without an edge, in
 * uneven strands. The bands far from the core fall from cells in the anvil that drift with its wind. Below it the wind is weaker, so their lower ends lag
 * behind, toward the tower: as the fallstreaks of cirrus, R. M. Worthington (2002), Ann. Geophys. 20, 711 (only an excerpt was read). They bend, the lower the more.
 * It never replaces the rain of the map: thinner rain high in the core laid bare the bright far rim of the anvil, a line across the picture.
 */
export const rainSnow = {
  from: 3000, // TUNE, m over the ground, below it the map is drawn as it is
  lifted: 0.2, // TUNE, above that the map is read only so much higher for every m
  /** m along the axis of the rain from its rear end, between which the snow begins: behind the tower it hung beside its lit side as a haze, and nearer it brightened the dark corner under the anvil. */
  behind: [2500, 9000], // TUNE
  rim: 3000, // TUNE, m from the rim of the anvil inward, over which all rain above `from` begins: without cloud above there is none
  into: 700, // TUNE, m above the smooth underside, over which it ends in the cloud
  thick: 1.5e-4, // TUNE, 1/m, the most extinction of the snow in the mean of its strands, the same from the anvil down to where it passes into the rain
  /** Shares of the way from `from` to the anvil, over which that limit comes in. */
  passes: [0.1, 0.85], // TUNE
  uneven: 0.32, // TUNE, the same, how much higher or lower that is in single strands
  /** m over the height where the air has 0 °C, over which the snow comes in: there it begins to melt, and some hundred meters below it is rain. */
  melted: [-500, 0], // TUNE
  tiles: [19_000, 5300], // TUNE, m, after which the wide and the narrow strands repeat; the widest are an eighth of it
  shares: [0.5, 0.5], // TUNE
  stretch: 4, // TUNE, how much longer they are along their fall
  /** Values of the noise between which a strand goes from its least to its most, and these two as shares of the mean. */
  edges: [-0.03, 0.24], // TUNE
  between: [0.3, 3], // TUNE
  densest: 2.27, // of all the snow, the mean of these shares: most of the light comes from there. Computed from the noise
  /**
   * How far the strands are told apart, for `uneven` too, near the mesocyclone and from the second distance on, m. Near the core it is an even veil, in which
   * no lean is seen. Estimates of a meteorologist: that up to 10 to 15 km, single bands beyond 25 km.
   */
  apart: [0.05, 1], // TUNE
  over: [11_000, 24_000], // TUNE
  speed: 3, // m/s, fall of the ice of the rain of 1 mm in the thin air at 6 km, as in src/storm/precipitation.ts
  /** m over the ground: the cells, and the two places below them where the wind is read. */
  heights: [9500, 6500, 4000], // TUNE
  /** m sideways for every m of the fall, at most, at the cells and at the last height. By wind and fall it would be 0.8 to 2 and 3 to 5. */
  leansMost: [0.75, 1.75], // TUNE
  /** The light of snow is whiter than that of rain: how much of its color it loses, and what is left is multiplied by this. */
  pale: 0.9, // TUNE
  tint: [1.02, 1.03, 1.08], // TUNE
  whitens: [6000, 14_000], // TUNE, m from the mesocyclone between which this begins: the rain at the tower keeps its color
  /** m under the smooth underside of the anvil, over which the snow comes out of its shade, and how much of the sunlight it has right under it: with all of it the tops of the strands were a light row of teeth. */
  shade: 3500, // TUNE
  lit: 0.25, // TUNE
} as const;

/**
 * A trial until the author has decided, `?snow=1`: the sunlight on that snow near sunset. The loss of `lowSun.real` ends there, for the rain and the snow
 * within 20 minutes, and the anvil never has it. So white snow became brighter than the anvil and stood before it as a pale patch. With less than this
 * the patch sinks into the anvil from the rear altogether, but from the front left the lit strands of the snow are lost.
 */
export const snowAtSunset = {
  isOn: false,
  most: 0.65, // TUNE, share of the sunlight that the snow has at most, when the sun is lower than the second of `lowSun.elevations`
  pale: 0.6, // TUNE, `rainSnow.pale` for the sunlight then: it is warm
  warms: [5, 0.5], // TUNE, degrees of the sun, between which that comes in
} as const;

/**
 * Rain that is drawn thinner before the foot of the tower, accepted by the author in motion on 2026-12-28. Seen from the rear, a band of heavy rain 2 to 4 km
 * wide stands before it, with an optical thickness of 3 to 5 for every km although `veil` is taken off, and nothing of the tower was seen under 4 to 5 km.
 * Only the drawing: the map, the radar and the drops near the camera do not change. On a day with a tornado wrapped in rain all of the rain stays.
 */
export const towerFoot = {
  /**
   * 1/m, the extinctions that the heaviest rain comes near to there, in the gaps between the shafts and in the shafts: curtains and not one veil. A
   * meteorologist estimates 1e-4 to 3e-4 and 1e-3 to 2e-3 behind a classic storm, 4e-4 to 8e-4 in the mean.
   */
  most: { gaps: 2e-4, shafts: 2e-3 }, // TUNE
  /** Shares of the rain of the map that the shafts make, see `rainShafts`, between which the first becomes the second. */
  between: [0.7, 1.7], // TUNE
  /** m from the middle of the tower toward the camera, between which this begins. Rain behind the tower stays as it is. */
  before: [-1000, 2000], // TUNE
  aside: [6000, 10_800], // TUNE, m to the side of the line from the tower to the camera, between which it ends
  heights: [6000, 9600], // TUNE, m over the ground, the same
  /** Cosines of the angle between the way to the camera and the rear end of the rain, between which it comes in: from the front and the left all rain stays. */
  fromRear: [0.1, 0.5], // TUNE
  away: [4000, 8000], // TUNE, m from the tower to the camera, the same: the curtains around the tornado stay
  /** 1/m, the extinction of the rain at the camera, between which it goes: all of the rain is there for one who drives into it, and one who is still outside sees no wall grow. */
  atCamera: [5e-5, 2.5e-4], // TUNE
} as const;

/** Shafts in the curtains. They are only drawn: the map of the rain, and with it the radar, is smooth. */
export const rainShafts = {
  tiles: [7000, 1700], // TUNE, m, after which the large and the small ones repeat; the widest are an eighth of it
  shares: [0.55, 0.45], // TUNE
  stretch: 9, // TUNE, how much longer they are along their fall
  contrast: 2.35, // TUNE, how much the rain changes with the noise, whose values are mostly between -0.4 and 0.4
  /**
   * Added to the noise. 0.037 makes its mean 0. The rest is there because gaps let through more light than shafts take away:
   * with it the curtains let through as much as the smooth rain of the map, and have about a sixth more rain than it.
   */
  balance: 0.105, // TUNE
  least: 0.12, // TUNE, share of the rain that is left between two shafts
  densest: 1.54, // of all the rain, the mean of what the noise makes of its share: most of the light comes from there. Computed from the noise
  speed: 8, // m/s, fall of a drop of 3 mm: D. Atlas et al. (1973), as in src/storm/precipitation.ts
  windHeight: 900, // TUNE, m, the wind of this height makes them lean
  leanTop: 1600, // TUNE, m, above this height they do not lean any further
} as const;

/** Rain and hail around the camera. */
export const nearRain = {
  /** Layers in front of the camera that hide what is behind them, m. The curtains begin where the last one ends. */
  layers: [0, 12, 28, 55, 100], // TUNE
  leastHidden: 0.03, // TUNE, share that they have to hide to be drawn
  least: 0.05, // TUNE, mm/h, with less rain than this around the camera nothing is drawn near it
  /** Streaks fill a box around the camera and come in again on the other side. */
  drops: {
    box: [22, 14, 22], // TUNE, m
    most: 14_000, // TUNE
    full: 90, // TUNE, mm/h, with this much rain all of them are drawn
    power: 0.6, // TUNE, how their number falls with less rain
    exposure: 1 / 45, // TUNE, s, a streak is as long as the way of a drop in this time
    width: 0.0022, // m, about the size of a large drop
    sizes: [1.2, 4], // TUNE, mm
    strength: 110, // TUNE, a streak drawn stands for many: 1 mm and larger, 50 mm/h have about 700 in a m³
    brightness: 2.6, // TUNE, a drop shows the bright sky, upside down, and is brighter than the rain behind it
  },
  hail: {
    box: [40, 20, 40], // TUNE, m
    most: 2600, // TUNE
    full: 25, // TUNE, mm, with this diameter all of them are drawn
    exposure: 1 / 500, // TUNE, s, shorter than for drops, so that the stones can be told from them
    longest: 0.2, // TUNE, a stone is smeared by at most this share of its diameter, or it looks like a rod
    sizes: [0.6, 1.4], // TUNE, of the diameter of the map
    strength: 3, // TUNE
    brightness: 3.2, // TUNE
    lumps: 0.24, // TUNE, how far the surface goes in and out, as a share of the radius
    shade: 0.5, // TUNE, how much darker the lower side is than the upper one
    turns: [0.7, 3], // TUNE, times a second that a stone turns around its axis
  },
  leastPixels: 1.1, // TUNE, a thinner streak gets this width and is paler
  jumpTime: 5, // TUNE, s of the storm between two frames after which the drops begin anew
} as const;

/** Light of a flash of lightning. */
export const lightningDrawing = {
  /**
   * klm at the brightest moment, of the light in the cloud and of the channel below it. First strokes have a peak of about
   * 2.3e9 W in the visible and near infrared: C. Guo and E. P. Krider (1982), J. Geophys. Res. 87, 8913 (abstract), but only for
   * about 0.1 ms. A picture of 1/60 s would get about 1e6 klm of it. By day nothing of that could be seen, so it is more here.
   */
  power: { inCloud: 1.6e8, below: 5e7 }, // TUNE
  /** m, light that has been scattered again and again fades over this distance in the cloud, because the cloud lets it out. */
  reach: 3500, // TUNE
  /** m, closer to the light it does not get brighter: a channel is long and has branches. In the cloud and in the open air. */
  spread: { inCloud: 2000, open: 350 }, // TUNE
  /**
   * Rain between a flash and the eye. Drops scatter light mostly forward, so this rain shines, and a tornado in front of it is a dark
   * outline. `asymmetry` is less than the 0.88 of single drops, because the light is scattered several times.
   */
  curtain: { strength: 150, asymmetry: 0.6, reach: 1100 }, // TUNE, `strength` in units of light spread evenly; `reach` in m, the rain takes the light
  throughBase: 0.12, // TUNE, share of the light in the cloud that comes out below
  /**
   * The light in the cloud goes on into the rain and the snow that fall out of it, because drops scatter it and hardly take any. It spreads there as in
   * the cloud, but is weaker: `spread` in m as above, which also keeps this light below that of the surface of the cloud, see `glowLimit`. Farther
   * down the cloud fills less of the sky of a drop: a share of `low` is left below the lower one of the `heights`, m, and all above the higher one.
   * `strength`: with all of it the shafts and the edge of the cloud at the tornado were washed out.
   */
  inRain: { strength: 0.6, spread: 3800, low: 0.4, heights: [1500, 6000] }, // TUNE
  /**
   * How much less of that light a dense strand sends out before a flash behind it. It is added to what the rays do anyway, because rain hides the
   * glowing cloud behind it. Accepted by the author in motion on 2026-12-28. It fades out downward between the `heights`, m, and beside the flash.
   * `most`: a density farther from the mean than this counts as this. Behind a flash nothing is added: such rain is so thick that no strand is seen in it.
   */
  strands: { behind: 1, most: 0.6, heights: [3800, 4800] }, // TUNE
  color: [0.86, 0.95, 1.25], // TUNE, bluish white
  /**
   * The highest light in the cloud, right at the flash, in units of the light that the exposure shows as white. The surface that
   * is seen from below is 3 km and more away from it and gets up to a third of that. See `flashLight.ripple`.
   */
  glowLimit: 0.8, // TUNE
  /**
   * With a high sun the picture has more contrast (`noon` in mood.ts), and the ripple of a flash was 10.15% of white. This share of `glowLimit`
   * is left there, from the second height of the sun in degrees on: 9.9%.
   */
  glowAtNoon: { share: 0.95, sun: [28, 45] }, // TUNE
  /** The bright line itself. Pixels are those of a picture with 1080 rows. */
  channel: {
    /**
     * In units of the light that the exposure shows as white. A real channel is far brighter than any exposure can show, by day
     * and at night, so it is always white, and the glare around it has always the same size.
     */
    brightness: 6, // TUNE
    excess: 80, // TUNE, how many times brighter it really is: rain has to hide all of this before the line gets paler
    width: 2.6, // TUNE, m, with its glare
    pixels: 1.5, // TUNE, half the least width on the screen, where the light has fallen to nothing
    paling: 0.4, // TUNE, power with which the part of that width that is really covered dims it
    /** Pixels, but at least so many times half its width, and shares of the brightness: near the line and farther away. */
    glare: { radius: 26, widths: 6, near: 0.3, shares: [0.03, 0.013] }, // TUNE, `near` is a share of the radius
    glaring: 0.35, // TUNE, a line with less than this strength has no glare
  },
  /** How the cloud covers it. */
  cover: {
    steps: 24, // TUNE, on the way to the camera
    softness: 160, // TUNE, m along the channel, over which it fades into the cloud
    visible: 500, // TUNE, m, a part of the main channel that is much shorter than this is not drawn
    moved: 5, // TUNE, m of the camera until it is looked at again
  },
  most: 3, // flashes whose light is added at the same time, and new ones in a second of real time
} as const;
