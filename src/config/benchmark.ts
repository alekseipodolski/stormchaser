// Values of the benchmark. Results are comparable only while all of them stay the same.

/** The camera flies a circle and climbs to its opposite side and back. */
export const flyover = {
  center: [0, 400], // TUNE, east, north, m
  radius: 400, // TUNE, m
  lowest: 3, // TUNE, m
  highest: 1000, // TUNE, m
  lowPitch: -2 * Math.PI / 180, // TUNE
  highPitch: -20 * Math.PI / 180, // TUNE, the horizon stays in the picture
} as const;
