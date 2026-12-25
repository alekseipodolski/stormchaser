// The thin ice cloud high above the storm's surroundings.
//
// Measured over the ARM site in northern Oklahoma, near Kansas:
// - G. Mace, S. Benson, E. Vernon (2006), J. Climate 19, 3257, https://kcg.chpc.utah.edu/group_page/jcli20060701.pdf, Table 2, radar of six
//   years. In spring cirrus is there 27% of the time, from 8.3 to 10.0 km on average, with its middle at 9.1 ± 1.5 km; from May to
//   September 23%, from 9.6 to 11.2 km. A layer is 1.7 km thick. Its height follows that of the tropopause.
// - M. Deng, G. Mace (2008), J. Appl. Meteor. Climatol. 47, 3221, https://kcg.chpc.utah.edu/group_page/2008jamc1949.pdf, Table 1: the
//   median and the most frequent optical depth are 0.2 to 0.4, the mean is over 2, because anvils of storms are in it.
// Fallstreaks: D. Atlas, Z. Wang, D. Duda (2006), J. Appl. Meteor. Climatol. 45, 5-19,
// https://www.satcorps.smce.nasa.gov/site/doc-library/146-atlas_JAMC2006.pdf, a lidar in Maryland: 2 km wide, 2 km high, heads 1 to 2 km wide,
// optical depth 0.35 on average and 0.8 to 2 in the middle of a streak.
// On the day of the outbreak of 3 May 1999 a thick veil of cirrus lay over western Oklahoma, and the first supercell grew in a gap of it:
// R. Thompson, R. Edwards (2000), Weather and Forecasting 15, 682-699, https://spc.noaa.gov/publications/thompson/3may99/waf.htm.

/** Where it is and what it looks like from above. Lengths in m. */
export const cirrusField = {
  belowTropopause: 2000, // TUNE, the middle of the layer: 10 km for a generated day, between the means of spring and of summer
  heights: [8000, 12_000], // TUNE, for soundings with an unusual tropopause
  /** Share of the sky with ice in it. The day has no moisture that would tell: that of a generated day is the same at this height for all of them. So the seed decides.
   * Real days without any cirrus are left out: it is there only about a quarter of the time.
   */
  cover: [0.4, 0.65], // TUNE
  cells: 512, // TUNE, of the map along each side
  tile: [204_800, 81_920], // TUNE, along the wind and across it, after which the map repeats
  /** Ice falls out of small heads and is left behind as long streaks. The heads stand in groups. */
  streaks: {
    groups: 40, heads: [3, 10], strands: 4, // TUNE, the last for each head
    apart: [1500, 4200], // TUNE, across the wind, between two heads of a group
    stagger: 9000, // TUNE, along the wind
    length: [14_000, 52_000], // TUNE. Up to 60 km were seen from a satellite: R. Worthington (2002), Ann. Geophys. 20, 711-715
    width: [260, 900], // TUNE, standard deviation across a strand at its end, so 0.6 to 2.1 km between the places with half of the ice
    bend: 5000, // TUNE, how far the end lies aside
    strength: [0.15, 0.75], // TUNE
  },
} as const;

export const cirrusDrawing = {
  /**
   * Mean cosine of the angle of scattering: 0.750 for rough ice crystals, the model that fits the measurements in clouds best, E. Järvinen et al.
   * (2018), Atmos. Chem. Phys. 18, 15767-15781, https://doi.org/10.5194/acp-18-15767-2018. Such crystals make no halo.
   */
  asymmetry: 0.75,
  /** Share of the light that goes to all sides evenly. The rest goes forward, so that the mean stays. Rough crystals send more aside and back than one term gives. */
  even: 0.1, // TUNE
  /** Toward the sun it would be brighter than the rim of the anvil. This share is left between these cosines. */
  glow: { toSun: [0.5, 0.95], share: 0.35 }, // TUNE
  /** The same for the pink of dusk: the share of the sunlight with the sun as low as the first value, degrees. From the second on it is all of it. */
  dusk: { elevations: [0, 5], share: 0.88 }, // TUNE
  /** Optical depth, seen from straight below, of the smooth veil and of the strongest streak. */
  veil: 0.13, // TUNE
  streak: 0.6, // TUNE
  soft: 0.5, // TUNE, over how much of the noise for the clearings the ice begins
  /** The clearings come from the same map, read this much larger, so that the two never repeat together. */
  larger: 1.83, // TUNE
  bent: 7000, // TUNE, m, how far the larger map pushes the streaks aside, so that they are not parallel
  thickest: 4, // TUNE, the most times that a flat ray goes through the layer
  farthest: [120_000, 230_000], // TUNE, m, between which it fades into the haze
  distanceShare: 0.01, // TUNE, how much its distance counts in the picture put together from several frames, against that of other clouds
  sharp: 0.7, // TUNE, share of the blur that a pixel needs at a flat angle, because the frames are mixed
} as const;
