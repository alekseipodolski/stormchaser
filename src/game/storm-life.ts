import type { DayIndices } from '../atmosphere/types';
import { buildTimeline, stepsPerSecond } from '../storm/timeline';
import type { Phase } from '../storm/types';

/** What happens in a storm from its beginning to its end. Times are seconds from the start. */
export interface StormLife {
  readonly end: number;
  /** The storm lives on after `end`. */
  readonly isCutOff: boolean;
  readonly phases: readonly { readonly phase: Phase; readonly start: number; readonly end: number }[];
  /** `end` is after the rope stage. */
  readonly tornadoes: readonly { readonly start: number; readonly strongest: number; readonly end: number }[];
}

const seconds = (steps: number) => steps / stepsPerSecond;

/** Takes about 5 ms for a storm of 5 hours. */
export function lifeOf(indices: DayIndices, seed: number): StormLife {
  const { end, cutOff, phases, tornadoes } = buildTimeline(indices, seed);
  return {
    end: seconds(end),
    isCutOff: cutOff,
    phases: phases.map((span) => ({ phase: span.phase, start: seconds(span.start), end: seconds(span.end) })),
    tornadoes: tornadoes.map((span) => ({ start: seconds(span.start), strongest: seconds(span.strongest), end: seconds(span.end) })),
  };
}
