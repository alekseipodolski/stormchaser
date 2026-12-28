import { footage } from '../../config/footage';
import { loading as config } from '../../config/loading';
import { parseTime } from '../clock';
import { element } from '../element';
import { cameraDate, draw, playSign, pointSize, rowSign, write } from './signs';

// The loading screen before the code of the game is there. vite.config.ts writes this file into index.html. screen.ts goes on with it.

const parameters = new URLSearchParams(location.search);
/** Pages that show no storm, and pictures with nothing over them. */
const isWithout = parameters.get('panel') === 'off' || parameters.has('benchmark') || parameters.has('viewer');

const canvas = (className: string) => element('canvas', { className });

function show(): void {
  const isClean = (parameters.get('look') ?? footage.usual) === 'clean';
  const isSmall = innerWidth < config.small;
  const point = pointSize(isSmall);

  const row = canvas('row');
  draw(row, rowSign(0), point);
  const progress = element('div', { className: 'progress', role: 'progressbar', ariaLabel: 'Loading the storm', ariaValueMin: '0', ariaValueMax: '100', ariaValueNow: '0' }, row);
  const root = element('div', { id: 'loading' }, element('div', { className: 'ground' }, progress));
  if (!isClean) {
    const triangle = canvas('play');
    draw(triangle, playSign, point);
    const date = element('div', { className: 'date', ariaHidden: 'true' }, ...cameraDate(parseTime(location.search)).map((text) => {
      const line = canvas('');
      draw(line, write(text), point, 'right');
      return line;
    }));
    root.append(element('div', { className: 'shade' }), triangle, date);
  }
  root.classList.toggle('clean', isClean);
  root.classList.toggle('small', isSmall);
  const values = {
    ground: isClean ? config.ground.clean : config.ground.blue, point: `${point}px`, opacity: config.opacity, fade: `${config.fade}ms`,
    'shade-edge': config.shade[0], 'shade-middle': config.shade[1],
    beside: `${Math.round(13 * point / 4) * 4}px`, // from the triangle to the row, whole pixels as in `draw`
    // The triangle stands half a point lower, in the middle of the line. Only where that is a whole pixel.
    half: `${Number.isInteger(devicePixelRatio) ? Math.round(point * devicePixelRatio / 2) / devicePixelRatio : 0}px`,
  };
  for (const [name, value] of Object.entries(values)) root.style.setProperty(`--${name}`, String(value));
  document.body.append(root);

  // Else the camera would load for ever.
  addEventListener('error', ({ target }) => {
    if (!(target instanceof HTMLScriptElement)) return;
    root.replaceWith(element('p', { id: 'problem' }, 'The game could not be loaded. Check the connection and reload the page.'));
  }, true);
}

if (!isWithout) show();
