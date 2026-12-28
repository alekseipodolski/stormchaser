import { phaseColors } from '../config/viewer';
import type { ColorScale } from '../config/viewer';
import { element } from '../game/element';
import { formatTime, stepsPerSecond } from '../storm/timeline';
import type { Timeline } from '../storm/timeline';

// Parts of the viewer page that do not know about the storm.

export function button(text: string, onClick: () => void, title = ''): HTMLButtonElement {
  const created = element('button', { type: 'button', title }, text);
  created.addEventListener('click', onClick);
  return created;
}

/** Buttons of which one is pressed. */
export function choice<Value>(name: string, options: readonly (readonly [Value, string])[], get: () => Value, set: (value: Value) => void) {
  const buttons = options.map(([value, text]) => ({ value, button: button(text, () => set(value)) }));
  const update = () => {
    for (const { value, button: { ariaPressed }, button: created } of buttons) {
      const pressed = String(value === get());
      if (ariaPressed !== pressed) created.ariaPressed = pressed;
    }
  };
  const group = element('div', { className: 'choice', role: 'group', ariaLabel: name }, ...buttons.map((entry) => entry.button));
  return { element: group, update };
}

export function checkbox(text: string, checked: boolean, onChange: (checked: boolean) => void): HTMLElement {
  const input = element('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return element('label', { className: 'check' }, input, text);
}

/** The colors of a layer with the value at which each begins. */
export function legend({ name, unit, bands }: ColorScale, detail: string): HTMLElement {
  return element('div', { className: 'legend', role: 'img', ariaLabel: `Colors of ${name}, ${unit}` },
    element('span', { className: 'legend-name' }, `${name} ${detail}, ${unit}`),
    ...bands.map(({ from, color }) => {
      const band = element('span', { className: 'band' }, from === -Infinity ? '' : String(from).replace('-', '−'));
      band.style.setProperty('--color', color);
      return band;
    }));
}

/**
 * The slider over the whole run, with the phases above it. Its value is the step of the storm. The arrow keys move it by
 * 1 s and Page Up and Page Down by 1 min.
 */
export function timeSlider(onInput: (step: number) => void) {
  const strip = element('div', { className: 'phases' });
  const input = element('input', { type: 'range', min: '0', step: '1', ariaLabel: 'Time' });
  input.addEventListener('input', () => onInput(input.valueAsNumber));
  const keys: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -60, PageUp: 60 };
  input.addEventListener('keydown', (event) => {
    const seconds = keys[event.key];
    if (seconds === undefined) return;
    event.preventDefault();
    input.valueAsNumber += seconds * stepsPerSecond;
    onInput(input.valueAsNumber);
  });
  return {
    element: element('div', { className: 'time' }, strip, input),
    showRun({ phases, tornadoes, end }: Timeline) {
      input.max = String(end);
      const span = (className: string, start: number, stop: number, text: string, title: string) => {
        const created = element('span', { className, title }, text);
        created.style.left = `${start / end * 100}%`;
        created.style.width = `${(stop - start) / end * 100}%`;
        return created;
      };
      strip.replaceChildren(
        ...phases.map(({ phase, start, end: stop }) => {
          // A name that does not fit is left out rather than cut. The readout has it, and so does the title.
          const fits = (stop - start) / end > 0.007 * phase.length;
          const created = span('phase', start, stop, fits ? phase : '', `${phase}, ${formatTime(start)} to ${formatTime(stop)}`);
          created.style.background = phaseColors[phase];
          return created;
        }),
        ...tornadoes.map(({ start, end: stop }, i) =>
          span('tornado', start, stop, `▼ ${i + 1}`, `Tornado ${i + 1}, ${formatTime(start)} to ${formatTime(stop)}`)),
      );
    },
    show(step: number) {
      input.value = String(step);
      input.setAttribute('aria-valuetext', formatTime(step));
    },
  };
}
