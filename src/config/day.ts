// The generated day, docs/SPEC.md section 4: surface moisture and hodograph.

/** Hodographs of generated days, m/s. The indices for them are in reference/golden.json. */
export const hodographs = {
  weak: { u0: -1, v0: 4, L: 4, S: 8 }, // TUNE
  moderate: { u0: -2, v0: 6, L: 8, S: 14 }, // TUNE
  strong: { u0: -3, v0: 8, L: 12, S: 18 }, // TUNE
  extreme: { u0: -4, v0: 8, L: 15, S: 17 }, // TUNE
} as const;

/** What a run starts with. */
export const startDay = {
  qv0: 0.014, // TUNE, kg/kg
  hodograph: hodographs.moderate, // TUNE
} as const;

/** Limits of the sliders in the debug panel. */
export const dayLimits = {
  qv0: { min: 0.008, max: 0.02, step: 0.0005 }, // TUNE, kg/kg
  u0: { min: -10, max: 10, step: 0.5 }, // TUNE, m/s
  v0: { min: 0, max: 15, step: 0.5 }, // TUNE, m/s
  L: { min: 0, max: 20, step: 0.5 }, // TUNE, m/s
  S: { min: 0, max: 30, step: 0.5 }, // TUNE, m/s
} as const;
