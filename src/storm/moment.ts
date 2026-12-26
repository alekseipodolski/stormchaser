import type { DayIndices, Vec2 } from '../atmosphere/types';
import type { CirrusField } from './cirrus';
import type { CloudField } from './cloud';
import type { CumulusField } from './cumulus';
import type { StormState, TornadoState } from './types';
import type { WindField } from './wind';

// What the page knows about a storm that runs in another thread, docs/SPEC.md section 10, task 2.1.

/** What does not change during a run. A new run is a new object. */
export interface StormRun {
  readonly seed: number;
  readonly indices: DayIndices;
  readonly wrapped: boolean;    // the tornado is wrapped in rain
  readonly melting: number;     // m over the ground, where the air of the day has 0 °C
  readonly wind: WindField;     // with `windFrame` and `windAt` it gives the wind on the page too
  readonly cloud: CloudField;   // with `cloudFrame` and `cloudAt` it gives the cloud
  readonly cumulus: CumulusField;   // the small clouds around the storm
  readonly cirrus: CirrusField; // the thin ice cloud high above
}

/** The precipitation of one minute of the storm. The next minute is a new object. */
export interface MapPair {
  readonly minute: number;
  readonly data: Uint16Array<ArrayBuffer>;    // see `packMaps`
}

/** The storm at any moment, also between two steps. */
export interface StormMoment {
  readonly run: StormRun;
  readonly state: StormState;
  readonly maps: MapPair;
  readonly mapShare: number;    // of the second map of the pair, 0..1
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const mixPair = (from: Vec2, to: Vec2, share: number): Vec2 => [mix(from[0], to[0], share), mix(from[1], to[1], share)];

/**
 * The state between two steps that follow each other. Whatever changes at once keeps its value until `next`: the phase, the
 * cycle, and whether there is a tornado. So `phaseProgress` never runs back from 1 to 0. Speeds, radii and places have no
 * jumps between steps and always move on.
 */
export function stateBetween(last: StormState, next: StormState, share: number): StormState {
  if (share <= 0) return last;
  if (share >= 1) return next;
  const pos = mixPair(last.pos, next.pos, share);
  const samePhase = last.phase === next.phase && last.cycle === next.cycle;
  return {
    time: mix(last.time, next.time, share),
    phase: last.phase,
    phaseProgress: samePhase ? mix(last.phaseProgress, next.phaseProgress, share) : last.phaseProgress,
    cycle: last.cycle,
    pos,
    motion: mixPair(last.motion, next.motion, share),
    mesoV: mix(last.mesoV, next.mesoV, share),
    mesoR: mix(last.mesoR, next.mesoR, share),
    rfd: mix(last.rfd, next.rfd, share),
    tornado: last.tornado && tornadoBetween(last.tornado, next.tornado, share, pos),
  };
}

function tornadoBetween(last: TornadoState, next: TornadoState | null, share: number, pos: Vec2): TornadoState {
  if (!next) return { ...last, pos }; // it ends with `next`, and until then it stays under the storm
  return {
    pos: mixPair(last.pos, next.pos, share),
    topOffset: mixPair(last.topOffset, next.topOffset, share),
    vm: mix(last.vm, next.vm, share),
    rm: mix(last.rm, next.rm, share),
    base: mix(last.base, next.base, share),
  };
}
