import { describe, expect, it } from 'bun:test';
import type { FrameTiming } from '../src/render/timing';
import { describeDistribution, estimateRefresh, observedStep, summarize } from '../src/render/timing-summary';

function frame(interval: number | null, cpu: number, passes: FrameTiming['passes'] = []): FrameTiming {
  return { frame: 0, time: 0, interval, cpu, passes };
}

describe('summary of frames', () => {
  it('averages the frames and finds the longest interval', () => {
    expect(summarize([frame(null, 1), frame(10, 2), frame(30, 6)]))
      .toMatchObject({ frames: 3, interval: 20, longestInterval: 30, cpu: 3 });
  });

  it('has no numbers without frames', () => {
    expect(summarize([])).toEqual({ frames: 0, interval: null, longestInterval: null, cpu: null, passes: [] });
  });

  it('averages each pass over the frames that have it', () => {
    const { passes } = summarize([
      frame(10, 1, [{ name: 'light', cpu: 4, gpu: 8 }, { name: 'scene', cpu: 1, gpu: 2 }]),
      frame(10, 1, [{ name: 'scene', cpu: 3, gpu: 4 }]),
    ]);
    expect(passes).toEqual([{ name: 'light', cpu: 4, gpu: 8 }, { name: 'scene', cpu: 2, gpu: 3 }]);
  });

  it('leaves lost GPU times out instead of counting them as zero', () => {
    const lost = { name: 'scene', cpu: 1, gpu: null };
    expect(summarize([frame(10, 1, [lost]), frame(10, 1, [{ ...lost, gpu: 4 }])]).passes[0]?.gpu).toBe(4);
    expect(summarize([frame(10, 1, [lost])]).passes[0]?.gpu).toBeNull();
  });
});

describe('observed step of a clock', () => {
  it('is the smallest difference between two times', () => {
    expect(observedStep([0.196608, 0.65536, 0.131072, 0.131072])).toBeCloseTo(0.065536, 9);
  });

  it('ignores rounding errors', () => {
    expect(observedStep([0.1, 0.10000000149, 0.3])).toBeCloseTo(0.2, 6);
  });

  it('is unknown until two times differ', () => {
    expect(observedStep([])).toBeNull();
    expect(observedStep([0.1, 0.1])).toBeNull();
  });
});

describe('distribution', () => {
  it('gives percentiles that are values of the sample', () => {
    const values = Array.from({ length: 200 }, (_, i) => 200 - i); // 200…1
    expect(describeDistribution(values)).toEqual({ mean: 100.5, median: 100, p95: 190, p99: 198, max: 200 });
  });

  it('works for one value and is missing without values', () => {
    expect(describeDistribution([7])).toEqual({ mean: 7, median: 7, p95: 7, p99: 7, max: 7 });
    expect(describeDistribution([])).toBeNull();
  });
});

/** Frame times with the given intervals between them. */
const times = (...intervals: number[]) => intervals.reduce((all, interval) => [...all, (all.at(-1) ?? 0) + interval], [100]);

describe('refresh of the display', () => {
  it('is not spoiled by late frames', () => {
    expect(estimateRefresh(times(8, 8, 8, 24, 8, 16, 2, 8))).toBeCloseTo(8);
  });

  it('is averaged when the browser rounds the time', () => {
    expect(estimateRefresh(times(8, 8, 9, 8, 8, 9))).toBeCloseTo(8.333);
  });

  it('is unknown without two frames', () => {
    expect(estimateRefresh([])).toBeNull();
    expect(estimateRefresh([5])).toBeNull();
  });
});
