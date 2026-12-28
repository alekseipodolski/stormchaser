// Which stars and planets are seen, docs/SPEC.md section 10, "The night sky". Brightness is in magnitudes: more is darker.

/**
 * The faintest star that is shown. The shape of the rule was fitted by the astronomer on 2026-12-28 to a model of the night sky, B. Schaefer,
 * VISLIMIT.BAS, Sky & Telescope, May 1998, and to the accepted glow of the moon. It is not a law of nature.
 */
export const faintest = {
  /** Straight up, in a dark sky, far from the moon. */
  overhead: 3.5, // TUNE, about 75 stars in the whole sky. The author chooses between this and 3.0, about 40 stars
  /** What the air takes, for the way straight up. 0.20 is clear air, 0.30 to 0.35 a moist evening. In Kansas on 21 and 22 May 2016 it was hazy (AERONET). */
  extinction: 0.25, // TUNE
  /** With the sun higher than `darkBelow`, degrees, the sky takes `perSquare` for the square of every degree. */
  dusk: { darkBelow: -12, perSquare: 0.04 }, // TUNE
  /** Beside the moon its glow takes `most`, and nothing from `within` degrees on. */
  moon: { most: 1.9, within: 15 }, // TUNE
} as const;
