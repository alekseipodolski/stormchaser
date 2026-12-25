// The wind of the storm, docs/SPEC.md section 5, "Wind relative to the ground". A pair is the lowest and the highest value.

/** The ground slows every wind but that of the tornado. */
export const friction = {
  height: 50, // m, docs/SPEC.md: no effect from here up
  roughness: 0.05, // m, docs/SPEC.md
} as const;

/** Air flowing toward the mesocyclone. */
export const inflow = {
  speed: 12, // TUNE, m/s, under a full-grown mesocyclone
  radius: 5000, // TUNE, m, where it is fastest
  top: 1500, // TUNE, m, height where it ends
  fullMesoSpeed: 20, // TUNE, m/s, `mesoV` from which the inflow has its full speed; below this it is weaker in proportion
} as const;

export const mesocycloneDepth = {
  full: 7000, // TUNE, m, the rotation is the same up to this height
  top: 10_000, // TUNE, m, and ends here
} as const;

/** Cold air spreading over the ground behind the mesocyclone. */
export const rearFlank = {
  speed: [15, 35], // TUNE, m/s, drawn for each cycle of the storm
  distance: 2500, // TUNE, m, from the center of the mesocyclone back to the point from which the air spreads
  radius: 2000, // TUNE, m, from that point to where the outflow is fastest
  top: 1000, // TUNE, m, height where it ends
  minMotion: 1, // TUNE, m/s; a slower storm has the point closer to the center, because at rest it has no rear
} as const;

export const tornadoWind = {
  inflowShare: 0.5, // TUNE, radial speed at the ground as a share of the tangential speed
  inflowDepth: 60, // TUNE, m, over which the radial speed falls by a factor of e
  updraftShare: 0.7, // TUNE, vertical speed at the axis as a share of `vm`
  updraftDepth: 100, // TUNE, m, over which the vertical speed grows from 0 at the ground
  carriedRadius: 3, // TUNE, in `rm`: how far around the axis the air moves along with the tornado
  carriedSpeed: 15, // TUNE, m/s, `vm` from which the air at the axis moves along completely
  // How far a rope bends to the side, as a share of the base height: in one bow, in an S and in three bows. An upright tornado
  // is straight.
  bend: [0.14, 0.11, 0.05], // TUNE
  bendTurn: 0.02, // TUNE, rad/s, at which the direction of each of them turns, counterclockwise
  // Air that circles in a wide tornado circled in the mesocyclone before. With these `rm`, m, the mesocyclone begins to lose what the tornado has, and
  // loses all of that. Without it both winds would add up far around a wide one.
  sharesMeso: [350, 600], // TUNE
  fadeAbove: 1000, // TUNE, m, above the base: over this height the tornado merges into the mesocyclone
} as const;

/** Small vortices that circle in a wide tornado. */
export const subvortices = {
  count: [2, 5], // TUNE, drawn for each tornado
  minRadius: 250, // TUNE, m, there are none while `rm` is smaller
  fullRadius: 350, // TUNE, m, `rm` from which they have their full speed
  speedShare: 0.4, // TUNE, of `vm`
  radiusShare: 0.15, // TUNE, of `rm`
  orbitRate: 0.1, // TUNE, rad/s, counterclockwise
} as const;

export const gusts = {
  share: 0.2, // TUNE, root mean square of the gusts as a share of the local speed, the middle of 15-25%
  size: 100, // TUNE, m, distance between independent values
  sinkSpeed: 3, // TUNE, m/s; the pattern also sinks, so gusts change for someone who moves along with it
} as const;
