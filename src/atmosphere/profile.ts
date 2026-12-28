import { cp, g, p0, Rd } from './constants';
import { saturationMixingRatio, virtualTemperature } from './moisture';
import { at } from './numeric';
import type { Sounding } from './types';

// Weisman and Klemp (1982), https://doi.org/10.1175/1520-0493(1982)110<0504:TDONSC>2.0.CO;2. The formulas and values
// were read not there but in the code of two models that cite it: CM1, src/base.F, isnd = 5,
// https://github.com/NCAR/CM1, and ARPS 5.2.8, inibase3d.f90, https://arps.caps.ou.edu/arpsbrowser/.
const surfaceTheta = 300; // K
const tropopause = { z: 12_000, theta: 343, t: 213 }; // m, K, K
const dryingAloft = 0.75; // the relative humidity falls from 1 at the ground to 0.25 at the tropopause
const exponent = 5 / 4; // the same for temperature and humidity

const spacing = 50; // m
const top = 15_000; // m
const zeroCelsius = 273.15; // K, by the definition of the scale

/** Potential temperature, K. The air above the tropopause has the same temperature at every height. */
function potentialTemperature(z: number): number {
  if (z > tropopause.z) return tropopause.theta * Math.exp(g * (z - tropopause.z) / (cp * tropopause.t));
  return surfaceTheta + (tropopause.theta - surfaceTheta) * (z / tropopause.z) ** exponent;
}

function relativeHumidity(z: number): number {
  return 1 - dryingAloft * Math.min(z / tropopause.z, 1) ** exponent;
}

/** Height over the ground, m, where the air of a day first has 0 °C on the way up. 0 on a day with frost, and the top if it never does. */
export function meltingLevel({ z, t }: Pick<Sounding, 'z' | 't'>): number {
  const next = t.findIndex((value) => value <= zeroCelsius);
  if (next === 0) return 0;
  if (next === -1) return at(z, z.length - 1);
  const [warm, cold] = [at(t, next - 1), at(t, next)];
  return at(z, next - 1) + (at(z, next) - at(z, next - 1)) * (warm - zeroCelsius) / (warm - cold);
}

/** The profile of a generated day without wind: u and v are zero. `qv0` is the moisture near the ground, kg/kg. */
export function weismanKlemp(qv0: number): Sounding {
  const length = top / spacing + 1;
  const z = Float64Array.from({ length }, (_, i) => i * spacing);
  const p = new Float64Array(length);
  const t = new Float64Array(length);
  const qv = new Float64Array(length);

  let exner = 1; // (p / p0) ^ (Rd / cp)
  let thetaV = 0; // virtual potential temperature of the level below, K
  for (let i = 0; i < length; i++) {
    const theta = potentialTemperature(at(z, i));
    const humidity = relativeHumidity(at(z, i));
    const exnerBelow = exner;
    let moisture = i === 0 ? 0 : at(qv, i - 1);

    // The pressure depends on the moisture through the density, and the moisture on the pressure. Three passes settle both.
    for (let pass = 0; pass < (i === 0 ? 1 : 3); pass++) {
      if (i > 0) {
        const meanThetaV = 0.5 * (thetaV + virtualTemperature(theta, moisture));
        exner = exnerBelow - g * spacing / (cp * meanThetaV); // hydrostatics
      }
      p[i] = p0 * exner ** (cp / Rd);
      t[i] = theta * exner;
      moisture = Math.min(qv0, humidity * saturationMixingRatio(at(t, i), at(p, i)));
    }
    qv[i] = moisture;
    thetaV = virtualTemperature(theta, moisture);
  }
  return { z, p, t, qv, u: new Float64Array(length), v: new Float64Array(length) };
}
