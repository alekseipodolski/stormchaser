// Values of the benchmark. Results are comparable only while all of them stay the same.

export const benchmark = {
  size: { width: 1920, height: 1080 }, // px of the drawing buffer, the target resolution in docs/PLAN.md
  duration: 30, // s, docs/SPEC.md section 8
  warmUp: 3, // TUNE, s, flies the whole path once before measuring, so that everything on it is compiled and uploaded
  refreshProbe: 1, // TUNE, s, empty frames that show the refresh rate of the display
  drainTimeout: 10, // TUNE, s, the longest wait for the GPU times of the last frames, which takes a few frames
} as const;

/** The camera flies a circle and climbs to its opposite side and back. */
export const flyover = {
  center: [0, 400], // TUNE, east, north, m
  radius: 400, // TUNE, m
  lowest: 3, // TUNE, m
  highest: 1000, // TUNE, m
  lowPitch: -2 * Math.PI / 180, // TUNE
  highPitch: -20 * Math.PI / 180, // TUNE, the horizon stays in the picture
} as const;

/** Frame budget from docs/PLAN.md, ms, by the name of the pass. A pass that is not in that table has no budget. */
export const passBudget: Readonly<Record<string, number>> = {
  'cloud': 5,
  'tornado and dust': 2,
  'ground and roads': 2,
  'grass and crops': 1.5,
  'shadows': 1.5,
  'rain and particles': 1,
  'post-processing': 1.5,
};
