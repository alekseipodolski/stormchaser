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
  parts: 20, // TUNE, frames until every cell is computed again; `cells[2]` is a multiple of it
  sunSteps: 20, // TUNE
  skySteps: 7, // TUNE
  groundSteps: 4, // TUNE
  sideSteps: 4, // TUNE
  sideElevation: 3, // TUNE, degrees, of the way to the strip of open sky under the base, see also `lowSun`
} as const;

/**
 * An artistic light, agreed with Aleksei on 2026-12-25: when the sun is low, more of its light comes in under the storm from its
 * side than the cloud would let through. Its strength and color are in mood.ts. It has the direction of the sun, and the cloud still throws shadows in it.
 */
export const lowSun = {
  /** Degrees above the horizon: it begins with the first, is complete from the second to the third and ends with the last. */
  elevations: [-1, 3, 27, 45], // TUNE
  /**
   * After sunset the sky over the sun stays the brightest part of the horizon: at -0.5 degrees it is 3.6 times as bright as the other side, at -3.5
   * degrees as well. So below the height `holds` the open side stays where it is there, and only between the two of `leaves` it turns to the inflow.
   */
  sunset: { holds: 2, leaves: [-5, -9] }, // TUNE, degrees of the sun
  /**
   * Share of the real sunlight that is left on the underside of the storm when the sun is low. Near sunset all of it would come in
   * flat under the base and make it as orange as the sky, so nothing would be in the shadow.
   */
  real: 0.2, // TUNE
  /**
   * A trial until the author has decided, `?wall=1`: the same share on the upright wall of the tower above the base, which the low sun really reaches. With
   * that of the underside the foot of the tower was dark with a hard edge under the lit part. `upright`: cosine of the angle between the surface and the
   * vertical at which it is no wall any more. `beside`: m outside of the tower between which it ends, `above`: m above the base between which it begins. `elevations`: degrees of the sun between which it
   * begins, so the dusk stays as it is.
   */
  wall: { isOn: false, real: 0.38, upright: 0.35, beside: [500, 2000], above: [0, 300], elevations: [0, 5] }, // TUNE
  /** The same for the rain up there, between these shares of the height of the base. Below it glows more. */
  rainFrom: [0.2, 1.2], // TUNE
  /** Share of that loss which the rain near the ground has too, or it would be as bright as the sky and no shafts would be seen. */
  rainBelow: 0.75, // TUNE
  relief: 0.3, // TUNE, how much the lumps of the base turn their surface to it and away, 1 would be their real slope
  around: [-0.5, 1.2], // TUNE, slopes toward the light where it begins and where it is complete
  /** Shares of the light from the horizon that the hollows of the base and the lips between them get, and how far, in lumps, these hang out. */
  lips: { hollow: 0.62, lip: 1.45, from: [-0.3, 0.6] }, // TUNE
  /** Share of this difference that the soft bands between the tiers and the grooves have. With all of it they would be rays from one point. */
  lipsBetween: 0.1, // TUNE
  /** How steeply a ray goes up, m for every m of it, between which the grooves get this difference too. Seen flat they are streaks. */
  groovesSeen: [0.14, 0.3], // TUNE
  /** Walls get it from this far below the base, m, and undersides from this slope, 0..1. Walls above get this share of the strip of sky. */
  wallEdge: 150, // TUNE
  stripOnWalls: 0.4, // TUNE
  facesDown: 0.35, // TUNE
  onField: 1, // TUNE, share of it that plants and soil get
  stripOnField: [0.35, 0.9], // TUNE, share of the light of the strip of sky at the horizon that plants get, where nothing of the way to it is open and all of it
  /**
   * Share of the light of that strip which the field under the storm gets where a small cloud hides the sun. Without it such a shadow kept 0.3 of
   * the light at 20:00, by calculation, and far away it was a black line along the horizon. With it the shadow keeps 0.7. On open land it is 0.6,
   * which 0.35 would give here too, but then a thin dark line is left.
   */
  besideSmall: 0.5, // TUNE
  /** Shares of the light of the sky between which a field without sunlight goes from the shadow of the storm to open land. */
  fieldShadow: [0.45, 0.95], // TUNE
  edgeOnField: [0.1, 0.6], // TUNE, open share of the way to it between which the field gets from shadow to light
  inRain: 0.1, // TUNE, share of it that rain gets, on top of the real sunlight
  /** Degrees, how steeply it comes in. It decides how far it reaches under the base: 1 km / tan(8°) = 7 km. */
  slant: 8, // TUNE
  shadeTop: [2500, 8000], // TUNE, m, heights between which the cloud loses it: from afar the anvil stays white and blue
  openSky: 0.65, // TUNE, share of the light of the sky from which nothing has the color of the shadow, see mood.ts
  /** The light of the sky on the field under the storm is at least this share of that outside, or its shadows would be black. */
  leastOnField: 0.05, // TUNE
  /**
   * There plants also take this color, which has a brightness of 1, by a share: green grass in the blue light of the shadow would be emerald.
   */
  straw: { color: [1.3, 0.97, 0.42], share: 0.7 }, // TUNE
} as const;

