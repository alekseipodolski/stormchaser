import { camera } from '../config/view';
import { element } from '../game/element';

const { maxPixelRatio, highPixelRatio } = camera;

/** `?ratio=2`: the most pixels that are drawn for each of the page along a side. Without it or with another number, the usual ones. */
export function parsePixelRatio(search: string): number {
  return Number(new URLSearchParams(search).get('ratio')) === highPixelRatio ? highPixelRatio : maxPixelRatio;
}

/** The same address with another pixel ratio. */
export function withPixelRatio(href: string, ratio: number): string {
  const url = new URL(href);
  url.searchParams.set('ratio', String(ratio));
  return url.href;
}

/** The settings of the player for the sharpness: a switch between the two pixel ratios, which it also keeps in the address. */
export function pixelFields(chosen: number, onChange: (ratio: number) => void): HTMLElement[] {
  const inputs = [maxPixelRatio, highPixelRatio].map((ratio) => {
    const input = element('input', { type: 'radio', name: 'pixel-ratio', value: String(ratio), checked: ratio === chosen });
    input.addEventListener('change', () => {
      history.replaceState(history.state, '', withPixelRatio(location.href, ratio));
      onChange(ratio);
    });
    return input;
  });
  const group = element('div', { className: 'choices', role: 'radiogroup', ariaLabel: 'Sharpness' },
    element('span', {}, 'Sharpness'), ...inputs.map((input) => element('label', {}, input, input.value === String(highPixelRatio) ? 'High' : 'Usual')));
  const note = element('p', { className: 'note' });
  /** Again after every change of the screen: the window can go to another one. */
  const followScreen = () => {
    const isDense = devicePixelRatio > maxPixelRatio;
    for (const input of inputs) input.disabled = !isDense;
    note.hidden = isDense;
    note.textContent = `This screen has a ratio of ${Number(devicePixelRatio.toFixed(2))}, so both would look the same.`;
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', followScreen, { once: true });
  };
  followScreen();
  const rows = element('p', { className: 'note' }, 'Matters only with full lines, as in the clean picture.');
  return [group, rows, note];
}
