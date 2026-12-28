import { ease } from '../atmosphere/numeric';
import { lowSun } from '../config/cloud-drawing';
import { rainSnow, snowAtSunset as config } from '../config/rain';

/**
 * The sunlight on the snow of `rainSnow` for this height of the sun, degrees: what is left of it, as a share of that which is drawn without
 * `snowAtSunset`, and how much of its color it loses.
 */
export function snowSunlight(degrees: number): { left: number; pale: number } {
  const [ends, full] = lowSun.elevations;
  const loss = (1 - lowSun.real) * ease((degrees - ends) / (full - ends)); // as `CloudLight.direct`, for a sun that is lower than `full`
  const [from, to] = config.warms;
  const pale = rainSnow.pale + (config.pale - rainSnow.pale) * ease((degrees - from) / (to - from));
  return { left: degrees < full ? Math.min(1, config.most / (1 - loss)) : 1, pale };
}
