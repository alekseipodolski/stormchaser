// The closed layer of low cloud on an overcast day. Everything here is tuned for the look. Lengths in m.
export const overcast = {
  /** Height of its underside over the base of the storm at the first and from the second distance from the mesocyclone on: the storm hangs down out of it. */
  height: { over: [30, 260], from: [3000, 17_000] }, // TUNE
  merge: 420, // TUNE, how softly the storm and the layer go into one another
  /** Near the storm the layer is cloud of the same kind, with lumps this large. Between these distances it passes into the drawn background. */
  body: { lumps: 150, edge: 110, until: [15_000, 21_000], thick: 500 }, // TUNE
  through: 0.3, // TUNE, share of the light of a clear day under it, as for an optical thickness of about 15
  tint: [0.95, 1, 1.08], // TUNE
  air: 0.42, // TUNE, radiance of endless air under it, times the light over π
  /**
   * The same far away, where the sun comes through the gaps: the pale strip at the horizon under the layer. The rain in front of it glows in its
   * light, so both have to be equal: rain is not brighter than the sky behind it. `clear`: share of the color of the clear sky there.
   */
  strip: { light: 0.5, clear: 0.12, from: [14_000, 100_000], uneven: { size: 15_000, strength: 0.9, until: [25_000, 60_000] }, elevation: 0.05 }, // TUNE
  /**
   * Light of that strip in the rain and on the storm, as `strip`, for a camera near the storm and far from it: distances from the mesocyclone, m.
   * Near it the bright rain makes the tornado stand out. From far away it was a bright arch over the strip, so there it is weaker and more even:
   * `shadow` as in `openStrip`. Drops scatter mostly forward, so rain takes less of this light than its extinction says. With these numbers it is
   * nowhere brighter than the strip, as single photons in a curtain 3 km deep say; they give less than half of this light.
   */
  glow: { near: { light: 2.1, clear: 0.32, shadow: 0.65 }, far: { light: 0.5, clear: 0.12, shadow: 0.25 }, from: [5500, 13_000] }, // TUNE
  /** Its brightness near the storm and far away, times the light over π, and the distances from the mesocyclone between which it changes. */
  shine: { near: 0.022, far: 0.62, from: [7000, 30_000] }, // TUNE
  /** The same for scraps at the edge of the layer, which the clear sky and the field in the sun light up, and how dark they are under the anvil. */
  scraps: { light: 1.15, underAnvil: 0.5 }, // TUNE
  creases: 0.45, // TUNE, brightness of the deepest creases of its underside near the storm
  /** Waves on the underside: size, strength, and the distances between which they are too small to draw. */
  relief: [
    { size: 5200, strength: 0.45, until: [60_000, 160_000] }, { size: 1700, strength: 0.3, until: [12_000, 40_000] },
    { size: 520, strength: 0.18, until: [3000, 12_000] }, { size: 170, strength: 0.1, until: [1000, 4000] },
  ], // TUNE
  /** Gaps far from the storm: size, from which value of the noise on they open, and the distances from the mesocyclone between which they come. */
  gaps: { size: 5200, from: [0, 0.6], away: [13_000, 27_000], most: 0.8, seen: [0.06, 0.3] }, // TUNE. `seen`: slopes of the view between which they open. Lower down the thickness of the layer hides them
  /**
   * Distances from the mesocyclone between which the layer breaks up and ends, m, and how far the noise moves them. Behind it the sky is clear and the
   * sun shines on the field. The map is 64 km wide, so one can drive there.
   */
  edge: { from: [24_000, 42_000], ragged: 7000 }, // TUNE
  /** Above this height over its underside the storm is in the sun again, m, and where the camera is far enough from it for the top to be drawn. */
  top: { height: 250, soft: 500, seen: [11_000, 14_000] }, // TUNE
} as const;
