// Lightning, docs/SPEC.md section 10, task 2.7. A pair is the lowest and the highest value.

/** How often it flashes. */
export const flashRate = {
  /**
   * Flashes per minute of a storm over land from its highest updraft in m/s, `factor * speed ** power`: C. Price and D. Rind
   * (1992), J. Geophys. Res. 97, 9919, as quoted in https://arxiv.org/pdf/2305.10064. The paper itself was not read.
   */
  factor: 5e-6,
  power: 4.54,
  updraftShare: 0.5, // TUNE, highest updraft as a share of √(2 CAPE), the speed that buoyancy alone could give
  most: 90, // TUNE, 1/min. Severe storms have 100 and more, but see `slot`
} as const;

/**
 * There is at most one flash in each slot of time, and it begins in the first part of the slot. So two flashes are at least
 * `slot * (1 - jitter)` = 0.35 s apart, four of them take more than a second, and in no second there are more than three:
 * the limit of WCAG 2.3.1 for people with photosensitive epilepsy,
 * https://www.w3.org/WAI/WCAG21/Understanding/three-flashes-or-below-threshold.html.
 */
export const flashTiming = {
  slot: 0.5, // s, a whole number of steps of the storm
  jitter: 0.3, // share of the slot in which a flash can begin
} as const;

/** Shares of the kinds. Without an anvil a flash between clouds stays inside the cloud. */
export const flashKinds = {
  toGround: 0.2, // TUNE; in Colorado about 20 flashes in the cloud for each one to the ground were counted, less from satellites
  cloudToCloud: 0.2, // TUNE
} as const;

/** Heights are shares of the way from the base of the cloud to its top. */
export const flashPlaces = {
  start: [0.35, 0.6], // TUNE, height where a flash begins
  spread: 0.6, // TUNE, in radii of the tower, how far from its axis
  rainward: 0.7, // TUNE, a flash begins up to this share of the way from the tower to the heaviest rain
  rise: [0.05, 0.25], // TUNE, how much higher a flash in the cloud ends
  length: [2500, 7000], // TUNE, m, horizontal length of a flash in the cloud
  anvilLength: [9000, 20_000], // TUNE, m, the same under the anvil
  /** Degrees to the right of the wind of the anvil. There the air below the anvil is clear, on the other side it rains. */
  anvilAngle: [25, 75], // TUNE
  belowAnvil: [200, 900], // TUNE, m, how far under the anvil such a flash ends
  strikeSpread: 4500, // TUNE, m, around a point between the tower and the heaviest rain
  outsideShare: 0.15, // TUNE, of the strikes to the ground, which hit far from the rain
  outsideSpread: 11_000, // TUNE, m, for those
  /**
   * Strikes near a tornado, asked for by the author on 2026-12-26: a flash behind it shows its outline. `share` of the strikes while there is
   * a tornado; `away` in m from it; `angle` in degrees to the left of the direction of the heaviest rain, so on the side of the rain, which
   * is behind the tornado for a viewer in the inflow.
   */
  behindTornado: { share: 0.6, away: [1200, 3500], angle: [0, 130] }, // TUNE
  slant: 2500, // TUNE, m, how far beside its start a strike to the ground can end
} as const;

/** Return strokes, and the pulses of a flash in the cloud. */
export const strokes = {
  /** 3 to 5 is typical: V. Rakov and M. Uman (2003), as quoted in https://link.springer.com/article/10.1007/s00703-019-00702-8. */
  meanCount: 4,
  mostCount: 9, // TUNE
  interval: 0.06, // s, median time between two of them, the same authors (known from memory)
  intervalSpread: 0.5, // TUNE, standard deviation of its logarithm
  longest: 0.8, // TUNE, s from the first stroke to the last one
  strength: [0.35, 0.9], // TUNE, of the ones after the first
} as const;

/** How the light of a flash changes. A real stroke lasts under 1 ms; an eye and a picture of 1/60 s smear it. */
export const flashLight = {
  strokeFade: 0.045, // TUNE, s, in which the channel fades to 1/e
  rise: 0.035, // TUNE, s, of the light on the cloud, the rain and the ground
  fade: 0.14, // TUNE, s, the same after the last stroke
  /**
   * How far that light sinks between two strokes. It fills the screen, and with the limit of `glowLimit` in rain.ts it should not count as another
   * flash. WCAG 2.3.1 counts one where the light both falls and rises by 10% of white, and so does the game, a decision of the author of 2026-12-28:
   * one of the two may be more. See "Flashes and epilepsy" in docs/SPEC.md for what was measured.
   */
  ripple: 0.3, // TUNE
  after: 0.85, // s after the last stroke when nothing is left: 6 times `fade`
} as const;

/**
 * The shape of the channel: a line whose middles are moved sideways again and again, with branches that have branches.
 */
export const channelShape = {
  roughness: 0.17, // TUNE, how far a middle moves, as a share of the length of the piece. The same at every size
  /** Pieces longer than this are halved, m: below the cloud, where most of a line is seen, and higher up. */
  longest: { low: 16, high: 60 }, // TUNE
  low: 2000, // TUNE, m, up to this height
  mostRounds: 10, // TUNE, a line is halved this many times at most
  uneven: [0.45, 1.25], // TUNE, the brightness changes along a line between these shares
  unevenLength: 9, // pieces between two such values
  fading: 0.35, // TUNE, a line that ends in the air gets fainter over this last share of it
  branches: {
    count: { toGround: 12, inCloud: 7, cloudToCloud: 14 }, // TUNE
    length: [0.05, 0.3], // TUNE, share of the length of the main channel
    angle: [15, 55], // TUNE, degrees
    strength: [0.05, 0.35], // TUNE, of the line it leaves
    mostRounds: 6,
  },
  /** Branches of a branch. */
  twigs: {
    count: 4, // TUNE
    length: [0.15, 0.5], // TUNE, share of the length of the branch
    angle: [20, 65], // TUNE, degrees
    strength: [0.25, 0.8], // TUNE
    mostRounds: 4,
  },
  /** A strike has most of its branches near the ground, and none of them reaches it: they end above these shares of the height. */
  lowest: [0.15, 0.7], // TUNE
} as const;
