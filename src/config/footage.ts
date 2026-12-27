// The look "footage": the picture as from a video camera that films the storm, docs/VHS.md and docs/SPEC.md section 10. Everything here is
// style. Brightness and colors are those that the screen gets, 0..1. Widths are standard deviations in points of a picture with `lines` rows.

export const footage = {
  /** The usual look of the game since 2026-12-27, when the author saw it in motion. The other one is `clean`. */
  usual: 'footage',
  /** Rows of pixels of the whole scene, if the address does not say otherwise. */
  lines: 720, // TUNE
  /** Everything goes through one lens, so the sky, the ground and the wheat are equally soft. */
  lens: {
    brightness: 0.65, // TUNE
    color: { across: 1.6, down: 0.8 }, // TUNE
    /** Edges are drawn a little again: this share of the difference to a picture that is `halo` times as soft. */
    sharpening: 0.25, // TUNE
    halo: 2.6, // TUNE
    reach: 5, // points on each side that are read. 3 times the widest of the above
  },
  /** Degrees of the sun between which day becomes night, for `gain`, `noise.strength` and `flashes`. */
  nightfall: [1, -3], // TUNE
  /**
   * Only light places get brighter: between the two brightnesses of `from` the gain comes in. A dark storm stays as dark as in the clean
   * picture. By day and in the evening it is there for the light on the tower. At night the lightning matters, and it needs `flashes`.
   */
  gain: { most: { day: 1.05, night: 1 }, from: [0.33, 0.63] }, // TUNE
  /** The lights bend from here on and would reach 1.05 far beyond white. The slope has no jump, so there is no line in a smooth sky. */
  lights: { from: 0.75, room: 0.3 }, // TUNE
  /** The brightest lights keep only this share of their color. */
  pale: { from: [0.86, 0.98], keeps: 0.5 }, // TUNE
  /** Noise of the chip of the camera, standard deviations. */
  noise: {
    /** Times the values below. By night most of the picture is dark, and there the noise would hide the drawing of the cloud. */
    strength: { day: 0.7, night: 0.4 }, // TUNE
    dark: 0.013, // TUNE
    bright: 0.004, // TUNE
    between: [0.1, 0.75], // TUNE, the brightness where the one becomes the other
    color: 0.0015, // TUNE
    /** Two grains together: a fine one and one that is long across, as a camera that reads its chip row by row makes it. */
    fine: { share: 0.85, across: 0.55, down: 0.3 }, // TUNE
    long: { share: 0.5, across: 3, down: 0.8 }, // TUNE
    colored: { across: 3, down: 1.5 }, // TUNE
    size: 1024, // points along the side of the drawn noise. Every frame gets another place of it, which is nearly as wide as a picture
  },
  /**
   * The exposure of the evening follows the bright cloud, so the storm gets darker and heavier. It is a fixed curve for the height of the sun and
   * does not look at the picture: it can neither pump nor answer to a flash.
   */
  evening: {
    /** Degrees of the sun: from the first to the second one it comes in, from the third to the fourth it goes, because no cloud is bright any more. By day the turquoise stays. */
    sun: { in: [16, 9], out: [1, -3] }, // TUNE
    power: 0.4, // TUNE, the brightness is raised to 1 + this. 1.4 at the most
    white: 0.95, // TUNE, this brightness and more stay
    /** From the second brightness on it works in full, below the first one with this share of the strength, so that a dark tower keeps its volume. */
    dark: { from: [0.12, 0.5], share: 0.5 }, // TUNE
    color: 0.28, // TUNE, so much richer the color gets
    /** Slope of the view over the horizon from which it works in full, and its share right at the horizon: the bright band and the far rain are there. */
    horizon: { until: 0.23, share: 0.2 }, // TUNE
    /** A trial until the author has decided, `?eveningrain=lighter`: the rain under the tower is warm and gets less of it, the shaded tower is cold. */
    lighter: {
      until: 0.45, // TUNE, instead of `horizon.until`
      /**
       * (red - blue) / brightness of a color between which the darkening falls to the share `left`. Not in the lights, where this fades out
       * between two brightnesses: the lit tower is warm too and would get flat. Shortly before sunset nearly everything is warm, so there it
       * takes more: `high` holds from the first height of the sun in degrees on, `low` below the second one.
       */
      warm: { from: { high: [0, 0.3], low: [0.3, 0.7] }, sun: [7, 2], left: 0.4, lights: [0.6, 0.78] }, // TUNE
    },
  },
  /**
   * Share of `glowLimit` in rain.ts. The gain and the curves make contrasts stronger: with all of it the light between two strokes of a flash
   * would change by up to 12% of white and count as another flash for WCAG 2.3.1, see `flashLight.ripple` in lightning.ts. At noon
   * 0.76 would be the most. Nearly all of this comes from `gain`, so at night there can be more.
   */
  flashes: { day: 0.75, night: 0.95 }, // TUNE
  /** Sliders of the debug panel: from 0 to this many times the values above. */
  most: 2, // TUNE
} as const;
