import { cloudDrawing } from '../config/cloud-drawing';
import { element } from '../game/element';

/** `?calm=1`: calm tiles of the cloud get rays only in every other frame; `calm=0`: all of them in every frame. Without it, as in the config. */
export function parseCalm(search: string): boolean {
  const chosen = new URLSearchParams(search).get('calm');
  return chosen === '0' || chosen === '1' ? chosen === '1' : cloudDrawing.calm.isOn;
}

/** The same address with the other choice. */
export function withCalm(href: string, isOn: boolean): string {
  const url = new URL(href);
  url.searchParams.set('calm', isOn ? '1' : '0');
  return url.href;
}

/** The switch for the rays of the cloud. It works at once and stays in the address. */
export function rayFields(chosen: boolean, onChange: (isOn: boolean) => void): HTMLElement {
  const inputs = [true, false].map((isOn) => {
    const input = element('input', { type: 'radio', name: 'calm-rays', value: isOn ? 'fewer' : 'all', checked: isOn === chosen });
    input.addEventListener('change', () => {
      history.replaceState(history.state, '', withCalm(location.href, isOn));
      onChange(isOn);
    });
    return input;
  });
  return element('div', { className: 'choices', role: 'radiogroup', ariaLabel: 'Rays of the cloud' },
    element('span', {}, 'Rays of the cloud'), ...inputs.map((input) => element('label', {}, input, input.value === 'all' ? 'All' : 'Fewer')));
}
