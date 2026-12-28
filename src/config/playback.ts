// How the storm runs in its own thread, docs/SPEC.md section 10, task 2.1. None of these values changes
// the storm.

export const playback = {
  slice: 20, // TUNE, ms, the worker calculates this long before it looks for a new request
  lead: 0.5, // TUNE, s of real time that the worker stays ahead of the picture
  leastLead: 10, // TUNE, steps of the storm, the same when it plays slowly
  patience: 30, // TUNE, s, a storm that gives no answer for so long has failed. The slowest start is about 1 s on a fast computer
  start: 480, // TUNE, s, where the page begins: at first the storm is above the scene, where there is little wind
} as const;
