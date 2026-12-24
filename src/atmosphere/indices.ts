import { at, interpolate } from './numeric';
import { liftParcel } from './parcel';
import type { DayIndices, Sounding, Vec2 } from './types';

type WindProfile = Pick<Sounding, 'z' | 'p' | 'u' | 'v'>;

const deviation = 7.5; // m/s, from the mean wind to the motion of the storm; source at `bunkersRight`
const noShear = 1e-6; // m/s; a smaller shear is rounding error and has no direction

/**
 * The part of the profile between two heights, m. Both ends are interpolated, so they need not be levels.
 * Throws a RangeError if the profile does not cover the layer: there is no wind to make up for the missing part.
 */
function cutLayer({ z, p, u, v }: WindProfile, bottom: number, top: number): WindProfile {
  const lowest = at(z, 0);
  const highest = at(z, z.length - 1);
  if (!(lowest <= bottom && highest >= top)) {
    throw new RangeError(`The sounding covers ${lowest} to ${highest} m, but ${bottom} to ${top} m is needed.`);
  }
  const heights = Float64Array.of(bottom, ...z.filter((height) => height > bottom && height < top), top);
  const cut = (values: Float64Array) => heights.map((height) => interpolate(height, z, values));
  return { z: heights, p: cut(p), u: cut(u), v: cut(v) };
}

/** Wind averaged over height with the pressure as weight, trapezoidal rule. */
function meanWind(profile: WindProfile, bottom: number, top: number): Vec2 {
  const { z, p, u, v } = cutLayer(profile, bottom, top);
  let weight = 0;
  let east = 0;
  let north = 0;
  for (let i = 1; i < z.length; i++) {
    const half = (at(z, i) - at(z, i - 1)) / 2;
    weight += half * (at(p, i - 1) + at(p, i));
    east += half * (at(u, i - 1) * at(p, i - 1) + at(u, i) * at(p, i));
    north += half * (at(v, i - 1) * at(p, i - 1) + at(v, i) * at(p, i));
  }
  return [east / weight, north / weight];
}

/** Speed of the wind at 6 km relative to the wind at the ground, m/s. */
export function bulkShear6(profile: WindProfile): number {
  const { u, v } = cutLayer(profile, 0, 6000);
  const last = u.length - 1;
  return Math.hypot(at(u, last) - at(u, 0), at(v, last) - at(v, 0));
}

/**
 * Motion of a right-moving supercell, m/s: the 0-6 km mean wind plus 7.5 m/s to the right of the shear between the
 * 0-0.5 km and 5.5-6 km mean winds. Bunkers et al. (2000), https://doi.org/10.1175/1520-0434(2000)015<0061:PSMUAN>2.0.CO;2,
 * as described at https://spc.noaa.gov/exper/soundings/help/vectors.html. The paper has no pressure weights, according to
 * the documentation of `bunkers_storm_motion` in MetPy 1.7.1, and SPC states them only for the 0-6 km mean. Here all three
 * means have them, as in the reference. Without shear the storm moves with the mean wind.
 */
export function bunkersRight(profile: WindProfile): Vec2 {
  const [meanU, meanV] = meanWind(profile, 0, 6000);
  const [lowU, lowV] = meanWind(profile, 0, 500);
  const [highU, highV] = meanWind(profile, 5500, 6000);
  const [shearU, shearV] = [highU - lowU, highV - lowV];
  const shear = Math.hypot(shearU, shearV);
  if (shear < noShear) return [meanU, meanV];
  return [meanU + deviation * shearV / shear, meanV - deviation * shearU / shear];
}

/**
 * Storm-relative helicity from the ground to `top`, m²/s²: twice the area that the storm-relative wind sweeps on the
 * hodograph. The same sum is in `storm_relative_helicity` of MetPy 1.7.1.
 */
export function stormRelativeHelicity(profile: WindProfile, [motionU, motionV]: Vec2, top: number): number {
  const layer = cutLayer(profile, 0, top);
  const u = layer.u.map((speed) => speed - motionU);
  const v = layer.v.map((speed) => speed - motionV);
  let helicity = 0;
  for (let i = 1; i < u.length; i++) helicity += at(u, i) * at(v, i - 1) - at(u, i - 1) * at(v, i);
  return helicity;
}

/**
 * Significant tornado parameter, fixed layer: https://spc.noaa.gov/exper/mesoanalysis/help/help_stor.html.
 * SPC gives no lower limit for negative helicity. The limit of 0 is that of the reference.
 */
export function significantTornadoParameter(
  { cape, cin, lcl, srh1, shear6 }: Pick<DayIndices, 'cape' | 'cin' | 'lcl' | 'srh1' | 'shear6'>,
): number {
  const lclTerm = Math.min(Math.max((2000 - lcl) / 1000, 0), 1);
  const shearTerm = shear6 < 12.5 ? 0 : Math.min(shear6, 30) / 20;
  const cinTerm = Math.min(Math.max((200 + cin) / 150, 0), 1);
  return Math.max(0, cape / 1500 * lclTerm * srh1 / 150 * shearTerm * cinTerm);
}

/** All indices of a day. The sounding has to start at the ground, z = 0, and reach 6 km, otherwise a RangeError is thrown. */
export function dayIndices(sounding: Sounding): DayIndices {
  const motion = bunkersRight(sounding);
  const srh1 = stormRelativeHelicity(sounding, motion, 1000);
  const srh3 = stormRelativeHelicity(sounding, motion, 3000);
  const shear6 = bulkShear6(sounding);
  const parcel = liftParcel(sounding);
  return { ...parcel, shear6, srh1, srh3, motion, stp: significantTornadoParameter({ ...parcel, srh1, shear6 }) };
}
