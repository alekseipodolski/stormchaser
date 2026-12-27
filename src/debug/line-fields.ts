import { sceneLines } from '../config/view';
import { element } from './element';

type Lines = typeof sceneLines[number];

/** `?lines=720`: the whole scene has this many rows of pixels. null without it or with another number: as many as the screen. */
export function parseLines(search: string): Lines | null {
  const wanted = Number(new URLSearchParams(search).get('lines'));
  return sceneLines.find((lines) => lines === wanted) ?? null;
}

/** The same address with another number of rows, or without it. */
export function withLines(href: string, lines: Lines | null): string {
  const url = new URL(href);
  if (lines === null) url.searchParams.delete('lines');
  else url.searchParams.set('lines', String(lines));
  return url.href;
}

/** The part of the debug panel for the rows of the whole scene: a switch that works at once, which it also keeps in the address. */
export function lineFields(chosen: Lines | null, onChange: (lines: Lines | null) => void): HTMLElement[] {
  const inputs = [null, ...sceneLines].map((lines) => {
    const text = lines === null ? 'full' : `${lines} rows`;
    const input = element('input', { type: 'radio', name: 'lines', value: text, checked: lines === chosen });
    input.addEventListener('change', () => {
      history.replaceState(history.state, '', withLines(location.href, lines));
      onChange(lines);
    });
    return element('label', {}, input, text);
  });
  const group = element('div', { className: 'choices', role: 'radiogroup', ariaLabel: 'Whole scene' }, element('span', {}, 'Whole scene'), ...inputs);
  return [element('h2', {}, 'Rows of the picture'), group];
}
