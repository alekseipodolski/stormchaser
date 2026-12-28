// The loading screen: a camera that begins to play its tape. docs/SPEC.md, "The loading screen". Drawn by the visual designer, 2026-12-28.

export const loading = {
  /** One point of the signs, px. A window narrower than `small` gets the smaller one. */
  point: { usual: 3, small: 2 }, // TUNE
  small: 760, // TUNE, px
  opacity: 0.85, // TUNE, of the triangle, the row and the date
  /** Darkness of the soft shade under them while they lie over the storm, at the edge of the picture and halfway up. */
  shade: [0.374, 0.297], // TUNE
  ground: { blue: '#1d17a6', clean: '#12181c' }, // TUNE
  /** How many rectangles of the row each finished step lights. */
  row: { code: 1, scene: 2, storm: 3, shaders: 12, picture: 2 }, // TUNE
  /** Shaders of the usual page. The real number is known only when the storm is there, and the row would go back then. */
  shaders: 37,
  /** ms after the picture runs. */
  fade: 300, // TUNE, the ground without blocks: for reduced motion and for the clean look
  signs: 1400, // TUNE, the triangle and the date go
  end: 1500, // TUNE, the controls come
  /** Rows of pixels of the layer with the blocks and of the kept picture. */
  lines: 720, // TUNE
} as const;

/**
 * How the blue breaks up, course "A6" of the sketches; the author, 2026-12-28. Its flashes were counted for exactly these values, so a change
 * needs a new count. Rows of blocks, 60 in the picture, come band by band; shifts are in halves of a block.
 */
export const course = {
  /** ms: only then something changes. The last one is the end. */
  jumps: [0, 67, 133, 167, 200, 234, 267, 333, 367, 433, 500, 534, 600, 767, 800, 833], // TUNE
  /** First row, when it comes and when it is right, how far it lies aside until then, and where from 0 to 1 across it begins to be late. */
  bands: [
    [0, 67, 133, 0, 1], [9, 67, 600, 7, 0.35], [11, 67, 167, 0, 1], [20, 0, 267, 5, 0.72], [33, 333, 800, -9, 0.1], [34, 0, 333, 0, 1],
    [37, 333, 500, 4, 0.5], [38, 200, 333, 0, 1], [45, 500, 767, 11, 0.3], [48, 200, 367, 0, 0.8], [56, 500, 833, -6, 0.2], [57, 333, 433, 0, 1],
  ], // TUNE
} as const;
