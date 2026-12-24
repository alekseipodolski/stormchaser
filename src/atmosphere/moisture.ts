import { eps } from './constants';

/**
 * Saturation vapor pressure over liquid water, Pa. Bolton (1980), https://doi.org/10.1175/1520-0493(1980)108<1046:TCOEPT>2.0.CO;2,
 * as quoted in the documentation of `dewpoint` in MetPy 1.7.1.
 */
export function saturationPressure(t: number): number {
  return 611.2 * Math.exp(17.67 * (t - 273.15) / (t - 29.65));
}

/** Mixing ratio of saturated air, kg/kg: Dalton's law and the gas law for vapor and dry air. */
export function saturationMixingRatio(t: number, p: number): number {
  const e = saturationPressure(t);
  return eps * e / (p - e);
}

/** Temperature of dry air with the same density and pressure, K. Follows from the same two laws. */
export function virtualTemperature(t: number, qv: number): number {
  return t * (1 + qv / eps) / (1 + qv);
}
