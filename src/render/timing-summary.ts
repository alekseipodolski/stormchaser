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

export interface Distribution {
  readonly mean: number;
  readonly median: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}

/** null without values. A percentile is the smallest value that at least this share of the values does not exceed. */
export function describeDistribution(values: readonly number[]): Distribution | null {
  const mean = average(values);
  if (mean === null) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = (share: number) => sorted[Math.max(Math.ceil(sorted.length * share), 1) - 1] ?? NaN;
  return { mean, median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1) };
}

/** Intervals up to this share longer or shorter than one refresh still count as one, because browsers round the time. */
const refreshTolerance = 0.25;

/** Whether the interval between two frames is one refresh long: the later frame was ready in time. */
export function isOneRefresh(interval: number, refresh: number): boolean {
  return Math.abs(interval - refresh) <= refresh * refreshTolerance;
}

/**
 * Time between two refreshes of the display, from the times of frames in which nothing was drawn, all in ms.
 * null if there are too few frames. The average is finer than the median, as some browsers round the frame time to 1 ms.
 */
export function estimateRefresh(times: readonly number[]): number | null {
  const intervals = times.slice(1).map((time, i) => time - (times[i] ?? NaN));
  const median = describeDistribution(intervals)?.median ?? 0;
  return average(intervals.filter((interval) => isOneRefresh(interval, median)));
}
