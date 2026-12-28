// The colors of the picture over the day, docs/SPEC.md section 10, task 2.4d. Chosen by the author on 2026-12-25 from drawn variants:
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

/**
 * The tone mapping is so steep in the dark that half of the light looks like a fifth. So from the first height of the sun in degrees on, the places
 * that have the least light after sunset get more of it, in full at the second one. Before that nothing changes.
 */
export const dusk = {
  sun: [2, -0.5], // TUNE
  /** Times the exposure of the whole picture. More than 1 makes the strip at the horizon and the storm lighter together; then `field` has to go down. */
  exposure: 1, // TUNE
  /**
   * So much more light comes from the sky at the horizon under which the sun is, for heights of the sun in degrees. From 20:30 to 20:45 on May 21 this sky
   * gets 3.4 to 4.5 times darker and until 21:00 21 to 35 times (Koomen et al. 1952, J. Opt. Soc. Am. 42, 353, measured 22 degrees beside the sun). The
   * tables of the sky fall 9 and 86 times 3 degrees above the horizon. `height`: where a third of it is left, degrees; `azimuths`: cosine of the angle
   * to the sun, from nothing to all of it.
   */
  glow: { times: [[-5.2, 1.2], [-3.5, 2.8], [-2.7, 2.8], [-1.7, 2.3], [-0.5, 1.5], [0.4, 0.95], [1.2, 0.35], [2, 0]], height: 9, azimuths: [-0.2, 0.95] }, // TUNE
  /**
   * Times `Mood.field`, the light from the horizon on the field under the storm, for heights of the sun in degrees. Chosen so that the field gets darker
   * all the time and evenly: with one ramp it became lighter again after sunset.
   */
  field: [[-5.2, 21], [-3.5, 10], [-2.7, 8.5], [-1.7, 6.5], [-0.5, 5.3], [0.4, 3.5], [1.2, 2.2], [2, 1]], // TUNE
  /** The storm gets this share of what the field gets more, as light that comes up from the land. All of it below the first height in m, none above the second one. */
  fromLand: { share: 0.24, until: [800, 1800] }, // TUNE
  funnel: 1.6, // TUNE, times the light in the body of the funnel
  /**
   * Shares of the light of plants and soil that take this color, in the shadow of the storm and in the open, where the land is lighter. The color has a
   * brightness of 1. In the dark the eye hardly sees colors, and the tone mapping made them deep green.
   */
  land: { inShadow: 1, open: 0.35, color: [1.1, 0.99, 0.8] }, // TUNE
} as const;

/** A color of the shadow by day whose brightness is 1, and what goes with it in `Mood.picture`. */
export interface DayLook {
  readonly color: Color;
  readonly pale: number;
  readonly shadows: Color;
}
/**
 * By day these replace the colors of the shadow in `moods`, whose brightness stays: teal for a strong day, gray-blue for a weak one.
 * The author chose them on 2026-12-25 over the brighter teal of `moods`, which is left only on the way to the evening.
 */
export const dayColors = {
  strong: { color: [0.68, 1.08, 1.17], pale: 1.35, shadows: [0.86, 1.03, 1.11] } satisfies DayLook, // TUNE
  weak: { color: [0.79, 1.03, 1.29], pale: 1.2, shadows: [0.9, 1.01, 1.11] } satisfies DayLook, // TUNE
  cape: [1000, 1800], // TUNE, J/kg, between which a weak day becomes a strong one
  from: [10.5, 16], // TUNE, degrees of the sun between which it begins. Below them the colors of the evening stay
} as const;
