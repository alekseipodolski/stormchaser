// The player at the bottom of the page: two bars, for the time of the storm and the time of day. docs/SPEC.md, "The player".

export const player = {
  speeds: [1, 10, 60], // TUNE, seconds of the storm per second
  /** From this speed on the camera goes with the storm. Else it leaves the picture within a minute: at 60 it makes 600 m to 1.4 km per second. */
  followFrom: 60, // TUNE
  /** Minutes since midnight that the bar of the day shows, and all of them. */
  usefulDay: [12 * 60, 21 * 60 + 30], // TUNE, the author, 2026-12-28
  wholeDay: [0, 24 * 60 - 1],
  /** What an arrow key moves, and with Shift. */
  stormStep: { usual: 10, large: 60 }, // TUNE, s
  dayStep: { usual: 1, large: 15 }, // TUNE, min
  /** What comma and period move. */
  lightStep: 5, // TUNE, min
  /** The magnifier shows a tornado with this much before and after it, or this much around the present time. */
  near: { before: 300, after: 180, without: 900 }, // TUNE, s
  /** Another storm opens at the strongest moment of its first tornado, and here if it has none. */
  withoutTornado: 1200, // TUNE, s
  /** The pointer catches the strongest moment of a tornado from this far. */
  catch: 5, // TUNE, px
  /** The bubble names sunset and sunrise with their exact time from this far. */
  signReach: 13, // TUNE, px
  /** So long before and after its strongest moment a tornado is "at its peak". */
  peak: 45, // TUNE, s
  /** Minutes: from here to sunset the light is golden, and so long after it there is dusk. */
  golden: 20 * 60, // TUNE, the author, 2026-12-28
  goldenAtLeast: 43, // TUNE, before a sunset on another date; on May 21 it is the same moment
  dusk: 45, // TUNE
  /** A card is marked while the storm has moved on by no more than this and the camera has stayed. */
  sameMoment: { storm: 120, distance: 5, angle: 15 }, // TUNE, s, m, degrees
  /** The address gets a new time of day when it has not changed for so long. Browsers refuse more than 100 changes in 30 s. */
  addressDelay: 300, // TUNE, ms
  /** While the storm plays, a screen reader gets the time no more often than this. */
  spokenEvery: 10, // TUNE, s
  toast: 2600, // TUNE, ms
  showButton: {
    /** Opacity of its ground, of its text and of a shadow around the text, while it is quiet. */
    ground: 0.45, text: 0.82, shade: 0, // TUNE
    /** It goes away when the pointer has rested so long, but not before the player has been open once. */
    rest: 2500, // TUNE, ms
  },
} as const;
