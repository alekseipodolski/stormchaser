// The colors of the picture over the day, docs/SPEC.md section 10, task 2.4d. Chosen by Aleksei on 2026-12-25 from drawn variants:
// teal shadows by day, and toward sunset gold light with violet shadows. Everything here is style and not physics.

export interface Mood {
  /**
   * Color of the light of the sky and the ground in the shadow of the storm, and the share of its own color that this light keeps.
   * Most of the style is here, because it leaves the open sky, the fields and the white cloud in the sun alone.
   */
  readonly shade: { readonly color: Color; readonly own: number };
  /** Light of the low sun under the storm, see `lowSun`: its strength, a share of the sunlight, and its color. */
  readonly sun: { readonly strength: number; readonly tint: Color };
  /** How much the sunlight in the cloud beside it counts for the color of the shaded side of the funnel. */
  readonly funnel: number;
  /** How much stronger the light from the horizon is on the field under the storm. */
  readonly field: number;
  /** Of the whole picture, see `toneMapping`: contrast, saturation of pale colors, and the tint of its shadows and lights. */
  readonly picture: { readonly contrast: number; readonly pale: number; readonly shadows: Color; readonly lights: Color };
}
export type Color = readonly [red: number, green: number, blue: number];

/** The sun is so high that the storm has no warm side. Its shadow gets more light and contrast instead. */
const noon: Mood = {
  shade: { color: [0.72, 1.46, 1.58], own: 0.25 }, // TUNE
  sun: { strength: 0.18, tint: [1.15, 0.94, 0.66] }, // TUNE
  funnel: 0.3, // TUNE
  field: 2.8, // TUNE
  picture: { contrast: 1.5, pale: 1.4, shadows: [0.84, 1.03, 1.12], lights: [1.04, 1, 0.92] }, // TUNE
};
const day: Mood = {
  shade: { color: [0.68, 1.27, 1.38], own: 0.3 }, // TUNE
  sun: { strength: 0.18, tint: [1.15, 0.94, 0.66] }, // TUNE
  funnel: 0.3, // TUNE
  field: 1,
  picture: { contrast: 1.45, pale: 1.45, shadows: [0.84, 1.03, 1.12], lights: [1.04, 1, 0.92] }, // TUNE
};
/** Halfway teal and violet would make gray. So the way from the one to the other leads through blue. */
const evening: Mood = {
  shade: { color: [0.78, 1.12, 1.85], own: 0.25 }, // TUNE
  sun: { strength: 0.22, tint: [1.2, 0.93, 0.6] }, // TUNE
  funnel: 0.05, // TUNE
  field: 1,
  picture: { contrast: 1.45, pale: 1.6, shadows: [0.86, 0.98, 1.22], lights: [1.07, 1, 0.87] }, // TUNE
};
const gold: Mood = {
  shade: { color: [1.12, 0.97, 1.75], own: 0.25 }, // TUNE
  sun: { strength: 0.26, tint: [1.25, 0.92, 0.55] }, // TUNE
  funnel: 0.15, // TUNE
  field: 1,
  picture: { contrast: 1.45, pale: 1.65, shadows: [0.98, 0.92, 1.23], lights: [1.1, 0.985, 0.86] }, // TUNE
};
const night: Mood = {
  shade: { color: [0.95, 1.18, 1.46], own: 0.35 }, // TUNE, slate blue, which nearly keeps the brightness
  sun: { strength: 0.16, tint: [1.15, 0.94, 0.66] }, // TUNE
  funnel: 0.9, // TUNE
  field: 1,
  picture: { contrast: 1.45, pale: 1.4, shadows: [0.88, 1.01, 1.14], lights: [1.04, 1, 0.92] }, // TUNE
};

/** Degrees of the sun above the horizon, rising, and the mood there. In between one passes smoothly into the next. */
export const moods: readonly (readonly [elevation: number, mood: Mood])[] = [
  [-1.5, night], [3, gold], [5.5, gold], [10.5, evening], [15.5, day], [28, day], [45, noon], // TUNE
];

/** A color of the shadow by day whose brightness is 1, and what goes with it in `Mood.picture`. */
export interface DayLook {
  readonly color: Color;
  readonly pale: number;
  readonly shadows: Color;
}
/**
 * By day these replace the colors of the shadow in `moods`, whose brightness stays: teal for a strong day, gray-blue for a weak one.
 * Aleksei chose them on 2026-12-25 over the brighter teal of `moods`, which is left only on the way to the evening.
 */
export const dayColors = {
  strong: { color: [0.68, 1.08, 1.17], pale: 1.35, shadows: [0.86, 1.03, 1.11] } satisfies DayLook, // TUNE
  weak: { color: [0.79, 1.03, 1.29], pale: 1.2, shadows: [0.9, 1.01, 1.11] } satisfies DayLook, // TUNE
  cape: [1000, 1800], // TUNE, J/kg, between which a weak day becomes a strong one
  from: [10.5, 16], // TUNE, degrees of the sun between which it begins. Below them the colors of the evening stay
} as const;
