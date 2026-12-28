import { describe, expect, it } from 'bun:test';
import { benchmark as config, passBudget } from '../src/config/benchmark';
import { buildReport, formatReport, isBenchmark, planBenchmark, reportFileName } from '../src/debug/benchmark-report';
import type { BenchmarkResult } from '../src/debug/benchmark-report';
import type { FrameTiming } from '../src/render/timing';

const frame = (number: number, interval: number, gpu: number | null, name = 'scene'): FrameTiming =>
  ({ frame: number, time: 1000 + number * 10, interval, cpu: 2, passes: [{ name, cpu: 1, gpu }] });

const environment = {
  build: { commit: 'abc', dirty: false, devServer: false },
  date: new Date('2026-12-24T10:11:12.345Z'),
  userAgent: 'Test browser',
  pixelRatio: 2,
};

function report(frames: FrameTiming[], result: Partial<BenchmarkResult> = {}) {
  return buildReport({
    backend: 'webgpu',
    webGLForced: false,
    adapter: { vendor: 'test' },
    gpuMethod: 'timestamp-query',
    drawingBuffer: { width: 1920, height: 1080 },
    refreshInterval: 10,
    plan: planBenchmark(''),
    start: 1000,
    drawn: frames.length,
    frames,
    ...result,
  }, environment);
}

describe('address', () => {
  it('opens the benchmark', () => {
    expect(isBenchmark('?benchmark')).toBe(true);
    expect(isBenchmark('?renderer=webgl&benchmark')).toBe(true);
    expect(isBenchmark('?renderer=webgl')).toBe(false);
  });

  it('can only shorten the run', () => {
    const full = { duration: config.duration, warmUp: config.warmUp, cloud: true };
    for (const seconds of ['', '0', '-1', 'long', '30', '3000', 'Infinity']) {
      expect(planBenchmark(`?benchmark&seconds=${seconds}`)).toEqual(full);
    }
    expect(planBenchmark('?benchmark&seconds=3')).toEqual({ duration: 3, warmUp: config.warmUp / 10, cloud: true });
  });
});

describe('benchmark report', () => {
  it('puts late frames in order and counts time from the start of the flight', () => {
    const { raw, frameCount, framesWithoutTimings } = report([frame(2, 12, 6), frame(1, 10, 4)], { drawn: 3 });
    expect(raw).toEqual({
      'time': [10, 20], 'interval': [10, 12], 'cpu': [2, 2], 'scene cpu': [1, 1], 'scene gpu': [4, 6],
    });
    expect({ frameCount, framesWithoutTimings }).toEqual({ frameCount: 3, framesWithoutTimings: 1 });
  });

  it('counts lost GPU times and leaves them out of the statistics', () => {
    const { passes, raw } = report([frame(0, 10, 4), frame(1, 10, null), frame(2, 10, 0)]);
    expect(passes).toMatchObject([{ name: 'scene', lostGpuSamples: 1, gpu: { mean: 2, max: 4 } }]);
    expect(raw).toMatchObject({ 'scene gpu': [4, null, 0] });
  });

  it('tells a missing GPU timer from lost GPU times', () => {
    const { gpuTimer, passes } = report([frame(0, 10, null)], { gpuMethod: null });
    expect(gpuTimer).toBeNull();
    expect(passes).toMatchObject([{ gpu: null, lostGpuSamples: null }]);
  });

  it('gives a budget only to the passes in the table of the plan', () => {
    expect(report([frame(0, 10, 4)]).passes[0]?.budget).toBeNull();
    expect(report([frame(0, 10, 4, 'cloud')]).passes[0]?.budget).toBe(passBudget['cloud']);
  });

  it('tells how many intervals are only the refresh of the display', () => {
    const frames = [frame(0, 10, 4), frame(1, 10.1, 4), frame(2, 9.9, 4), frame(3, 20, 4)];
    expect(report(frames)).toMatchObject({ intervalsAtRefresh: 0.75, display: { refreshInterval: 10, refreshRateHz: 100 } });
    expect(report(frames, { refreshInterval: null }))
      .toMatchObject({ intervalsAtRefresh: null, display: { refreshInterval: null, refreshRateHz: null } });
  });

  it('marks a shortened run in the data and in the file name', () => {
    const full = report([frame(0, 10, 4)]);
    expect(full).toMatchObject({ shortened: false, durationSeconds: 30 });
    expect(reportFileName(full)).toBe('stormchaser-benchmark-webgpu-2026-12-24T10-11-12Z.json');
    const short = report([frame(0, 10, 4)], { plan: planBenchmark('?seconds=2') });
    expect(short).toMatchObject({ shortened: true, durationSeconds: 2, warmUpSeconds: 0.2 });
    expect(reportFileName(short)).toBe('stormchaser-benchmark-webgpu-shortened-2026-12-24T10-11-12Z.json');
  });

  it('marks a run without the cloud in the data and in the file name', () => {
    const without = report([frame(0, 10, 4)], { plan: planBenchmark('?benchmark&cloud=0') });
    expect(without).toMatchObject({ cloud: false, shortened: false });
    expect(reportFileName(without)).toBe('stormchaser-benchmark-webgpu-without-cloud-2026-12-24T10-11-12Z.json');
  });

  it('is written as JSON with one line per raw array', () => {
    const built = report([frame(0, 10, 4), frame(1, 10, null)]);
    const text = formatReport(built);
    expect(JSON.parse(text)).toEqual(built);
    expect(text).toContain('\n    "scene gpu": [4,null]\n');
  });
});
