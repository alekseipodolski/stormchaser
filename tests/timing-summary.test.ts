import { describe, expect, it } from 'vitest';
import type { FrameTiming } from '../src/render/timing';
import { observedStep, summarize } from '../src/render/timing-summary';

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
