import { GPUTimer } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';

/**
 * How the GPU time is measured. `timestamp-query` (WebGPU) gives the time from the start of the pass to its end,
 * `EXT_disjoint_timer_query_webgl2` (WebGL 2) the time that the GPU spent on the commands of the pass.
 */
export type GpuTimingMethod = 'timestamp-query' | 'EXT_disjoint_timer_query_webgl2';

export interface PassTiming {
  readonly name: string;
  /** Time that the CPU spent preparing the pass, ms. Says nothing about the GPU. */
  readonly cpu: number;
  /** ms, or null if the browser has no GPU timer or this measurement was lost. */
  readonly gpu: number | null;
}

export interface FrameTiming {
  /** Number of the frame, counted from the start of the page. A gap means that a frame was not measured. */
  readonly frame: number;
  /** Time of the frame on the page clock, ms. */
  readonly time: number;
  /** Time since the previous frame, ms, or null if there was none or the page was hidden in between. */
  readonly interval: number | null;
  /** Time that the CPU spent on the whole frame, ms. */
  readonly cpu: number;
  /** In drawing order. */
  readonly passes: readonly PassTiming[];
}

/** Measures frames and their named passes. While nobody listens it only calls the drawing functions. */
export class FrameTimer {
  /** null if the browser has no GPU timer: then `gpu` is null in every pass. */
  readonly gpuMethod: GpuTimingMethod | null;
  readonly #gpuTimer: GPUTimer;
  readonly #listeners = new Set<(timing: FrameTiming) => void>();
  #frame = 0;
  /** Passes of the frame being measured. */
  #passes: Promise<PassTiming>[] | null = null;

  /** The renderer has to be started. */
  constructor(renderer: WebGPURenderer) {
    const method = 'isWebGPUBackend' in renderer.backend ? 'timestamp-query' : 'EXT_disjoint_timer_query_webgl2';
    // three.js uses the name of the WebGPU feature for the WebGL extension too.
    this.gpuMethod = renderer.hasFeature('timestamp-query') ? method : null;
    this.#gpuTimer = new GPUTimer(renderer);
  }

  /**
   * Calls the listener with every frame, a few frames late: the GPU results are read when they are ready, so that
   * the frame loop never waits for them. Returns a function that stops the measurement.
   */
  listen(listener: (timing: FrameTiming) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** Whether the frame being drawn is measured. */
  get active(): boolean {
    return this.#passes !== null;
  }

  /** Draws a frame. `time` and `interval` are the same as in FrameTiming. */
  frame(time: number, interval: number | null, draw: () => void): void {
    const frame = this.#frame++;
    if (this.#listeners.size === 0) {
      draw();
      return;
    }
    const pending: Promise<PassTiming>[] = [];
    this.#passes = pending;
    const start = performance.now();
    try {
      draw();
    } finally {
      this.#passes = null;
    }
    const cpu = performance.now() - start;
    void Promise.all(pending).then((passes) => {
      for (const listener of this.#listeners) listener({ frame, time, interval, cpu, passes });
    });
  }

  /**
   * Draws a pass inside `frame`: one or several calls of the renderer. Passes follow one another and may not be
   * nested, and a frame has each name once. Objects drawn by the same call of the renderer cannot be timed separately.
   */
  pass(name: string, draw: () => void): void {
    if (!this.#passes) {
      draw();
      return;
    }
    this.#gpuTimer.begin();
    const start = performance.now();
    let result;
    try {
      draw();
    } finally {
      result = this.#gpuTimer.end();
    }
    const cpu = performance.now() - start;
    // WebGPU allows timestamps to go backwards, for example when the GPU changes its clock rate.
    this.#passes.push(result.then((gpu) => ({ name, cpu, gpu: gpu && gpu.delta >= 0 ? gpu.delta : null })));
  }
}
