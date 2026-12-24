// Values of the free camera, the placeholder scene and the debug panel. All of them are TUNE.

const degree = Math.PI / 180;

export const camera = {
  fov: 60, // TUNE, vertical, degrees as in three.js
  near: 0.1, // TUNE, m
  far: 300_000, // TUNE, m, longer than the diagonal of the ground
  maxPixelRatio: 2, // TUNE
  start: {
    position: [35, -20, 25], // TUNE, east, north, up, m
    heading: 20 * degree, // TUNE, clockwise from north
    pitch: -8 * degree, // TUNE
  },
} as const;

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

export const scene = {
  sky: 0x9fb8cc, // TUNE
  ground: 0x6b7a45, // TUNE
  gridLine: 0xd8d6b0, // TUNE
  groundSize: 200_000, // TUNE, m, wider than the 40 km game area so that its edge stays near the horizon
  groundCell: 1000, // TUNE, m, see createGround
  grid: [
    { spacing: 1, width: 0.01 }, // TUNE, m
    { spacing: 10, width: 0.1 }, // TUNE, m
    { spacing: 100, width: 1 }, // TUNE, m
    { spacing: 1000, width: 10 }, // TUNE, m
  ],
} as const;

export const panel = {
  window: 1000, // TUNE, ms, the numbers are averages over this time
  refresh: 250, // TUNE, ms
} as const;
