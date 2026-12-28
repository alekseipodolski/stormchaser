import type { LocalTime } from '../atmosphere/sun';
import { element } from '../game/element';
import type { Sky } from '../render/sky';

const degrees = (angle: number) => `${(angle * 180 / Math.PI).toFixed(1)}°`;

/** Where the sun is. Call `show` after every change of the time of day. */
export function sunFacts(sky: Sky, time: LocalTime): { element: HTMLElement; show: () => void } {
  const date = `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`;
  const sun = element('p', { className: 'note' });
  const show = () => {
    sun.textContent = `Sky, ${date} in Kansas. Sun: azimuth ${degrees(sky.sun.azimuth)}, elevation ${degrees(sky.sun.apparentElevation)}`;
  };
  show();
  return { element: sun, show };
}
