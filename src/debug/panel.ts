import { dayLimits, hodographs } from '../config/day';
import { panel as config } from '../config/view';
import { parseSeed, withSeed } from '../game/run';
import type { RunSettings } from '../game/run';
import type { Backend } from '../render/renderer';
import type { FrameTimer, FrameTiming } from '../render/timing';
import { observedStep, summarize } from '../render/timing-summary';

export interface DebugPanelOptions {
  /** The panel changes it in place. */
  readonly run: RunSettings;
  readonly timer: FrameTimer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly webGLForced: boolean;
}

/** `?panel=off` opens the page without the panel. */
export function isPanelHidden(search: string): boolean {
  return new URLSearchParams(search).get('panel') === 'off';
}

function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<HTMLElementTagNameMap[Tag]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const created = Object.assign(document.createElement(tag), properties);
  created.append(...children);
  return created;
}

const milliseconds = (time: number | null) => time === null ? 'no data' : `${time.toFixed(2)} ms`;

function describeStep(step: number): string {
  return step === Infinity ? 'step not known yet' : `step ${step.toFixed(4)} ms or finer`;
}

function describeBackend({ backend, webGLForced }: DebugPanelOptions): string {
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
    this.element.append(this.#timings, this.#seedField(), ...this.#dayFields());
    this.#showTimings();

    addEventListener('keydown', (event) => {
      if (event.code !== 'KeyP' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof Element && event.target.matches('input[type=text]')) return;
      this.visible = !this.visible;
    });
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

  #seedField(): HTMLElement {
    const { run } = this.#options;
    const input = element('input', { type: 'text', inputMode: 'numeric', value: String(run.seed) });
    input.addEventListener('change', () => {
      run.seed = parseSeed(input.value.trim()) ?? run.seed;
      input.value = String(run.seed);
      history.replaceState(history.state, '', withSeed(location.href, run.seed));
    });
    // Leaving the field gives the keyboard back to the camera.
    input.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') input.value = String(run.seed);
      if (key === 'Escape' || key === 'Enter') input.blur();
    });
    return element('div', {}, element('h2', {}, 'Run'), element('label', {}, 'Seed', input));
  }

  #dayFields(): HTMLElement[] {
    const { day } = this.#options.run;
    const presets = Object.entries(hodographs).map(([name, preset]) => {
      const button = element('button', { type: 'button' }, name);
      button.addEventListener('click', () => {
        Object.assign(day.hodograph, preset);
        show();
      });
      return { button, preset };
    });

    const sliders = [
      slider('qv0, g/kg', dayLimits.qv0, 1000, () => day.qv0, (value) => { day.qv0 = value; }),
      ...(['u0', 'v0', 'L', 'S'] as const).map((key) =>
        slider(`${key}, m/s`, dayLimits[key], 1, () => day.hodograph[key], (value) => { day.hodograph[key] = value; })),
    ];
    const show = () => {
      for (const { update } of sliders) update();
      for (const { button, preset } of presets) {
        const chosen = (['u0', 'v0', 'L', 'S'] as const).every((key) => day.hodograph[key] === preset[key]);
        button.ariaPressed = String(chosen);
      }
    };
    for (const { label } of sliders) label.addEventListener('input', show);
    show();

    const [moisture, ...wind] = sliders.map(({ label }) => label);
    return [
      element('h2', {}, 'Atmosphere'),
      element('p', { className: 'note' }, 'Not connected yet: moving these sliders changes nothing in the scene.'),
      ...(moisture ? [moisture] : []),
      element('div', { className: 'presets' }, ...presets.map(({ button }) => button)),
      ...wind,
    ];
  }
}

/** A slider for a value in SI units that is shown multiplied by the scale. */
function slider(
  name: string,
  { min, max, step }: { min: number; max: number; step: number },
  scale: number,
  get: () => number,
  set: (value: number) => void,
) {
  const output = element('output');
  // The limits go first: the browser fits the value to the limits that are already there.
  const input = element('input', {
    type: 'range', min: String(min * scale), max: String(max * scale), step: String(step * scale),
  });
  input.addEventListener('input', () => set(input.valueAsNumber / scale));
  const update = () => {
    input.value = String(get() * scale);
    output.textContent = (get() * scale).toFixed(1);
  };
  return { label: element('label', {}, name, input, output), update };
}
