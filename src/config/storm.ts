// The life of the storm, docs/SPEC.md section 5. All of these values are TUNE. A pair is the lowest and the highest value.

/** Duration of each phase, min. */
export const phaseMinutes = {
  tower: [5, 10], // TUNE
  organizing: [5, 10], // TUNE
  rfd: [3, 6], // TUNE
  tornado: [3, 20], // TUNE
  rope: [1, 4], // TUNE
  decay: [5, 10], // TUNE
} as const;

export const mesocyclone = {
  startSpeed: 10, // TUNE, m/s, when `organizing` begins
  peakSpeed: [20, 30], // TUNE, m/s, from the end of `organizing` to the end of `rope`
  radius: [2000, 3000], // TUNE, m, the same for the whole storm
  newCycleChance: 0.5, // TUNE, after every `decay`
  newCycleDistance: [3000, 5000], // TUNE, m, from the old mesocyclone east to the new one
} as const;

/** The chance is a rule of the game: STP was not designed as a probability. */
export const tornadoChance = {
  base: 0.08, // TUNE
  perStp: 0.22, // TUNE
  max: 0.8, // TUNE
  minMesoSpeed: 15, // TUNE, m/s, no tornado under a weaker mesocyclone
} as const;

/** The highest `vm` and `rm` that a tornado reaches. Both are lognormal; `spread` is the standard deviation of the logarithm. */
export const tornadoStrength = {
  speed: [30, 100], // TUNE, m/s
  medianSpeed: 35, // TUNE, m/s, with STP = 0
  medianSpeedPerStp: 12, // TUNE, m/s
  speedSpread: 0.25, // TUNE
  radius: [30, 500], // TUNE, m
  medianRadius: 120, // TUNE, m
  radiusSpread: 0.6, // TUNE
  correlation: 0, // TUNE, between the logarithms of `vm` and `rm`: radars found almost none
  baseShare: 0.55, // TUNE, base under the mesocyclone as a share of the LCL: the inflow is rain-cooled. Two measured storms had 0.40 to 0.51
} as const;

/**
 * Some tornadoes begin with a weak stage before they grow: dust already turns at the ground, while the funnel comes partway down and goes back up.
 * In two well-timed cases this took 10 and 14 min. Here it is shorter, for the game. It makes the phase `tornado` longer.
 */
export const weakStage = {
  chance: 0.4, // TUNE
  minutes: [2, 5], // TUNE
  pulseSeconds: 60, // TUNE, about how long the funnel needs to come down and go back once
  high: [29, 33], // TUNE, m/s, `vm` when it hangs lowest, about a third of the way down
  low: [21, 24], // TUNE, m/s, in between: enough for dust
  mostOfPeak: 0.8, // TUNE, share of the highest `vm` of the tornado that this stage stays below
} as const;

/** How a tornado changes. Speeds and radii are shares of the highest value, tilts are shares of the base height. */
export const tornadoLife = {
  peakTime: [0.3, 0.7], // TUNE, share of the phase `tornado`, drawn separately for the speed and the radius
  startRadius: 0.4, // TUNE
  ropeStartSpeed: 0.9, // TUNE, at the end of the phase `tornado`
  /**
   * `vm` of the thin rope, m/s, if the highest `vm` was `of`; it grows with the root of that. Kept until the rope dies. With the motion of the
   * storm the strongest wind is then 40 to 60 m/s, as that of the debris around the rope of Union City (1973).
   */
  ropeSpeed: { speed: 32, of: 60 }, // TUNE
  ropeStartRadius: 0.7, // TUNE
  ropeRadius: 15, // TUNE, m, of the thin rope if the highest `rm` was `medianRadius`; it grows with the root of that
  ropeThin: 0.5, // TUNE, share of the phase `rope` after which it is as thin as this
  ropeLean: 0.8, // TUNE, share after which the top has its greatest offset
  ropeFall: 0.7, // TUNE, share from which the speed falls to 0
  tilt: 0.15, // TUNE, offset of the top until `rope`
  ropeTilt: 1.2, // TUNE, the greatest offset
  ropeReach: 0.75, // TUNE, the same in radii of the wall cloud, which carries the rope: the smaller of the two counts
  tiltAngle: [-40, 40], // TUNE, degrees, direction of the tilt, counterclockwise from the motion of the storm
} as const;
