// The colors of the picture over the day, docs/SPEC.md section 10, task 2.4d. Chosen by Aleksei on 2026-12-25 from drawn variants:
// teal shadows by day, and toward sunset gold light with violet shadows. Everything here is style and not physics.

export interface Mood {
  /**
   * Color of the light of the sky and the ground in the shadow of the storm, and the share of its own color that this light keeps.
   * Most of the style is here, because it leaves the open sky, the fields and the white cloud in the sun alone.
   */
  readonly shade: { readonly color: Color; readonly own: number };
  /** What the dark side of the funnel is multiplied by, whose own colors are in funnel.ts. */
  readonly funnel: Color;
  /** Light of the low sun under the storm, see `lowSun`: its strength, a share of the sunlight, and its color. */
  readonly sun: { readonly strength: number; readonly tint: Color };
  /** Of the whole picture, see `toneMapping`: saturation of pale colors, and the tint of its shadows and lights. */
  readonly picture: { readonly pale: number; readonly shadows: Color; readonly lights: Color };
}
export type Color = readonly [red: number, green: number, blue: number];

const day: Mood = {
  shade: { color: [0.68, 1.27, 1.38], own: 0.3 }, // TUNE
  funnel: [0.72, 1.08, 0.95], // TUNE
  sun: { strength: 0.18, tint: [1.15, 0.94, 0.66] }, // TUNE
  picture: { pale: 1.45, shadows: [0.84, 1.03, 1.12], lights: [1.04, 1, 0.92] }, // TUNE
};
/** Halfway teal and violet would make gray. So the way from the one to the other leads through blue. */
const evening: Mood = {
  shade: { color: [0.78, 1.12, 1.85], own: 0.25 }, // TUNE
  funnel: [0.84, 0.97, 1.2], // TUNE
  sun: { strength: 0.22, tint: [1.2, 0.93, 0.6] }, // TUNE
  picture: { pale: 1.6, shadows: [0.86, 0.98, 1.22], lights: [1.07, 1, 0.87] }, // TUNE
};
const gold: Mood = {
  shade: { color: [1.12, 0.97, 1.75], own: 0.25 }, // TUNE
  funnel: [0.98, 0.93, 1.14], // TUNE
  sun: { strength: 0.26, tint: [1.25, 0.92, 0.55] }, // TUNE
  picture: { pale: 1.65, shadows: [0.98, 0.92, 1.23], lights: [1.1, 0.985, 0.86] }, // TUNE
};
const night: Mood = {
  shade: { color: [0.95, 1.18, 1.46], own: 0.35 }, // TUNE, slate blue, which nearly keeps the brightness
  funnel: [1, 1, 1],
  sun: { strength: 0.16, tint: [1.15, 0.94, 0.66] }, // TUNE
  picture: { pale: 1.4, shadows: [0.88, 1.01, 1.14], lights: [1.04, 1, 0.92] }, // TUNE
};

/** Degrees of the sun above the horizon, rising, and the mood there. In between one passes smoothly into the next. */
export const moods: readonly (readonly [elevation: number, mood: Mood])[] = [
  [-1.5, night], [3, gold], [5.5, gold], [10.5, evening], [15.5, day], // TUNE
];
