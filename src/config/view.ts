// Values of the free camera, the placeholder scene and the times for developers. All of them are TUNE.

const degree = Math.PI / 180;

/** m, a standing person. The camera begins here, and nobody flies lower. */
export const eyeLevel = 1.7; // TUNE

export const camera = {
  fov: 60, // TUNE, vertical, degrees as in three.js
  near: 0.1, // TUNE, m
  far: 300_000, // TUNE, m, longer than the radius of the ground
  /**
   * The most pixels that are drawn for each of the page along a side. On a denser screen the browser enlarges the picture: on a Retina screen
   * this is 0.56 times the pixels of 2. The author chose it on 2026-12-27, in motion.
   */
  maxPixelRatio: 1.5, // TUNE
  /** Instead of it, if the settings or the address say so. */
  highPixelRatio: 2, // TUNE
  start: {
    position: [35, -20, eyeLevel], // TUNE, east, north, up, m
    heading: 60 * degree, // TUNE, clockwise from north, toward the storm at `playback.start`, 5 km away
    pitch: 8 * degree, // TUNE, the horizon lies low and the sky is large
  },
} as const;

/** Rows of pixels of the whole scene that the settings offer instead of those of the screen. */
export const sceneLines = [720, 480] as const; // TUNE

export const flight = {
  startSpeed: 20, // TUNE, m/s
  minSpeed: 1.5, // TUNE, m/s, walking pace
  maxSpeed: 1000, // TUNE, m/s, crosses the 40 km game area in 40 s
  boost: 4, // TUNE, speed multiplier while Shift is held
  wheelRate: 0.002, // TUNE, change of ln(speed) per wheel pixel
  lookRate: 0.003, // TUNE, radians per pixel of dragging
  maxPitch: 89 * degree, // TUNE
  minHeight: eyeLevel,
  maxStep: 0.1, // TUNE, s, limits the jump after a pause in rendering
} as const;

export const panel = {
  window: 1000, // TUNE, ms, the numbers are averages over this time
  refresh: 250, // TUNE, ms
} as const;
