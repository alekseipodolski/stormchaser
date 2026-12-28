import type { LocalTime } from '../atmosphere/sun';
import { formatHour, withHour } from '../game/clock';
import type { Sky } from '../render/sky';
import { element } from '../game/element';

const degrees = (angle: number) => `${(angle * 180 / Math.PI).toFixed(1)}°`;

/** The part of the debug panel for the sky: a slider for the time of day, which it also keeps in the address. */
export function skyFields(sky: Sky, time: LocalTime): HTMLElement[] {
  const output = element('output');
  const sun = element('p', { className: 'note' });
  const input = element('input', { type: 'range', min: '0', max: '1435', step: '5' });
  input.value = String(time.hour * 60);
  const show = (hour: number) => {
    output.textContent = formatHour(hour);
    sun.textContent = `Sun: azimuth ${degrees(sky.sun.azimuth)}, elevation ${degrees(sky.sun.apparentElevation)}`;
  };
  input.addEventListener('input', () => {
    const hour = input.valueAsNumber / 60;
    sky.setTime({ ...time, hour });
    show(hour);
  });
  input.addEventListener('change', () => {
    history.replaceState(history.state, '', withHour(location.href, input.valueAsNumber / 60));
  });
  show(time.hour);
  const date = `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`;
  return [
    element('h2', {}, `Sky, ${date} in Kansas`),
    element('label', {}, 'Time of day', input, output),
    sun,
  ];
}
