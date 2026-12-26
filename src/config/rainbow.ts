// The rainbow: sunlight that has gone into a raindrop, was reflected in it once or twice, and has come out again.
export const rainbow = {
  /** Degrees around the point opposite to the sun, up to which the light of the drops is known. The secondary bow ends at 54. */
  reach: 60,
  texels: 512, // of the table over these degrees
  wavelengths: { from: 390, to: 700, step: 5 }, // nm
  rays: 6000, // into one drop, for every wavelength
  /** Diameter of the sun, degrees: it blurs the bow. */
  sun: 0.53,
  /** Degrees, blur by the waves of light in drops of about 1 mm and by drops that are not round. */
  blur: 0.22, // TUNE
  /** Half of the light that a large drop takes out of a ray goes past it and is bent by less than a degree. The rest goes through it. */
  share: 0.5,
  /**
   * Only liquid drops make a bow, so it ends around the height where the air of the day has 0 °C: from full to nothing between these heights over it, m.
   * Ice needs some hundred meters below it to melt, and a few drops stay liquid above it.
   */
  melting: [-600, 200], // TUNE
  strength: 2.3, // TUNE, 1 is what the formula says. The rain of the game sends out more light of its own than real rain, and the bow would be pale before it
} as const;
