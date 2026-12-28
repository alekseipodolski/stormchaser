import { expect, it } from 'bun:test';
import { towerFoot } from '../src/config/rain';
import { footSeenFrom } from '../src/render/tower-foot';

const tower = [900, 500] as const;
const along = [0.8, 0.6] as const; // the rain lies to the northeast
const seenFrom = (angle: number, away: number, inRain = 0) => footSeenFrom([tower[0] + away * Math.cos(angle), tower[1] + away * Math.sin(angle)], tower, along, inRain).share;
const rear = Math.atan2(-along[1], -along[0]);

it('clears the foot of the tower only for a camera far behind the rain', () => {
  const [near, far] = towerFoot.away;
  expect(seenFrom(rear, far)).toBeCloseTo(1, 6);
  expect(seenFrom(rear, near)).toBeCloseTo(0, 6);
  for (const turned of [Math.PI / 2, -Math.PI / 2, Math.PI]) expect(seenFrom(rear + turned, 30_000)).toBe(0);
});

it('comes in without a jump on a way around the storm and toward it', () => {
  const steps = 720;
  for (let i = 0; i < steps; i++) {
    const [one, next] = [i, i + 1].map((k) => seenFrom(rear + k / steps * 2 * Math.PI, 20_000));
    expect(Math.abs((next ?? 0) - (one ?? 0))).toBeLessThan(0.04);
  }
  for (let away = 0; away < 20_000; away += 100) expect(Math.abs(seenFrom(rear, away + 100) - seenFrom(rear, away))).toBeLessThan(0.04);
});

it('goes with the rain around the camera', () => {
  const [from, to] = towerFoot.atCamera;
  const shares = [0, from, (from + to) / 2, to, 10 * to].map((inRain) => seenFrom(rear, 20_000, inRain));
  for (const [i, share] of [1, 1, 0.5, 0, 0].entries()) expect(shares[i]).toBeCloseTo(share, 6);
});

it('gives a unit vector to the camera, also right in the tower', () => {
  expect(Math.hypot(...footSeenFrom([20_000, -7000], tower, along, 0).toEye)).toBeCloseTo(1, 6);
  expect(footSeenFrom(tower, tower, along, 0)).toEqual({ toEye: [0, 0], share: 0 });
});
