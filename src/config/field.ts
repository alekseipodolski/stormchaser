// Values of the ground and the grass, docs/SPEC.md section 10, "Ground and grass".

const mile = 1609.344; // m, the international mile

export const land = {
  seed: 32, // TUNE, chosen so that the scene starts in wheat with other crops next to it. Not the seed of the run: the land stays the same from storm to storm
  section: mile, // m, distance between the section lines, on which most roads of central Kansas run
  cells: 4, // cells of the field map along a section: the smallest field is a sixteenth of a section, 402 m
  sections: 128, // TUNE, sections along the field map before it repeats, 206 km
  origin: [-560, -330], // TUNE, east, north, m, of a section corner, so that the start of the scene is inside a field
  radius: 100_000, // TUNE, m, how far from the camera the ground is drawn
} as const;

/**
 * What grows or lies on a field in May. `share`: relative number of fields. `colors`: a field has a color between the two.
 * `cover`: part of the soil hidden by plants. `height`: m. `rows`: 1 if the plants stand in rows with soil in between.
 * `bendSpeed`: wind at which a plant leans by half of the largest angle, m/s.
 */
export const crops = {
  wheat: { share: 45, colors: [0x4c6535, 0x7f8249], cover: 1, height: 0.8, rows: 0, bendSpeed: 12 }, // TUNE
  pasture: { share: 20, colors: [0x59663a, 0x77754a], cover: 0.95, height: 0.35, rows: 0, bendSpeed: 9 }, // TUNE
  soil: { share: 14, colors: [0x6b5846, 0x6b5846], cover: 0, height: 0, rows: 0, bendSpeed: 20 }, // TUNE
  corn: { share: 9, colors: [0x486f35, 0x587c3f], cover: 0.35, height: 0.25, rows: 1, bendSpeed: 16 }, // TUNE
  stubble: { share: 7, colors: [0x9c8d68, 0x857a5a], cover: 0.8, height: 0.15, rows: 0, bendSpeed: 24 }, // TUNE
  alfalfa: { share: 5, colors: [0x3f6631, 0x4c7238], cover: 1, height: 0.45, rows: 0, bendSpeed: 12 }, // TUNE
} as const;

/** How a section is divided into fields. The shares are relative. */
export const division = {
  pastureSection: 0.14, // TUNE, chance that a whole section is one pasture
  quarters: { whole: 58, pivot: 14, halves: 22, sixteenths: 6 }, // TUNE, shares of the ways to use a quarter of a section
  pivotRadius: 0.97, // TUNE, radius of a circle watered by a pivot, as a share of half a quarter
} as const;

export const surface = {
  soil: [0x7a6450, 0x4d3f32], // TUNE, dry and moist
  verge: 0x6b7442, // TUNE, grass along the section lines
  vergeWidth: 20, // TUNE, m, close to the usual 66 feet of a rural right of way
  track: 0x9a8c72, // TUNE, only a hint of the roads of stage 3
  trackWidth: 6, // TUNE, m
  trackStrength: 0.55, // TUNE, 0..1
  rowSpacing: 0.762, // m, 30 inches, the common row width of corn in the USA
  tramlineSpacing: 30, // TUNE, m, between the wheel tracks of a sprayer
  tramlineWidth: 0.6, // TUNE, m
  tramlineStrength: 0.35, // TUNE, 0..1
  /** From the largest to the smallest. They never repeat, but cost more than the detail. */
  patches: [ // TUNE, m, share of the brightness
    { size: 610, strength: 0.16 }, { size: 170, strength: 0.13 }, { size: 47, strength: 0.1 }, { size: 11, strength: 0.08 },
  ],
  streaks: { length: 900, width: 70, strength: 0.16 }, // TUNE, m, m, share: strips left by machines
  /** Squares that repeat. Each fades before enough of them are in the picture to show it. */
  detail: [ // TUNE, m, rad, share of the brightness
    { size: 2.3, turn: 0.4, strength: 0.5 }, { size: 17, turn: 1.1, strength: 0.4 }, { size: 71, turn: 2.2, strength: 0.3 },
  ],
  detailFade: [0.004, 0.012], // TUNE, size of a pixel in squares where a square begins to fade and where it is gone
  noiseSize: 512, // px of the detail texture
  anisotropy: 16,
} as const;

