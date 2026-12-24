import type { FrameTiming } from './timing';

export interface PassSummary {
  readonly name: string;
  /** Averages over the frames that have the pass, ms. */
  readonly cpu: number;
  /** null if no frame has a GPU time. */
  readonly gpu: number | null;
}

export interface TimingSummary {
  readonly frames: number;
  /** Average time between frames, ms. null if no frame has it. */
  readonly interval: number | null;
  /** The longest time between frames, ms. */
  readonly longestInterval: number | null;
  /** Average CPU time of a whole frame, ms. null without frames. */
  readonly cpu: number | null;
  /** In the order in which the passes first appear. */
  readonly passes: readonly PassSummary[];
}

const isNumber = (value: number | null) => value !== null;

function average(values: readonly (number | null)[]): number | null {
  const known = values.filter(isNumber);
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0) / known.length;
}

export function summarize(frames: readonly FrameTiming[]): TimingSummary {
  const intervals = frames.map(({ interval }) => interval).filter(isNumber);
  const passes = Map.groupBy(frames.flatMap((frame) => frame.passes), ({ name }) => name);
  return {
    frames: frames.length,
    interval: average(intervals),
    longestInterval: intervals.length === 0 ? null : Math.max(...intervals),
    cpu: average(frames.map(({ cpu }) => cpu)),
    passes: [...passes].map(([name, samples]) => ({
      name,
      cpu: average(samples.map(({ cpu }) => cpu)) ?? 0,
      gpu: average(samples.map(({ gpu }) => gpu)),
    })),
  };
}

/** Differences up to this are rounding errors of the browser clocks, not steps, ms. */
const clockNoise = 5e-5;

/**
 * The smallest difference between two measured times, ms: the real step of the clock is this or finer.
 * Browsers round their timers on purpose and do not say how much. null until two times differ.
 */
export function observedStep(times: readonly number[]): number | null {
  const sorted = times.toSorted((a, b) => a - b);
  let step = Infinity;
  for (const [i, time] of sorted.entries()) {
    const gap = time - (sorted[i - 1] ?? -Infinity);
    if (gap > clockNoise) step = Math.min(step, gap);
  }
  return step === Infinity ? null : step;
}
