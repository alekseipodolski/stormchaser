import { cloudDrawing } from '../config/cloud-drawing';
import { element } from './element';

const { choices, chosen } = cloudDrawing.soft;
type Softness = typeof choices[number];

/** `?soft=4`: the picture of the cloud has one point for 4 x 4 pixels. Without it or with another number, as in the config. */
export function parseSoftness(search: string): Softness {
  const wanted = Number(new URLSearchParams(search).get('soft'));
  return choices.find((choice) => choice === wanted) ?? chosen;
}

/** The same address with another value, or without it. */
export function withValue(href: string, name: string, value: number | string | null): string {
  const url = new URL(href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, String(value));
  return url.href;
}

/** Switches of which one is on. They keep the choice in the address, by default under their name and value. */
export function radios<T extends number | string>(
  name: string, label: string, all: readonly { value: T; text: string }[], now: T, onChange: (value: T) => void,
): HTMLElement {
  const inputs = all.map(({ value, text }) => {
    const input = element('input', { type: 'radio', name, value: String(value), checked: value === now });
    input.addEventListener('change', () => {
      history.replaceState(history.state, '', withValue(location.href, name, value));
      onChange(value);
    });
    return element('label', {}, input, text);
  });
  return element('div', { className: 'choices', role: 'radiogroup', ariaLabel: label }, element('span', {}, label), ...inputs);
}

/** The part of the debug panel for the trial of a softer cloud: switches that work at once and stay in the address. */
export function softFields(now: Softness, onChange: (softness: Softness) => void): HTMLElement[] {
  return [
    element('h2', {}, 'Trial: softer cloud'),
    radios('soft', 'Cloud', choices.map((value) => ({ value, text: value === 1 ? 'now' : `${value}x` })), now, onChange),
  ];
}
