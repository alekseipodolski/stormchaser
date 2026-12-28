import { describe, expect, it } from 'bun:test';
import { bend, crops } from '../src/config/field';
import { bendBlade, bendShare, bladePoint } from '../src/render/grass-bend';

const { abs, cos, hypot, PI, sin } = Math;
const speeds = Array.from({ length: 151 }, (_, i) => i);
const plants = Object.entries(crops).filter(([, { height }]) => height > 0).map(([name, { bendSpeed }]) => ({ name, bendSpeed }));
const calm = [0, 0] as const;
const height = (wind: number, bendSpeed: number) => bladePoint(1, bendBlade([wind, 0], calm, bendSpeed))[1];

describe('the bend of a blade in the wind', () => {
  it('leaves the blade as it grew when there is no wind', () => {
    expect(bendBlade(calm, calm, 12)).toEqual({ direction: [1, 0], foot: 0, tip: 0 });
    const { direction, foot, tip } = bendBlade(calm, [0, 0.4], 12);
    expect(direction).toEqual([0, 1]);
    expect([foot, tip]).toEqual([0, 0.4]);
  });

  it.each(plants)('bends $name more the stronger the wind is', ({ bendSpeed }) => {
    for (const speed of speeds.slice(1)) {
      const weaker = bendBlade([speed - 1, 0], calm, bendSpeed);
      const stronger = bendBlade([speed, 0], calm, bendSpeed);
      expect(stronger.tip).toBeGreaterThan(weaker.tip);
      expect(stronger.foot).toBeGreaterThan(weaker.foot);
      expect(height(speed, bendSpeed)).toBeLessThan(height(speed - 1, bendSpeed));
    }
  });

  it('starts in proportion to the square of the speed and reaches half of the load at its bend speed', () => {
    expect(bendShare(0.02, 12) / bendShare(0.01, 12)).toBeCloseTo(4, 3);
    expect(bendShare(12, 12)).toBe(0.5);
  });

  it.each(plants)('comes to a limit for $name from 50 m/s up and never goes into the ground', ({ bendSpeed }) => {
    const storm = bendBlade([50, 0], calm, bendSpeed);
    const tornado = bendBlade([150, 0], calm, bendSpeed);
    expect(storm.tip).toBeGreaterThan(0.8 * bend.maxAngle);
    expect(tornado.tip - storm.tip).toBeLessThan(0.2 * bend.maxAngle);
    for (const speed of speeds) {
      // The worst droop: the blade already hangs in the direction of the wind.
      const angles = bendBlade([speed, 0], [bend.droop[1], 0], bendSpeed);
      expect(angles.tip).toBeLessThanOrEqual(bend.maxAngle);
      for (let t = 0.05; t <= 1; t += 0.05) expect(bladePoint(t, angles)[1]).toBeGreaterThan(0);
    }
  });

  it('leans to where the wind blows, all the more the stronger it is', () => {
    for (let angle = 0; angle < 2 * PI; angle += 0.7) {
      const toward = [cos(angle), sin(angle)] as const;
      const droop = [-sin(angle) * 0.6, cos(angle) * 0.6] as const;
      const along = (speed: number) => {
        const { direction } = bendBlade([toward[0] * speed, toward[1] * speed], droop, 12);
        return direction[0] * toward[0] + direction[1] * toward[1];
      };
      expect(along(5)).toBeLessThan(along(10));
      expect(along(25)).toBeGreaterThan(0.99);
    }
  });

  it.each(speeds.filter((speed) => speed % 10 === 0))('keeps the length of the blade at %d m/s', (speed) => {
    for (const droop of [0, 0.3, 0.7]) {
      const angles = bendBlade([speed, 0], [0, droop], 9);
      const steps = 2000;
      let length = 0;
      let previous = bladePoint(0, angles);
      expect(previous).toEqual([0, 0]);
      for (let i = 1; i <= steps; i++) {
        const point = bladePoint(i / steps, angles);
        length += hypot(point[0] - previous[0], point[1] - previous[1]);
        previous = point;
      }
      expect(abs(length - 1)).toBeLessThan(1e-5);
    }
  });
});
