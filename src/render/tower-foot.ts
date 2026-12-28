import { ease } from '../atmosphere/numeric';
import type { Vec2 } from '../atmosphere/types';
import { towerFoot as config } from '../config/rain';

const between = (value: number, [from, to]: readonly [number, number]): number => ease((value - from) / (to - from));

/** Which way the camera is from the middle of the tower, a unit vector, and how much of `towerFoot` it sees. `along`: the axis of the rain, away from the tower. `inRain`: extinction at the camera, 1/m. */
export function footSeenFrom(eye: Vec2, tower: Vec2, along: Vec2, inRain: number): { toEye: Vec2; share: number } {
  const [x, y] = [eye[0] - tower[0], eye[1] - tower[1]];
  const away = Math.max(Math.hypot(x, y), 1);
  const toEye: Vec2 = [x / away, y / away];
  const fromRear = between(-(toEye[0] * along[0] + toEye[1] * along[1]), config.fromRear);
  return { toEye, share: fromRear * between(away, config.away) * (1 - between(inRain, config.atCamera)) };
}
