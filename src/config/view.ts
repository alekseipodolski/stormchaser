// Values of the free camera, the placeholder scene and the debug panel. All of them are TUNE.

const degree = Math.PI / 180;

export const camera = {
  fov: 60, // TUNE, vertical, degrees as in three.js
  near: 0.1, // TUNE, m
  far: 300_000, // TUNE, m, longer than the radius of the ground
  /**
   * The most pixels that are drawn for each of the page along a side. On a denser screen the browser enlarges the picture: on a Retina screen
   * this is 0.56 times the pixels of 2. The author chose it on 2026-12-27, in motion.
   */
  maxPixelRatio: 1.5, // TUNE
  /** Instead of it, if the debug panel or the address says so. */
  highPixelRatio: 2, // TUNE
  start: {
    position: [35, -20, 25], // TUNE, east, north, up, m
    heading: 20 * degree, // TUNE, clockwise from north
    pitch: -8 * degree, // TUNE
  },
} as const;

/** A trial: rows of pixels of the whole scene that the debug panel offers instead of those of the screen. */
export const sceneLines = [720, 480] as const; // TUNE

export const flight = {
  startSpeed: 20, // TUNE, m/s
  minSpeed: 1.5, // TUNE, m/s, walking pace
  maxSpeed: 1000, // TUNE, m/s, crosses the 40 km game area in 40 s
  boost: 4, // TUNE, speed multiplier while Shift is held
  wheelRate: 0.002, // TUNE, change of ln(speed) per wheel pixel
  lookRate: 0.003, // TUNE, radians per pixel of dragging
  maxPitch: 89 * degree, // TUNE
  minHeight: 1.7, // TUNE, m, eye level
  maxStep: 0.1, // TUNE, s, limits the jump after a pause in rendering
} as const;

export const panel = {
  window: 1000, // TUNE, ms, the numbers are averages over this time
  refresh: 250, // TUNE, ms
} as const;
