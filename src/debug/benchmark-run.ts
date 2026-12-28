import { benchmark as config } from '../config/benchmark';
import { placeCamera } from '../render/coordinates';
import { describeAdapter } from '../render/renderer';
import type { FrameTiming } from '../render/timing';
import { estimateRefresh } from '../render/timing-summary';
import { createView } from '../render/view';
import type { BenchmarkPlan, BenchmarkResult } from './benchmark-report';
import { recordFlightStorm } from './benchmark-storm';
import { flyover } from './flyover';

/** Something happened that makes the numbers meaningless. The message tells the user what. */
export class SpoiledRunError extends Error {}

export interface BenchmarkRunOptions {
  readonly plan: BenchmarkPlan;
  readonly webGLForced: boolean;
  /** Called about once a second with a line for the user. */
  readonly onProgress: (text: string) => void;
}

/**
 * Creates the scene in the container, flies the camera and measures. Stops and throws SpoiledRunError as soon as
 * the run is spoiled, so there are never results of a spoiled run.
 */
export async function runBenchmark(container: HTMLElement, options: BenchmarkRunOptions): Promise<BenchmarkResult> {
  const spoiled = Promise.withResolvers<never>();
  const spoil = (reason: string) => spoiled.reject(new SpoiledRunError(reason));
  const stopWatching = watchPage(spoil);
  try {
    return await Promise.race([measure(container, options, spoil, spoiled.promise), spoiled.promise]);
  } finally {
    stopWatching();
  }
}

/** Calls back when the user does something that changes how the browser draws. Returns a function that stops it. */
function watchPage(spoil: (reason: string) => void): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const resized = () => spoil('The window size or zoom changed during the run.');
  document.addEventListener('visibilitychange', () => spoil('The tab was hidden during the run.'), { signal });
  addEventListener('resize', resized, { signal });
  // Moving to a screen with another pixel ratio fires no resize event.
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', resized, { signal });
  return () => controller.abort();
}

async function measure(
  container: HTMLElement,
  { plan, webGLForced, onProgress }: BenchmarkRunOptions,
  spoil: (reason: string) => void,
  spoiled: Promise<never>,
): Promise<BenchmarkResult> {
  onProgress('Checking the display…');
  const refreshInterval = estimateRefresh(await emptyFrames(config.refreshProbe * 1000));

  onProgress('Warming up…');
  const view = await createView(container, {
    forceWebGL: webGLForced,
    size: config.size,
    cloud: plan.cloud,
    onProblem: (problem) => spoil(problem === 'lost'
      ? 'The graphics device stopped working during the run.'
      : 'The graphics device reported an error, so part of the picture may be missing.'),
  });
  spoiled.catch(() => view.renderer.setAnimationLoop(null));

  const stormAt = recordFlightStorm(plan.duration);
  /** `share` of the flight. The storm depends only on it, like the camera, and not on a worker. */
  const fly = (share: number) => {
    placeCamera(view.camera, flyover(share));
    const { moment, origin } = stormAt(share);
    view.show(moment, origin);
  };
  const warmUp = plan.warmUp * 1000;
  const duration = plan.duration * 1000;
  let warmUpStart: number | null = null;
  let start: number | null = null;
  let drawn = 0;
  let secondsLeft = Infinity;
  const frames: FrameTiming[] = [];
  const flown = Promise.withResolvers<void>();
  const drained = Promise.withResolvers<void>();

  view.timer.listen((timing) => {
    if (start === null || timing.time < start || timing.time - start >= duration) return;
    frames.push(timing);
    if (secondsLeft === 0 && frames.length === drawn) drained.resolve();
  });

  view.onFrame((_, time) => {
    if (!view.isReady) {
      fly(0); // the shaders of the cloud are built for a moment of the storm
      return;
    }
    warmUpStart ??= time;
    if (start === null && time - warmUpStart < warmUp) {
      fly((time - warmUpStart) / warmUp);
      return;
    }
    start ??= time;
    const elapsed = time - start;
    fly(Math.min(elapsed / duration, 1));
    if (elapsed < duration) drawn++;
    // Changing the text makes the browser lay it out again, so it does not change with every frame.
    const left = Math.max(Math.ceil((duration - elapsed) / 1000), 0);
    if (left === secondsLeft) return;
    secondsLeft = left;
    if (left > 0) onProgress(`Measuring, ${left} s left`);
    else flown.resolve();
  });

  await flown.promise;
  // The GPU times of the last frames come only while new frames are drawn, so the loop goes on until they are here.
  onProgress('Reading the last GPU times…');
  if (frames.length === drawn) drained.resolve();
  await Promise.race([drained.promise, new Promise((resolve) => setTimeout(resolve, config.drainTimeout * 1000))]);
  await view.renderer.setAnimationLoop(null);

  const { width, height } = view.canvas;
  return {
    backend: view.backend,
    webGLForced,
    adapter: describeAdapter(view.renderer),
    gpuMethod: view.timer.gpuMethod,
    drawingBuffer: { width, height },
    refreshInterval,
    plan,
    start: start ?? 0,
    drawn,
    frames,
  };
}

const nextFrame = () => new Promise<number>((resolve) => void requestAnimationFrame(resolve));

/** Times of the frames that the browser gives to a page that draws nothing, ms. */
async function emptyFrames(duration: number): Promise<number[]> {
  const times: number[] = [];
  const start = await nextFrame();
  let time = start;
  while (time - start < duration) {
    times.push(time);
    time = await nextFrame(); // oxlint-disable-line no-await-in-loop
  }
  return times;
}
