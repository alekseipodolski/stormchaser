// Values of the storm viewer. All of them are TUNE, except the colors with a source.

/** A color for each range of values: from `from` up to the next one. Below the first one nothing is drawn. */
export interface ColorScale {
  readonly name: string;
  readonly unit: string;
  readonly bands: readonly { readonly from: number; readonly color: string }[];
}

const bands = (first: number, step: number, colors: readonly string[]) =>
  colors.map((color, i) => ({ from: first + i * step, color }));

/** The usual colors of the US weather service, as in the table NWSReflectivity of MetPy 1.7.1. From 75 dBZ white, not black. */
export const reflectivityScale: ColorScale = {
  name: 'Reflectivity',
  unit: 'dBZ',
  bands: bands(5, 5, [
    '#00ecec', '#01a0f6', '#0000f6', '#00ff00', '#00c800', '#009000', '#ffff00', '#e7c000', '#ff9000', '#ff0000', '#d60000',
    '#c00000', '#ff00ff', '#9955c9', '#ffffff',
  ]),
};

/** The colormap inferno of matplotlib: the stronger the wind, the lighter the color. */
export const windScale: ColorScale = {
  name: 'Wind speed',
  unit: 'm/s',
  bands: [
    { from: 5, color: '#160b39' }, // TUNE, the limits of all bands
    { from: 10, color: '#420a68' },
    { from: 15, color: '#6a176e' },
    { from: 20, color: '#932667' },
    { from: 25, color: '#bc3754' },
    { from: 30, color: '#dd513a' },
    { from: 40, color: '#f37819' },
    { from: 50, color: '#fca50a' },
    { from: 65, color: '#f6d746' },
    { from: 80, color: '#fcffa4' },
  ],
};

/** Green toward the radar and red away from it, as on weather radars. The stronger, the lighter. */
export const radialScale: ColorScale = {
  name: 'Radial velocity',
  unit: 'm/s',
  bands: [
    { from: -Infinity, color: '#dcffe2' }, // TUNE, all of them
    { from: -60, color: '#86f39b' },
    { from: -45, color: '#2fd853' },
    { from: -30, color: '#14a236' },
    { from: -20, color: '#0d7427' },
    { from: -10, color: '#0a4a1b' },
    { from: -3, color: '#42484e' },
    { from: 3, color: '#560f0f' },
    { from: 10, color: '#8a1616' },
    { from: 20, color: '#c42424' },
    { from: 30, color: '#f04f40' },
    { from: 45, color: '#ff9c8c' },
    { from: 60, color: '#ffe0da' },
  ],
};

/** Phases on the time line. Neighbors differ in lightness, and the page names the phase in words. */
export const phaseColors = {
  tower: '#4a5661', // TUNE
  organizing: '#5f7687', // TUNE
  rfd: '#8a6a24', // TUNE
  tornado: '#cf3238', // TUNE
  rope: '#9c3f4a', // TUNE
  decay: '#39424a', // TUNE
} as const;

export const viewer = {
  heights: [10, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10_000], // TUNE, m, of the layers
  startHeight: 500, // TUNE, m
  speeds: [1, 10, 30, 60, 120, 300], // TUNE, seconds of the storm per second
  startSpeed: 60, // TUNE
  /** Widths of the square that each button fits into the map. */
  extents: {
    storm: { size: 70_000, offset: [15_000, 10_000] }, // TUNE, m, the forward flank lies northeast of the mesocyclone
    mesocyclone: { size: 16_000, offset: [0, 0] }, // TUNE, m
    tornado: { size: 2000, offset: [0, 0] }, // TUNE, m
  },
  pathMargin: 8000, // TUNE, m, around the track when the whole path is shown
  scale: { min: 0.5, max: 500 }, // TUNE, m per CSS pixel
  zoomStep: 1.4, // TUNE, of a key or a button
  wheelRate: 0.0015, // TUNE, change of ln(scale) per wheel pixel
  panStep: 60, // TUNE, px, of an arrow key
  cell: 4, // TUNE, CSS pixels, one value of the colored layer
  arrowSpacing: 46, // TUNE, px, at least
  longestArrow: 70, // TUNE, px
  arrowSpeeds: [10, 15, 20, 30, 40, 60, 80, 120, 160, 240], // TUNE, m/s, that the longest arrow can stand for
  minCircle: 5, // TUNE, px, a smaller tornado is drawn as a triangle
  budget: 12, // TUNE, ms of calculation per frame of the page
  jump: 60, // TUNE, s, from here on a change of time counts as a jump, and the page says that it is computing
  radarDistance: 50_000, // TUNE, m, south of the middle of the path
  longestRun: 8, // TUNE, h, a storm that lives longer is cut off
  trackStep: 10, // TUNE, s, between the points of the track
  seedsToSearch: 500, // TUNE, for the next seed with a tornado
} as const;
