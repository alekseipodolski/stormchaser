import { element } from '../element';

// Drawn for this player, on a square of 19 by 19.
const paths = {
  play: 'M4 2l13 7.5L4 17z',
  pause: 'M3 2h4.5v15H3zM11 2h4.5v15H11z',
  next: 'M2 3l9 6.5L2 16zM12 3h3v13h-3z',
  left: 'M12 2L4 9.5l8 7.5 1.800-2L7.800 9.500l6-5.500z',
  right: 'M6 2l8 7.500-8 7.500-1.800-2 6-5.500-6-5.500z',
  close: 'M4 2l5 5 5-5 2 2-5 5 5 5-2 2-5-5-5 5-2-2 5-5-5-5z',
  eye: 'M9.500 3.500C5 3.500 1.700 7 .5 9.500 1.700 12 5 15.500 9.500 15.500s7.800-3.500 9-6c-1.200-2.500-4.500-6-9-6zm0 9.500a3.500 3.500 0 110-7 3.500 3.500 0 010 7z',
  zoom: 'M8 1a7 7 0 105 11.900l4 4 1.600-1.600-4-4A7 7 0 008 1zm0 2.200a4.800 4.800 0 110 9.600 4.800 4.800 0 010-9.600z',
  cards: 'M1 3h12v9H1zM15 5h1.500v9.500H4.500V13H15z',
  menu: 'M2 3.500h15v2H2zM2 8.500h15v2H2zM2 13.500h15v2H2z',
  check: 'M7.500 15L2 9.500l1.800-1.800 3.700 3.700L15.200 4 17 5.800z',
  tornado: 'M2 2h15l-1 2.500H3zM4 6h11l-1.500 2.500h-8zM7 10h6l-1.500 2.500H8.500zM9 14h3l-2 4z',
} as const;
export type Icon = keyof typeof paths;

const svg = 'http://www.w3.org/2000/svg';

export function icon(name: Icon): SVGSVGElement {
  const picture = document.createElementNS(svg, 'svg');
  picture.setAttribute('viewBox', '0 0 19 19');
  picture.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg, 'path');
  path.setAttribute('d', paths[name]);
  picture.append(path);
  return picture;
}

/** Half a sun on the horizon with an arrow below it, on a square of 16 by 16. White on a dark plate, so that nobody takes it for the handle. */
export function sunSign(kind: 'sunset' | 'sunrise'): SVGSVGElement {
  const picture = document.createElementNS(svg, 'svg');
  picture.setAttribute('viewBox', '0 0 16 16');
  picture.setAttribute('aria-hidden', 'true');
  const arrow = kind === 'sunset' ? 'M5 11.600l3 2.800 3-2.800' : 'M5 14.400l3-2.800 3 2.800';
  for (const [name, d] of [['half', 'M4.400 8a3.600 3.600 0 0 1 7.200 0z'], ['lines', `M1 9h14M8 1.200v1.600M2.900 3.400l1.100 1.100M13.100 3.400L12 4.500${arrow}`]] as const) {
    const path = document.createElementNS(svg, 'path');
    path.setAttribute('class', name);
    path.setAttribute('d', d);
    picture.append(path);
  }
  return picture;
}

export interface ButtonOptions {
  readonly icon?: Icon;
  readonly text?: string;
  /** For a screen reader, if there is no text or the text alone does not say it. */
  readonly name?: string;
  readonly title?: string;
  readonly className?: string;
}

export function button({ icon: picture, text, name, title = name ?? '', className = '' }: ButtonOptions, onClick: () => void): HTMLButtonElement {
  const created = element('button', { type: 'button', className: `button ${text ? '' : 'square'} ${className}`.trim(), title },
    ...picture ? [icon(picture)] : [], ...text ? [element('span', {}, text)] : []);
  if (name) created.ariaLabel = name;
  created.addEventListener('click', (event) => {
    onClick();
    // Space would press it again instead of playing the storm. A click by keyboard has no `detail` and keeps the focus.
    if (event.detail > 0) created.blur();
  });
  return created;
}

/** These write into the page only what has changed. */
export function setText(target: Element, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}
export function setAttribute(target: Element, name: string, value: string): void {
  if (target.getAttribute(name) !== value) target.setAttribute(name, value);
}
