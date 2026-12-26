import { ease } from '../atmosphere/numeric';
import { rainBands as config } from '../config/precipitation';
import type { StormState } from './types';

// Bands of rain around the mesocyclone on a day when the tornado is wrapped in rain, docs/SPEC.md section 10, task 2.32. The map has cells of
// 600 m and a new one each minute, too coarse for them. So they are a factor on the rain of the map, the same for the wind of the truck,
// the radar and the picture. src/render/storm-nodes.ts has the same formula for the GPU.

/** The bands at one moment. */
export interface Bands {
  readonly strength: number;    // 0..1, 0 without bands
  readonly turned: readonly [cos: number, sin: number];   // of the angle by which they have turned
}

export const noBands: Bands = { strength: 0, turned: [1, 0] };

/** They come with the hook of rain and turn at one speed, so that the time alone gives their place. */
export function bandsAt(wrapped: boolean, { rfd, time }: Pick<StormState, 'rfd' | 'time'>): Bands {
  if (!wrapped || rfd <= 0) return noBands;
  const angle = config.turn * time;
  return { strength: rfd, turned: [Math.cos(angle), Math.sin(angle)] };
}

/** How many times more or less than on the map it rains at a place, m east and north of the mesocyclone. */
export function bandFactor({ strength, turned: [cos, sin] }: Bands, x: number, y: number): number {
  const r = Math.hypot(x, y);
  const [nearest, near] = config.inner;
  const [far, farthest] = config.outer;
  if (strength === 0 || r <= nearest || r >= farthest) return 1;
  const inside = ease((r - nearest) / (near - nearest)) * (1 - ease((r - far) / (farthest - far)));
  // The angle around the center, minus the turn, plus the winding of the spiral: products of unit vectors.
  const wound = config.winding * Math.log(r / near);
  const [a, b] = [(x * cos + y * sin) / r, (y * cos - x * sin) / r];
  const [c1, s1] = [a * Math.cos(wound) - b * Math.sin(wound), a * Math.sin(wound) + b * Math.cos(wound)];
  const c2 = c1 * c1 - s1 * s1;
  const c3 = c1 * (c2 - 2 * s1 * s1);
  const [one, two, three] = config.arms;
  return Math.exp(strength * inside * (config.contrast * (one * c1 + two * c2 + three * c3) + config.balance));
}