/**
 * Thin ice around the anvil, only drawn. Without it the anvil ends within 0.6 km, by its optical thickness from 0.3 to 5, and looks like a rock before
 * the sky. Real ones have a translucent rim of fibers, for example https://www.spotterguides.us/advanced/advanced05.htm, Carnegie, Oklahoma.
 */
export const anvilVeil = {
  extinction: 5e-4, // TUNE, 1/m, at the surface of the large shape
  // TUNE, m from the surface where the fibers are longest, toward the wind and downwind. The side of the cloud is so flat that this is up to 2.2 times as
  // far seen from above. The box of the cloud ends 2.7 km outside.
  reach: [650, 1300],
  parts: [0.45, 1.25], // TUNE, times that, in parts of the rim some km long
  // TUNE, m under the top of the anvil, over which it ends downward. Lower down it was a bright wedge behind the dark underside.
  heights: [500, 2400],
  above: 500, // TUNE, m over the top, where it ends
  beforeBox: 1500, // TUNE, m before the sides of the box of the cloud, over which it ends
  within: 2000, // TUNE, m inside the rim of the anvil, where it ends: under the anvil it would hide the mammatus
  /**
   * Of the noise: its tiles, m, whose strands are an eighth as wide, and how many times longer they are along the wind. Together these are parts of
   * `cloudDetail.areas.tile`. `upwind`: how much of the strands the rim toward the wind has, where they would stand out like flames.
   */
  fibers: { tiles: [6400, 3200], longer: [8, 4], bent: 0.25, fine: 0.4, contrast: 1.4, least: 0.4, between: 0.35, upwind: 0.35 }, // TUNE
  /** m from the middle of the storm to the eye, between which it begins. From below the far rim shone through gaps in the cloud as white spots. */
  seenFrom: [5000, 10_000], // TUNE
  cosine: 0.3, // TUNE, as if it were a surface with this cosine to the sun, so that it has the light of the cloud next to it
  toSun: 0.15, // TUNE, share of the glow toward the sun, or it would be a bright line there
} as const;