/** How plants reflect light. The same for the blades and for the ground that stands in for them farther away. */
export const canopy = {
  opposition: 0.22, // TUNE, brighter with the sun behind the viewer, darker toward it, because shadows get visible
  glow: 0.35, // TUNE, light that shines through the blades toward a viewer who looks at the sun
  sheen: 1, // TUNE, sky and sun reflected by the sides of leaning blades: this makes the gusts visible
  sheenSharpness: 6, // TUNE, exponent
  /** Ears stand upright, so a low sun shines on them from the side with all its strength. Shares of its light: everywhere, and more against it. */
  ears: { lit: 0.06, glow: 0.7 }, // TUNE, the second is for the light that shines through the awns
  rootShade: 0.32, // TUNE, brightness at the foot of a blade relative to its tip
} as const;

export const bend = {
  maxAngle: 1.5, // TUNE, rad from the vertical at the tip, just above the horizontal
  rootShare: 0.68, // TUNE, angle at the foot in the strongest wind as a share of the angle at the tip
  droop: [0.15, 0.7], // TUNE, rad, how far the tip hangs over without wind
  flutter: 0.16, // TUNE, rad, the largest swing of a blade around its position in the wind
  flutterRate: [5, 9], // TUNE, rad/s
} as const;

/** Task 2.8 makes the quality levels from `density` and `distance`. */
export const grass = {
  density: 1, // TUNE, factor for the number of blades per square meter
  distance: 1, // TUNE, factor for the distances up to which blades are drawn
  tileBlades: 16, // blades along a tile, the unit that is skipped outside the picture
  /**
   * Independent sets of blades that lie over one another: the denser a set, the closer it ends. `spacing` between blades,
   * m; `radius` where the last blade ends, m; `segments` along a blade; `width` of a blade, m.
   */
  layers: [
    { spacing: 0.085, radius: 18, segments: 4, width: 0.009 }, // TUNE
    { spacing: 0.2, radius: 50, segments: 3, width: 0.014 }, // TUNE
    { spacing: 0.75, radius: 220, segments: 2, width: 0.03 }, // TUNE
  ],
  blend: [3, 35], // TUNE, m, over this distance the blades lose what tells them apart and get the color of the ground
  fadeStart: 0.25, // TUNE, share of the radius from which blades of a layer begin to end, each at its own distance
  shrink: 0.7, // TUNE, share of its own distance from which a blade gets shorter
  minPixels: 1.3, // TUNE, blades are never narrower, because a line thinner than a pixel flickers
  heightSpread: 0.35, // TUNE, blades are up to this share taller or shorter
  colorSpread: 0.16, // TUNE, blades are up to this share brighter or darker
  normalSpread: 0.5, // TUNE, how much the brightness of a blade depends on how it is turned to the sun
  /** Wheat: this share of the blades are stalks with an ear, the others are leaves, which end below the ears at this share of the height. */
  ears: { share: 0.6, leaves: 0.8, tint: [1.5, 1.3, 0.85], width: 1.05, stalk: 0.35 }, // TUNE; `tint` relative to the leaves; widths in that of a blade
  /** Where the corners of a stalk are along its length, for the layers with that many segments: the ear with its awns is at its end. */
  earCorners: { 4: [0, 0.48, 0.82, 0.91], 3: [0, 0.8, 0.9], 2: [0, 0.86] }, // TUNE
} as const;

/** The wind is computed on a square grid around the camera once per frame and read from there by the blades and the ground. */
export const windMap = {
  size: 256, // TUNE, cells along a side
  cells: [4, 16, 64], // TUNE, m, size of a cell in each level; the coarsest level reaches 8 km
  height: 1, // TUNE, m above the ground, about the top of the wheat
} as const;

/** The wind of `?wind=`, the same everywhere, for tests and pictures. */
export const evenWind = {
  heading: 20 * Math.PI / 180, // TUNE, where it blows to, clockwise from north
  gusts: [{ size: 95, share: 0.35 }, { size: 27, share: 0.25 }], // TUNE, m, share of the speed
} as const;

/** The distance grid of the debug options. */
export const grid = {
  color: 0xd8d6b0, // TUNE
  lines: [
    { spacing: 1, width: 0.01 }, // TUNE, m
    { spacing: 10, width: 0.1 }, // TUNE, m
    { spacing: 100, width: 1 }, // TUNE, m
    { spacing: 1000, width: 10 }, // TUNE, m
  ],
} as const;
