import { cp, eps, g, Lv, Rd } from './constants';
import { saturationMixingRatio, virtualTemperature } from './moisture';
import { at, interpolate } from './numeric';
import type { DayIndices, Sounding } from './types';

const pressureStep = 200; // Pa along the pseudoadiabat; real steps are up to twice as long, as in the reference
export const heightStep = 5; // m, step of the buoyancy sums

/** Temperature of unsaturated air moved from pressure `p` to `pNew`, K: Poisson's equation. */
function dryLift(t: number, p: number, pNew: number): number {
  return t * (pNew / p) ** (Rd / cp);
}

/** Pressure at which air lifted from `p` becomes saturated, Pa. The search ends at 0.4 p, far above any real cloud base. */
function condensationPressure(t: number, p: number, qv: number): number {
  let low = p * 0.4;
  let high = p;
  for (let i = 0; i < 60; i++) {
    const middle = 0.5 * (low + high);
    if (saturationMixingRatio(dryLift(t, p, middle), middle) > qv) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * dT/dp of saturated air that loses its water at once, K/Pa. Bakhshaii and Stull (2013),
 * https://doi.org/10.1175/JAMC-D-12-062.1, as quoted in the documentation of `moist_lapse` in MetPy 1.7.1.
 */
function pseudoadiabat(t: number, p: number): number {
  const qs = saturationMixingRatio(t, p);
  return (Rd * t + Lv * qs) / (p * (cp + Lv * Lv * qs * eps / (Rd * t * t)));
}

/** Temperature of saturated air moved from pressure `p` to `pNew`, K. Fourth-order Runge-Kutta. */
function moistLift(t: number, p: number, pNew: number): number {
  const steps = Math.max(1, Math.trunc(Math.abs(pNew - p) / pressureStep));
  const h = (pNew - p) / steps;
  for (let i = 0; i < steps; i++) {
    const k1 = pseudoadiabat(t, p);
    const k2 = pseudoadiabat(t + h * k1 / 2, p + h / 2);
    const k3 = pseudoadiabat(t + h * k2 / 2, p + h / 2);
    const k4 = pseudoadiabat(t + h * k3, p + h);
    t += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
    p += h;
  }
  return t;
}

/** Upward acceleration of the parcel at every level of the sounding, m/s². */
function parcelBuoyancy({ p, t, qv }: Sounding, lclPressure: number): Float64Array {
  const ground = { p: at(p, 0), t: at(t, 0), qv: at(qv, 0) };
  let saturated = { p: lclPressure, t: dryLift(ground.t, ground.p, lclPressure) };
  return p.map((pressure, i) => {
    let parcel: number;
    if (pressure >= lclPressure) {
      parcel = virtualTemperature(dryLift(ground.t, ground.p, pressure), ground.qv);
    } else {
      saturated = { p: pressure, t: moistLift(saturated.t, saturated.p, pressure) };
      parcel = virtualTemperature(saturated.t, saturationMixingRatio(saturated.t, pressure));
    }
    return g * (parcel / virtualTemperature(at(t, i), at(qv, i)) - 1);
  });
}

/**
 * Lifts air from the first level, which has to be the ground, z = 0. The levels may be unevenly spaced.
 * Without a height where the parcel rises on its own, `cape` and `cin` are 0 and `lfc` and `el` are null.
 */
export function liftParcel(sounding: Sounding): Pick<DayIndices, 'cape' | 'cin' | 'lcl' | 'lfc' | 'el'> {
  const { z, p, t, qv } = sounding;
  const lclPressure = condensationPressure(at(t, 0), at(p, 0), at(qv, 0));
  const lcl = interpolate(-Math.log(lclPressure), p.map((pressure) => -Math.log(pressure)), z);

  const levels = parcelBuoyancy(sounding, lclPressure);
  const count = Math.ceil(at(z, z.length - 1) / heightStep);
  const buoyancy = Float64Array.from({ length: count }, (_, i) => interpolate(i * heightStep, z, levels));

  const rises = (b: number, i: number) => b > 0 && i * heightStep >= lcl;
  const first = buoyancy.findIndex(rises);
  const last = buoyancy.findLastIndex(rises);
  if (first === -1) return { cape: 0, cin: 0, lcl, lfc: null, el: null };

  const cape = buoyancy.subarray(first, last + 1).reduce((sum, b) => sum + Math.max(b, 0) * heightStep, 0);
  const cin = buoyancy.subarray(0, first).reduce((sum, b) => sum + Math.min(b, 0) * heightStep, 0);
  return { cape, cin, lcl, lfc: first * heightStep, el: last * heightStep };
}
