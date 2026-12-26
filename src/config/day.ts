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
  wrapped: false,
  overcast: false,
} as const;

/**
 * Moisture of the days of the runs, kg/kg, and how often each comes. A moist day has more energy, lower clouds, more tornadoes and more
 * haze, a dry one the opposite. `wrapped` is the chance that rain hides the tornado, a quarter over all days: such storms need moist air.
 * `overcast` is that of a day with low cloud around the storm, an eighth over all days. No statistics stand behind the shares. In steps, so that the usual day is exactly `startDay`.
 */
export const moistureOfDays = [
  { qv0: 0.0125, share: 1, wrapped: 0.05, overcast: 0.02 }, // TUNE, all of them
  { qv0: 0.013, share: 2, wrapped: 0.1, overcast: 0.04 },
  { qv0: 0.0135, share: 3, wrapped: 0.2, overcast: 0.06 },
  { qv0: 0.014, share: 4, wrapped: 0.25, overcast: 0.12 },
  { qv0: 0.0145, share: 3, wrapped: 0.3, overcast: 0.17 },
  { qv0: 0.015, share: 2, wrapped: 0.4, overcast: 0.22 },
  { qv0: 0.0155, share: 1, wrapped: 0.5, overcast: 0.28 },
] as const;

/** Limits of the sliders in the debug panel. */
export const dayLimits = {
  qv0: { min: 0.008, max: 0.02, step: 0.0005 }, // TUNE, kg/kg
  u0: { min: -10, max: 10, step: 0.5 }, // TUNE, m/s
  v0: { min: 0, max: 15, step: 0.5 }, // TUNE, m/s
  L: { min: 0, max: 20, step: 0.5 }, // TUNE, m/s
  S: { min: 0, max: 30, step: 0.5 }, // TUNE, m/s
} as const;
