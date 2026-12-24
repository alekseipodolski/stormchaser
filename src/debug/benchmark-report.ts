import { benchmark as config, passBudget } from '../config/benchmark';
import type { Backend } from '../render/renderer';
import { describeDistribution, isOneRefresh, observedStep } from '../render/timing-summary';
import type { Distribution } from '../render/timing-summary';
import type { FrameTiming, GpuTimingMethod } from '../render/timing';
import type { Build } from './build';
import { isCloudDrawn } from './field-options';

/** Everything that a finished run has measured. Times in ms unless a name says otherwise. */
export interface BenchmarkResult {
  readonly backend: Backend;
  readonly webGLForced: boolean;
  readonly adapter: Readonly<Record<string, string | boolean>>;
  readonly gpuMethod: GpuTimingMethod | null;
  /** Real size of the drawing buffer, px. */
  readonly drawingBuffer: { readonly width: number; readonly height: number };
  readonly refreshInterval: number | null;
  readonly plan: BenchmarkPlan;
  /** Frame time at which the measured flight began. */
  readonly start: number;
  /** How many frames the measured flight drew. */
  readonly drawn: number;
  /** Timings of those frames in any order. Fewer than `drawn` if some never came. */
  readonly frames: readonly FrameTiming[];
}

export interface BenchmarkPlan {
  /** s */
  readonly duration: number;
  /** s */
  readonly warmUp: number;
  /** false leaves out the cloud, the most expensive part, to try the page out or to see what it costs. */
  readonly cloud: boolean;
}

/** What the report says about the page and the browser. */
export interface Environment {
  readonly build: Build;
  readonly date: Date;
  readonly userAgent: string;
  readonly pixelRatio: number;
}

/** `?benchmark` opens the benchmark instead of the scene. */
export function isBenchmark(search: string): boolean {
  return new URLSearchParams(search).has('benchmark');
}

/** `?seconds=2` flies the same path faster, to try the page out. It cannot make the run longer. `?cloud=0` as in the scene. */
export function planBenchmark(search: string): BenchmarkPlan {
  const seconds = Number(new URLSearchParams(search).get('seconds'));
  const duration = seconds > 0 && seconds < config.duration ? seconds : config.duration;
  return { duration, warmUp: config.warmUp * duration / config.duration, cloud: isCloudDrawn(search) };
}

const round = (value: number) => Number(value.toFixed(4));

function distribution(values: readonly (number | null)[]): Distribution | null {
  const known = describeDistribution(values.filter((value) => value !== null));
  return known && {
    mean: round(known.mean),
    median: round(known.median),
    p95: round(known.p95),
    p99: round(known.p99),
    max: round(known.max),
  };
}

export type BenchmarkReport = ReturnType<typeof buildReport>;

/** The report as it goes into the file. It has no verdict: only what was measured, how, and what the numbers mean. */
export function buildReport(result: BenchmarkResult, { build, date, userAgent, pixelRatio }: Environment) {
  const { plan, gpuMethod, refreshInterval } = result;
  const frames = result.frames.toSorted((a, b) => a.frame - b.frame);
  const intervals = frames.map(({ interval }) => interval);
  const passNames = [...new Set(frames.flatMap(({ passes }) => passes.map(({ name }) => name)))];
  const passes = passNames.map((name) => {
    const samples = frames.map((frame) => frame.passes.find((pass) => pass.name === name));
    return {
      name,
      cpu: samples.map((sample) => sample?.cpu ?? null),
      gpu: samples.map((sample) => sample?.gpu ?? null),
      lost: gpuMethod ? samples.filter((sample) => sample?.gpu === null).length : null,
    };
  });
  const step = (times: readonly (number | null)[]) => {
    const observed = observedStep(times.filter((time) => time !== null));
    return observed && round(observed);
  };
  const known = intervals.filter((interval) => interval !== null);
  const fitted = refreshInterval && known.filter((interval) => isOneRefresh(interval, refreshInterval)).length;

  return {
    kind: 'stormchaser-benchmark',
    schemaVersion: 1,
    notes: [
      'Times are in ms unless a name says otherwise.',
      'The browser waits for the display, so frameInterval is not shorter than display.refreshInterval however simple '
        + 'the scene is. An interval equal to it says only that the frame fitted. For the cost, read the passes.',
      'CPU time is what JavaScript spent preparing the frame or the pass. It says nothing about the GPU.',
      gpuMethod === 'timestamp-query'
        ? 'GPU time of a pass is measured from its start to its end. Passes may overlap, so the times do not have to add up.'
        : gpuMethod
          ? 'GPU time of a pass is the time the GPU spent on its commands.'
          : 'The browser has no GPU timer, so there are no GPU times.',
      'The browser rounds its clocks; observedStep is the smallest difference seen between two times.',
    ],
    build,
    date: date.toISOString(),
    /** The path was flown faster than in a full run, so the numbers cannot be compared with one. */
    shortened: plan.duration < config.duration,
    cloud: plan.cloud,
    durationSeconds: plan.duration,
    warmUpSeconds: round(plan.warmUp),
    backend: result.backend,
    webGLForced: result.webGLForced,
    drawingBuffer: result.drawingBuffer,
    pixelRatio,
    display: {
      refreshInterval: refreshInterval && round(refreshInterval),
      refreshRateHz: refreshInterval && Number((1000 / refreshInterval).toFixed(1)),
    },
    userAgent,
    adapter: result.adapter,
    cpuTimer: { observedStep: step(passes.flatMap(({ cpu }) => cpu)) },
    gpuTimer: gpuMethod && { method: gpuMethod, observedStep: step(passes.flatMap(({ gpu }) => gpu)) },
    frameCount: result.drawn,
    /** Frames that were drawn but whose timings never came. They are missing from everything below. */
    framesWithoutTimings: result.drawn - frames.length,
    frameInterval: distribution(intervals),
    /** Share of the intervals that are one refresh long, 0..1. */
    intervalsAtRefresh: fitted === null || known.length === 0 ? null : round(fitted / known.length),
    cpuPerFrame: distribution(frames.map(({ cpu }) => cpu)),
    passes: passes.map(({ name, cpu, gpu, lost }) => ({
      name,
      budget: passBudget[name] ?? null,
      cpu: distribution(cpu),
      gpu: distribution(gpu),
      lostGpuSamples: lost,
    })),
    /** Every measured frame, one array per value. `time` is counted from the start of the flight. */
    raw: {
      time: frames.map(({ time }) => round(time - result.start)),
      interval: intervals.map((interval) => interval && round(interval)),
      cpu: frames.map(({ cpu }) => round(cpu)),
      ...Object.fromEntries(passes.flatMap(({ name, cpu, gpu }) => [
        [`${name} cpu`, cpu.map((time) => time && round(time))],
        [`${name} gpu`, gpu.map((time) => time && round(time))],
      ])),
    },
  };
}

/** The text of the file: readable at the top, with each array of raw values on one line at the end. */
export function formatReport({ raw, ...summary }: BenchmarkReport): string {
  const columns = Object.entries(raw).map(([name, values]) => `    ${JSON.stringify(name)}: ${JSON.stringify(values)}`);
  return `${JSON.stringify(summary, null, 2).slice(0, -2)},\n  "raw": {\n${columns.join(',\n')}\n  }\n}\n`;
}

export function reportFileName({ backend, date, shortened, cloud }: BenchmarkReport): string {
  const time = date.slice(0, 19).replaceAll(':', '-');
  return `stormchaser-benchmark-${backend}${shortened ? '-shortened' : ''}${cloud ? '' : '-without-cloud'}-${time}Z.json`;
}
