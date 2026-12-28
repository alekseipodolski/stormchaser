/** When the loading is over, src/game/boot-signals.ts: the storm is drawn, and this many frames in a row came in time. */
export const boot = {
  frames: 12, // TUNE
  longest: 50, // TUNE, ms, a longer frame begins the count anew. Two frames of a display with 40 pictures a second
  slow: 2000, // TUNE, ms after the first picture. Where frames never come in time, the controls come then
} as const;
