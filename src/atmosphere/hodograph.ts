import { weismanKlemp } from './profile';
import type { GeneratedDay, Hodograph, Sounding, Vec2 } from './types';

/**
 * Wind of a generated day at height `z`, m/s: a quarter circle up to 2 km, a straight line above it, constant from 8 km.
 * The shape is defined by docs/SPEC.md section 4, not taken from a publication.
 */
export function hodographWind({ u0, v0, L, S }: Hodograph, z: number): Vec2 {
  const angle = Math.min(Math.max(z / 2000, 0), 1) * Math.PI / 2;
  const straight = Math.min(Math.max((z - 2000) / 4000, 0), 1.5);
  return [u0 + L * (1 - Math.cos(angle)) + S * straight, v0 + L * Math.sin(angle)];
}

/** The complete sounding of a generated day: the Weisman and Klemp profile with the wind of the hodograph. */
export function generateSounding({ qv0, hodograph }: GeneratedDay): Sounding {
  const profile = weismanKlemp(qv0);
  return {
    ...profile,
    u: profile.z.map((z) => hodographWind(hodograph, z)[0]),
    v: profile.z.map((z) => hodographWind(hodograph, z)[1]),
  };
}
