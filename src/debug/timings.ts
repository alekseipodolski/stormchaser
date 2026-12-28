import { panel as config } from '../config/view';
import type { Backend } from '../render/renderer';
import type { FrameTimer, FrameTiming } from '../render/timing';
import { observedStep, summarize } from '../render/timing-summary';
import { element } from '../game/element';

export interface TimingsOptions {
  readonly timer: FrameTimer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly webGLForced: boolean;
}

export const milliseconds = (time: number | null) => time === null ? 'no data' : `${time.toFixed(2)} ms`;

export function describeStep(step: number): string {
  return step === Infinity ? 'step not known yet' : `step ${step.toFixed(4)} ms or finer`;
}

export function describeBackend({ backend, webGLForced }: Pick<TimingsOptions, 'backend' | 'webGLForced'>): string {
  if (backend === 'webgpu') return 'WebGPU';
  return webGLForced ? 'WebGL 2, chosen in the address' : 'WebGL 2, because WebGPU did not start';
}

/** Shows what the renderer runs on and how long frames take. */
export class Timings {
  readonly element = element('div', { className: 'timings' });
  readonly #options: TimingsOptions;
  /** Frames of the last `config.window` ms. */
  #frames: FrameTiming[] = [];
  #refreshed = -Infinity;
  /** The finest steps seen so far. */
  #cpuStep = Infinity;
  #gpuStep = Infinity;
  #stopListening: (() => void) | null = null;

  constructor(options: TimingsOptions) {
    this.#options = options;
    this.#showTimings();
  }

  /** Nothing is measured while nobody sees it: the measurement draws every part of the picture in a pass of its own. */
  set visible(visible: boolean) {
    this.#stopListening?.();
    this.#stopListening = visible ? this.#options.timer.listen((timing) => this.#add(timing)) : null;
    this.#frames = [];
  }

  #add(timing: FrameTiming): void {
    this.#frames.push(timing);
    if (timing.time - this.#refreshed < config.refresh) return;
    this.#refreshed = timing.time;
    this.#frames = this.#frames.filter(({ time }) => timing.time - time < config.window);
    this.#showTimings();
  }

  #showTimings(): void {
    const { gpuMethod } = this.#options.timer;
    const { interval, longestInterval, cpu, passes } = summarize(this.#frames);
    const measured = this.#frames.flatMap((frame) => frame.passes);
    this.#cpuStep = Math.min(this.#cpuStep, observedStep(measured.map((pass) => pass.cpu)) ?? Infinity);
    this.#gpuStep = Math.min(this.#gpuStep, observedStep(measured.flatMap((pass) => pass.gpu ?? [])) ?? Infinity);

    const facts = {
      'Renderer': describeBackend(this.#options),
      'Frame interval': interval === null ? 'no data' : `${milliseconds(interval)}, longest ${milliseconds(longestInterval)}`,
      'CPU per frame': milliseconds(cpu),
      'CPU clock': describeStep(this.#cpuStep),
      'GPU timer': gpuMethod ? `${gpuMethod}, ${describeStep(this.#gpuStep)}` : 'unavailable in this browser',
    };
    this.element.replaceChildren(
      element('dl', {}, ...Object.entries(facts).flatMap(([name, value]) =>
        [element('dt', {}, name), element('dd', {}, value)])),
      element('table', {},
        element('tr', {}, ...['Pass', 'CPU', 'GPU'].map((title) => element('th', {}, title))),
        ...passes.map((pass) => element('tr', {},
          element('td', {}, pass.name),
          element('td', {}, milliseconds(pass.cpu)),
          element('td', {}, gpuMethod ? milliseconds(pass.gpu) : 'unavailable')))),
    );
  }
}
