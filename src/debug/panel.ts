import { panel as config } from '../config/view';
import type { RunSettings } from '../game/run';
import type { Backend } from '../render/renderer';
import type { FrameTimer, FrameTiming } from '../render/timing';
import { observedStep, summarize } from '../render/timing-summary';
import { element } from '../game/element';
import { dayFields, seedField } from './run-fields';

export interface DebugPanelOptions {
  /** The panel changes it in place and then calls `onRunChange`. */
  readonly run: RunSettings;
  readonly onRunChange: () => void;
  readonly timer: FrameTimer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly webGLForced: boolean;
}

/** `?panel=off` opens the page without the panel. */
export function isPanelHidden(search: string): boolean {
  return new URLSearchParams(search).get('panel') === 'off';
}

export const milliseconds = (time: number | null) => time === null ? 'no data' : `${time.toFixed(2)} ms`;

export function describeStep(step: number): string {
  return step === Infinity ? 'step not known yet' : `step ${step.toFixed(4)} ms or finer`;
}

export function describeBackend({ backend, webGLForced }: Pick<DebugPanelOptions, 'backend' | 'webGLForced'>): string {
  if (backend === 'webgpu') return 'WebGPU';
  return webGLForced ? 'WebGL 2, chosen in the address' : 'WebGL 2, because WebGPU did not start';
}

/** Shows what the renderer runs on and how long frames take, and edits the settings of the run. P hides and shows it. */
export class DebugPanel {
  readonly element = element('section', { className: 'debug-panel', hidden: true, ariaLabel: 'Debug panel' });
  readonly #options: DebugPanelOptions;
  readonly #timings = element('div');
  /** Frames of the last `config.window` ms. */
  #frames: FrameTiming[] = [];
  #refreshed = -Infinity;
  /** The finest steps seen so far. */
  #cpuStep = Infinity;
  #gpuStep = Infinity;
  #stopListening: (() => void) | null = null;

  constructor(options: DebugPanelOptions) {
    this.#options = options;
    const { moisture, rain, overcast, presets, wind, show } = dayFields(options.run.day, options.onRunChange);
    const onSeedChange = () => {
      show();
      options.onRunChange();
    };
    this.element.append(
      this.#timings,
      element('h2', {}, 'Run'), seedField(options.run, onSeedChange).element,
      element('h2', {}, 'Atmosphere'),
      moisture, rain, overcast, presets, ...wind,
    );
    this.#showTimings();

    addEventListener('keydown', (event) => {
      if (event.code !== 'KeyP' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof Element && event.target.matches('input[type=text]')) return;
      this.visible = !this.visible;
    });
  }

  /** Adds the fields of another part of the scene at the end. */
  addSection(elements: readonly HTMLElement[]): void {
    this.element.append(...elements);
  }

  get visible(): boolean {
    return !this.element.hidden;
  }

  /** Nothing is measured for a hidden panel. */
  set visible(visible: boolean) {
    this.element.hidden = !visible;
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
    this.#timings.replaceChildren(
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
