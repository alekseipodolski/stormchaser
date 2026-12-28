import type { GeneratedDay } from '../atmosphere/types';
import { dayLimits, hodographs } from '../config/day';
import { dayWith, parseSeed, withSeed } from '../game/run';
import type { RunSettings } from '../game/run';
import { element } from '../game/element';

// The fields that edit the settings of a run in place. The settings of the player and the storm viewer share them.

/** The field for the seed, which it also keeps in the address. Another seed brings its day, but what was changed by hand stays. `set` puts in a seed that was not typed. */
export function seedField(run: RunSettings, onChange = () => {}) {
  const input = element('input', { type: 'text', inputMode: 'numeric', value: String(run.seed) });
  const set = (seed: number) => {
    input.value = String(seed);
    if (seed === run.seed) return;
    Object.assign(run.day, dayWith(run, seed));
    run.seed = seed;
    history.replaceState(history.state, '', withSeed(location.href, seed));
    onChange();
  };
  input.addEventListener('change', () => set(parseSeed(input.value.trim()) ?? run.seed));
  // Leaving the field gives the keyboard back to the camera.
  input.addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') input.value = String(run.seed);
    if (key === 'Escape' || key === 'Enter') input.blur();
  });
  return { element: element('label', {}, 'Seed', input), set };
}

const windKeys = ['u0', 'v0', 'L', 'S'] as const;
const formulaNames = { qv0: 'qv0, g/kg', u0: 'u0, m/s', v0: 'v0, m/s', L: 'L, m/s', S: 'S, m/s', rain: 'Tornado wrapped in rain' };
const plainNames: typeof formulaNames = {
  qv0: 'Air moisture, g/kg',
  u0: 'Ground wind to the east, m/s',
  v0: 'Ground wind to the north, m/s',
  L: 'Turning, ground to 2 km, m/s',
  S: 'Speed-up above 2 km, m/s',
  rain: 'Tornado hidden in rain',
};

/** The slider for the moisture, the buttons for the hodographs, and a slider for each of their parameters. */
export function dayFields(day: GeneratedDay, onChange = () => {}, names = formulaNames) {
  const presets = Object.entries(hodographs).map(([name, preset]) => {
    const button = element('button', { type: 'button' }, name);
    button.addEventListener('click', () => {
      Object.assign(day.hodograph, preset);
      show();
      onChange();
    });
    return { button, preset };
  });

  const moisture = slider(names.qv0, dayLimits.qv0, 1000, () => day.qv0, (value) => { day.qv0 = value; });
  const wind = windKeys.map((key) =>
    slider(names[key], dayLimits[key], 1, () => day.hodograph[key], (value) => { day.hodograph[key] = value; }));
  const rain = element('input', { type: 'checkbox' });
  rain.addEventListener('change', () => {
    day.wrapped = rain.checked;
    onChange();
  });
  const cloud = element('input', { type: 'checkbox' });
  cloud.addEventListener('change', () => {
    day.overcast = cloud.checked;
    onChange();
  });
  const show = () => {
    for (const { update } of [moisture, ...wind]) update();
    rain.checked = day.wrapped ?? false;
    cloud.checked = day.overcast ?? false;
    for (const { button, preset } of presets) {
      button.ariaPressed = String(windKeys.every((key) => day.hodograph[key] === preset[key]));
    }
  };
  for (const { label } of [moisture, ...wind]) {
    label.addEventListener('input', () => {
      show();
      onChange();
    });
  }
  show();

  return {
    /** Call it when something else has changed the day. */
    show,
    moisture: moisture.label,
    rain: element('label', {}, names.rain, rain),
    overcast: element('label', {}, 'Overcast sky', cloud),
    presets: element('div', { className: 'presets' }, ...presets.map(({ button }) => button)),
    wind: wind.map(({ label }) => label),
  };
}

const note = (text: string) => element('p', { className: 'note' }, text);

/** The settings of the player for the weather of the day. */
export function weatherTab(day: GeneratedDay, onChange: () => void) {
  const { show, moisture, rain, overcast, presets, wind } = dayFields(day, onChange, plainNames);
  presets.role = 'group';
  presets.ariaLabel = 'Wind of the day';
  const content = [
    element('h3', {}, 'Wind of the day'), presets, note('Stronger wind aloft gives stronger rotation.'),
    moisture, element('div', { className: 'ends' }, element('span', {}, 'dry'), element('span', {}, 'humid')),
    rain, overcast,
    element('details', {}, element('summary', {}, 'Exact wind values'), ...wind),
    note('Every change calculates the storm again.'),
  ];
  return { content, show };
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
