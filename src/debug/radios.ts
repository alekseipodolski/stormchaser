import { element } from '../game/element';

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
