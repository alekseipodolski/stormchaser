import { camera } from '../config/view';
import { element } from './element';

const { maxPixelRatio, lowPixelRatio } = camera;

/** `?ratio=1.5`: the most pixels that are drawn for each of the page along a side. Without it or with another number, the usual ones. */
export function parsePixelRatio(search: string): number {
  return Number(new URLSearchParams(search).get('ratio')) === lowPixelRatio ? lowPixelRatio : maxPixelRatio;
}

/** The same address with another pixel ratio. */
export function withPixelRatio(href: string, ratio: number): string {
  const url = new URL(href);
  url.searchParams.set('ratio', String(ratio));
  return url.href;
}

/** The part of the debug panel for the sharpness: a switch to the lower pixel ratio, which it also keeps in the address. */
export function pixelFields(chosen: number, onChange: (ratio: number) => void): HTMLElement[] {
  const input = element('input', { type: 'checkbox', checked: chosen === lowPixelRatio });
  input.addEventListener('change', () => {
    const ratio = input.checked ? lowPixelRatio : maxPixelRatio;
    history.replaceState(history.state, '', withPixelRatio(location.href, ratio));
    onChange(ratio);
  });
  return [
    element('h2', {}, 'Sharpness on a dense screen'),
    element('label', {}, `Pixel ratio ${lowPixelRatio}, not ${maxPixelRatio}`, input),
  ];
}