export const cloudDrawing = {
  /**
   * Toward the sun a thin rim of cloud shines. From afar the rim of the anvil and that of the base are so narrow that they would
   * be bright scratches. Between these distances, m, their sunlight goes down to `share`. `spread`: from where the cloud
   * counts as anvil. `toSun`: cosines of the angle to the sun. `eye`: m from the mesocyclone, up to where one
   * is under the storm, and from where one sees the whole anvil and its bright rim is wide. The rims of the tower keep it all.
   */
  farRims: { distance: [3500, 7000], spread: [0.3, 0.6], toSun: [0.6, 0.85], eye: [8000, 14_000], share: 0 }, // TUNE
  /**
   * A ray for a square of this many pixels along each side, another pixel of it in every frame: on a usual screen and on one with
   * `denseFrom` pixels or more for each of the page along a side (Retina), where the pixels are half as large. 3 or powers of 2.
   * On a usual screen 2 looks nearly the same as 3 and takes 2.1 to 2.5 ms longer near a tornado.
   */
  scale: { usual: 3, dense: 4 }, // TUNE
  denseFrom: 1.5, // TUNE
  /** If there are at most `most` rays, they are followed in mixed order, in blocks of `block` along a side, see src/render/ray-blocks.ts. */
  mixedBlocks: { block: 8, most: 150_000 }, // TUNE
  steps: 224, // TUNE, the most steps of a ray. The mean is 31 to 62, by the view, about as with 128 before the longer steps `alongside` the cloud
  // A ray along the surface of the cloud would need more, and without them it would show the sky behind. So
  // after `patience` steps the shortest step grows by (steps since then / `haste`)² times its length.
  patience: 70, // TUNE
  /**
   * Rays under the base in the distance took most of the time near a tornado. For them it begins after this many steps, but only the steps
   * count that are farther away than between these distances, m, and not in the anvil. Close by its scraps would lose their edges, and the
   * rim of the anvil would be grainy.
   */
  farPatience: 30, // TUNE
  farFrom: [2000, 4000], // TUNE
  haste: 40, // TUNE; with 12 the steps got so long that rays ended at random depths behind the far rim of the storm, which was seen as trembling grain
  leastStep: 18, // TUNE, m
  stepAngle: 0.0025, // TUNE, m of the shortest step for every m of the distance
  // A step in front of the surface as a share of the distance to it, which the lumps make inexact. It changes with every frame, or the
  // ends of the steps would be seen as thin lines on the relief. Another one for every ray would do that too, but takes 1 to 3 ms.
  surfaceShare: [0.42, 0.7], // TUNE
  /**
   * A ray that flies along the cloud hardly comes nearer to it. Then its next step may be up to `longer` times as long as the distance to the cloud, by how
   * much nearer the last step came. With 2.5 rays jumped into the side of the tower. Only in clear air farther from the eye than `from`, m.
   */
  alongside: { from: 4000, longer: 1.6 }, // TUNE
  /**
   * A step sometimes ends far behind the surface, in a whole patch of rays at once, which trembled from frame to frame. A ray that comes to its first
   * cloud farther from the eye than `from`, m, and there is deeper than the edge of the cloud, goes back to where the surface is on the straight line
   * between the depths of the last two places, up to so many `times`. `rested`: share of the lengthening of the steps, see `patience`, that it keeps.
   */
  goBack: { from: 4000, times: 6, rested: 0.5 }, // TUNE
  /**
   * Close to a low sun the outline of the far cloud was ragged before the bright sky. Between these cosines of the angle to the sun and m from the eye the
   * lumps get flatter, down to `lumps` of them, and the edge as many times softer as `edge` says.
   */
  towardSun: { cosines: [0.9, 0.97], from: [8000, 16_000], lumps: 0.3, edge: 3 }, // TUNE
  softest: 0.009, // TUNE, m of the edge of the cloud for every m of the distance, about three rays: a narrower one is met by some frames and missed by others
  depthPerStep: 0.6, // TUNE, optical thickness
  deeper: 1, // TUNE, the longest step inside, as a share of the way to the surface; with 2 the rim of the anvil is grainy
  sunSteps: [30, 110, 300], // TUNE, m toward the sun, where the density close to a point of the cloud is read
  deepShadow: [50, 20], // TUNE, optical thickness of the cloud toward the sun from which these are not read; and on the underside, which a low sun hardly reaches
  uneven: 8000, // TUNE, m, up to which the shortest steps have random lengths, or their ends are seen as lines on the relief
  crevice: 0.35, // TUNE, share of the light of the sky and the ground that reaches the deepest creases of the surface
  /**
   * In a hollow between the lumps, inside the large shape: the outside is looked for this many times as far before the place as it is deep, and the light
   * of the grid is read `outward` m farther out for every m that it is deeper than `from`, m.
   */
  hollows: { before: 1.5, from: 250, outward: 2 }, // TUNE
  creaseContrast: 1.2, // TUNE, 0.5 would keep that share for the lowest value of the noise, which hardly ever occurs
  /**
   * The strip of sky at the horizon that is open under the base on the side without rain. It comes from the side, so it shows the
   * relief of the base. The grid of the light keeps how much of it arrives.
   */
  horizon: 5, // TUNE, degrees, its height as a light
  horizonBack: 0.15, // TUNE, share of it on a surface that faces the other way
  fineRelief: 0.4, // TUNE, share of the slope of the two finest lumps that it sees, or it would show them as grains
  /**
   * How many of the two smallest sizes of the lumps the rays from the eye see, on the underside, the wall cloud and the tail. The author chose 1 on
   * 2026-12-27: without the scraps that only the picture has (`cloudDetail.finestTile`, `tailCloud.finest`). 2 draws these too, 0 is also without those of
   * `cloudDetail.baseTile` and the small ones of the tail. The shape of the CPU, the light and the lightning keep theirs.
   */
  smallSizes: 1 as 0 | 1 | 2, // TUNE
  horizonDepth: 1200, // TUNE, m above the base, over which it ends: higher up the light of the whole sky contains it
  /**
   * Thin vapor close to the walls of the cloud, only drawn, and only before the open sky. It closes gaps of some 100 m between two
   * parts of the storm, where a hard piece of blue sky would shine through. 1/m at the surface and m to its end; m above the base
   * where it begins and ends; and only where the cloud leaves no more than such a share of the light of the sky. A gap has cloud on both
   * sides: `beside`, m to the left and to the right, the farther one of the two surfaces is at most `open` away, m. This and its light are
   * found after the steps, and only for a ray that is not hidden: for up to four parts of its way, each with `part` m of the densest
   * vapor, or beginning after `gap` m without any.
   */
  /** `around`: m from the middle of the storm, between which it ends. At the far end of the low body, under the anvil, it was a strip like an eggshell. */
  vapor: { around: [8000, 12_000], extinction: 8e-3, reach: 200, from: [300, 900], to: [3000, 5000], sky: [0.25, 0.5], beside: 700, open: [350, 600], part: 120, gap: 300 }, // TUNE
  beforeVortex: [60, 250], // TUNE, m, how much nearer than the funnel the cloud has to be to hide it
  apart: 1000, // TUNE, m of clear air between two parts of the cloud, from which the rain between them is drawn between them
  sameEdge: 3000, // TUNE, m between two thin parts, up to which they count as one before a third part; from 4000 on the second one can be the side of the tower
  /**
   * On the folds of the rear, see `rearFolds`: by how much farther toward the sun the density is read, the share of the light that passes a fold,
   * the cosines between the large shape and the sun over which this begins, and `crevice` there: thick ice sends light into its hollows, and with less
   * of it they were dark pits like craters. A fold 300 m deep has a shadow of 1 km when the sun is 7 degrees high.
   */
  folds: { farther: 2.5, passed: 0.35, facing: [-0.3, 0.1], crevice: 0.5 }, // TUNE
  slopeStep: 1, // index of the one of them that also tells how the surface is turned to the sun
  lastLight: 0.15, // TUNE, the light is computed while more than this share of it would pass
  opaque: 0.01, // TUNE, a ray ends when less than this share of the light would pass
  hazeSteps: 8, // TUNE, places along a ray where the shadow on the haze is read
  /**
   * Share of the light that comes to the air from all sides, not from the sun, which is left near the ground where the storm hides the whole
   * upper sky. `open` of the grid does not know the ground and the strip of sky at the horizon. Summed over all directions it is 0.16 to 0.2 at
   * 200 m and nothing at the base of the storm, so it ends between the heights `below`, m. Near the camera it is left out, to keep the storm dark
   * against the sky: it begins between the distances `far`, m.
   */
  airLit: { share: 0.2, below: [300, 1800], far: [8000, 30_000] }, // TUNE
  /**
   * Under the anvil the air also misses the light that the sky and lit air around it would send. The grid only knows the sun and the open sky, so this is the
   * share of its light that is left where less than the first of `open` of the sky is open; from the second on it has all. Without it the low sun, which
   * comes in under the anvil, made a white wall of the air behind the tornado. Before the storm it is the first of `shares`, behind it the second, and it
   * changes between the distances `far`, m.
   */
  underAnvil: { shares: [0.3, 0.02], far: [3000, 11_000], open: [0.35, 0.95] }, // TUNE
  /**
   * What the way of a low sun to the side of the storm goes through besides the haze of the day, which is the same everywhere: the small clouds of the field
   * and the more humid air that flows in. Optical thickness straight up from the base, and m over which it falls to a third. It counts by 1 / sine of the
   * height of the sun. The strength was chosen by look, for a low body darker than the neck in the evening: the clouds alone, which cover 0.12 of the sky and
   * are 500 m thick, would be about 0.08. So it is only there with a low sun, all of it below the first of `sun`, degrees, and none above the second.
   * With all of it the side of the low cloud over the rain was too gray. So this air is thinner by `share` between the heights `from` and `to` over the
   * base, m. That leaves the lower edge dark and the tower as it was, and the top of that cloud gets no bright rim seen from the side.
   */
  lowAir: { thickness: 0.5, height: 2500, sun: [12, 25], thinner: { share: 0.4, from: [100, 700], to: [900, 2000] } }, // TUNE
  /**
   * What this air takes from the sun it sends on from all sides. So where it takes all of it, heads and hollows get the same share of the light of the sky.
   * With all of `crevice` the heads there, which had lost the warm sun, were pale blue bubbles.
   */
  lowEven: 0.7, // TUNE
  /**
   * Thin ice that falls out of the right side of the anvil, seen along the forward flank, only in the light of a low sun. Without it the sun, which
   * shines in under the overhang, turned the air before a viewer below the anvil into a white wall. By look: the storm has no rain there. 1/m next to
   * the anvil, alone a view of some 16 km; m below it over which it falls to a third; m to the right of the rain and m above the ground between which it
   * begins; and as in `lowAir` the heights of the sun, degrees, between which it ends.
   */
  ice: { extinction: 2.5e-4, below: 2500, beside: [3000, 8000], heights: [3000, 6000], sun: [12, 25] }, // TUNE
  hazeReach: 60_000, // TUNE, m, farther away the shadow on the haze is not computed
  /**
   * A trial: tiles of `tile` rays along a side in which every ray ends farther from the eye than `from`, m, get new rays only in every other frame. Not
   * the tornado, not while the view moves by more than `motion` pixels in a frame or lightning is lit, and not for `rest` frames after that. Nearer to
   * the mesocyclone than `away`, m, hardly a tile is calm, and choosing them would cost more than it saves.
   */
  calm: { isOn: true, tile: 32, from: 8000, motion: 0.25, rest: 32, away: 10_000 }, // TUNE
  /** The picture is put together from several frames. */
  newest: 0.3, // TUNE, share of the newest frame in a pixel that has a ray of its own in it
  /**
   * The same where rain takes `muchRain` of the light or more. A ray goes through it in a few long steps, and in front of a bright sky
   * the differences between the rays would be seen as a grid of dots. Rain has no sharp edges that could be smeared.
   */
  newestInRain: 0.1, // TUNE
  muchRain: 0.2, // TUNE
  /** Rays that end at the ground this close to the horizon, in pixels, are changed to the distance of their pixel. */
  horizonRows: 16, // TUNE
  horizonHeight: 500, // TUNE, m, for a camera below this height, where there is no cloud under the horizon
  spread: 1.25, // TUNE, standard deviations around the new pixels in which the old picture is believed
  jumpTime: 20, // TUNE, s of the storm between two frames after which the old picture is dropped
  jumpDistance: 1000, // TUNE, m, the same for the way of the camera
} as const;
