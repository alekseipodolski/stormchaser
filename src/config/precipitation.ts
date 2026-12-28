// Rain and hail, docs/SPEC.md section 5, "Precipitation". A pair is the lowest and the highest value.

/** The map in coordinates of the storm: the mesocyclone is at [0, 0]. It covers the picture of the reference. */
export const precipitationMap = {
  cells: 128, // docs/SPEC.md, in each horizontal direction
  levels: 16, // docs/SPEC.md
  spacing: 600, // TUNE, m, between the cells
  levelSpacing: 750, // TUNE, m; the lowest level is the ground
  west: -23_000, // TUNE, m, the first cell to the east
  south: -28_000, // TUNE, m, the first cell to the north
  margin: 3000, // TUNE, m, over which the precipitation fades out toward the edges
  interval: 60, // TUNE, s, between two maps
} as const;

/** How the map is computed. More particles give less noise and cost more. */
export const tracing = {
  rainParticles: 9000, // TUNE
  hailParticles: 600, // TUNE
  hookParticles: 1200, // TUNE
  particlesPerPart: 50, // TUNE
  stepLength: 600, // TUNE, m, path of a particle in one step
  longestStep: 60, // TUNE, s
  mostSteps: 300, // TUNE, then the particle is given up; it hangs in the updraft
  smoothing: 1.3, // TUNE, cells, standard deviation
} as const;

/** How fast particles fall and how the storm carries them. From reference/precip_reference.py. */
export const particles = {
  meltingHeight: 4000, // TUNE, m, ice above it, rain below
  meltingDepth: 800, // TUNE, m
  updraft: 40, // TUNE, m/s, at the center in the middle of the storm
  updraftRadius: 2200, // TUNE, m
  top: 12_000, // TUNE, m, no particle rises higher
  outflow: 18, // TUNE, m/s, away from the center at the top of the storm
  outflowRadius: 4000, // TUNE, m, where it is fastest
  outflowHeight: 10_000, // TUNE, m
  outflowDepth: 1800, // TUNE, m
} as const;

/**
 * Where particles start, m. `ahead` is toward the side from which the storm draws its low-level air, `left` is to the
 * left of it, both from the center of the mesocyclone to the center of the source.
 */
export const sources = {
  rain: {
    ahead: 1500, left: 6500, // TUNE
    radius: 4500, // TUNE
    height: [4500, 11_000], // docs/SPEC.md
    diameter: [0.5, 6], // TUNE, mm
    meanDiameter: 0.9, // TUNE, mm, scale of the size distribution
    amount: 3.6e6, // TUNE, kg/s
  },
  hail: {
    ahead: 1500, left: 6500, // TUNE
    radius: 2500, // TUNE
    height: [4500, 11_000], // docs/SPEC.md
    diameter: [5, 45], // TUNE, mm
    amount: 2e5, // TUNE, kg/s
  },
  hook: {
    ahead: -2500, left: 1200, // TUNE
    radius: 1000, // TUNE
    height: [2000, 4000], // docs/SPEC.md
    diameter: [1.5, 3.5], // TUNE, mm
    amount: 5.5e5, // TUNE, kg/s, with rfd = 1
  },
} as const;

/**
 * The hook and the dry zone under the updraft on a day when the tornado is wrapped in rain (an HP supercell): more rain, thrown closer around
 * the mesocyclone, and a smaller dry zone that lies farther toward the inflow. The bands
 * below hide the tornado and in their gaps it keeps nearly its whole contrast, which the author asked for on 2026-12-26.
 */
export const wrappedHook = { ...sources.hook, ahead: -1200, left: 1200, radius: 2000, amount: 8e5 } as const; // TUNE
export const wrappedWeakEcho = { radius: 1300, ahead: 1500, edge: 900 } as const; // TUNE, m

/** Bands of rain that go around the mesocyclone on such a day, hide the tornado for a while and open again. See src/storm/rain-bands.ts. */
export const rainBands = {
  turn: 0.014, // TUNE, rad/s: the widest arm passes every 7.5 minutes. Air 1.5 km from the center at 20 m/s turns as fast
  inner: [400, 1100], // TUNE, m from the center, over which they begin
  outer: [2600, 4000], // TUNE, m, over which they end
  winding: 1.3, // TUNE, how far they turn from one distance to another 2.7 times as large, radians
  arms: [0.6, 0.3, 0.1], // TUNE, shares of one, two and three arms. Mostly one, so that the gap is wide and the tornado keeps its contrast there
  contrast: 4, // TUNE, natural logarithm of how much more it rains in the middle of a band than on the map
  balance: -2.4, // TUNE, the same added everywhere in the bands
} as const;

/** The updraft lets nothing fall here. */
export const weakEcho = {
  radius: 2500, // docs/SPEC.md, m
  ahead: 1000, // TUNE, m, from the center of the mesocyclone toward the inflow
  edge: 1000, // TUNE, m, over which the precipitation returns outside the radius
  top: 8000, // TUNE, m, closed up to here
  fade: 3000, // TUNE, m, above it, over which the precipitation returns
} as const;

export const precipitationAmount = {
  fullMesoSpeed: 10, // TUNE, m/s, `mesoV` from which the storm has its full precipitation
  inflowDepth: 2000, // TUNE, m, layer that defines the direction of the inflow
  minInflow: 1, // TUNE, m/s; with a weaker inflow the sources move to the center, because it has no direction
  hailFlux: 1, // TUNE, mm/h, ice falling where the hail reaches 63% of its diameter; less gives less, down to 0
} as const;

export const reflectivity = {
  rainCap: 53, // dBZ, source in src/storm/reflectivity.ts
  hailConcentration: 200, // TUNE, the factor A there for sizes in mm; 50 to 800 in the source
  hailSlope: 7, // TUNE, L Dmax there; at least 7 in most storms
  hailCap: 70, // TUNE, dBZ
  noEcho: -32, // dBZ, where there is nothing
} as const;
