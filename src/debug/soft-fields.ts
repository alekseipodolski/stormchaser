import { cloudDrawing } from '../config/cloud-drawing';
import { sceneLines } from '../config/view';
import { element } from './element';

const { choices, chosen } = cloudDrawing.soft;
type Softness = typeof choices[number];
type Lines = typeof sceneLines[number];

/** `?soft=4`: the picture of the cloud has one point for 4 x 4 pixels. Without it or with another number, as in the config. */
export function parseSoftness(search: string): Softness {
  const wanted = Number(new URLSearchParams(search).get('soft'));
  return choices.find((choice) => choice === wanted) ?? chosen;
}

/** `?lines=720`: the whole scene has this many rows of pixels. null without it or with another number: as many as the screen. */
export function parseLines(search: string): Lines | null {
  const wanted = Number(new URLSearchParams(search).get('lines'));
  return sceneLines.find((lines) => lines === wanted) ?? null;
}

/** The same address with another value, or without it. */
function withValue(href: string, name: string, value: number | null): string {
  const url = new URL(href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, String(value));
  return url.href;
}

function radios<T extends number | null>(name: string, label: string, all: readonly { value: T; text: string }[], now: T, onChange: (value: T) => void): HTMLElement {
  const inputs = all.map(({ value, text }) => {
    const input = element('input', { type: 'radio', name, value: text, checked: value === now });
    input.addEventListener('change', () => {
      history.replaceState(history.state, '', withValue(location.href, name, value));
      onChange(value);
    });
    return element('label', {}, input, text);
  });
  return element('div', { className: 'choices', role: 'radiogroup', ariaLabel: label }, element('span', {}, label), ...inputs);
}

/** The part of the debug panel for the trial of a softer cloud and a softer picture: switches that work at once and stay in the address. */
export function softFields(now: { softness: Softness; lines: Lines | null }, onSoftness: (softness: Softness) => void, onLines: (lines: Lines | null) => void): HTMLElement[] {
  return [
    element('h2', {}, 'Trial: softer picture'),
    radios('soft', 'Cloud', choices.map((value) => ({ value, text: value === 1 ? 'now' : `${value}x` })), now.softness, onSoftness),
    radios('lines', 'Whole scene', [null, ...sceneLines].map((value) => ({ value, text: value === null ? 'full' : `${value} rows` })), now.lines, onLines),
  ];
}
