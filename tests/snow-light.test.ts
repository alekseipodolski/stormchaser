import { describe, expect, it } from 'vitest';
import { lowSun } from '../src/config/cloud-drawing';
import { rainSnow, snowAtSunset } from '../src/config/rain';
import { snowSunlight } from '../src/render/snow-light';

describe('the sunlight on the snow near sunset', () => {
  it('is as it was by day and in the evening before', () => {
    for (const degrees of [5, 7.2, 18.4, 30, 45, 70]) expect(snowSunlight(degrees)).toEqual({ left: 1, pale: rainSnow.pale });
  });

  it('is never more than the most of the trial from the last height with all of the loss on', () => {
    const [ends, full] = lowSun.elevations;
    for (let degrees = full; degrees > ends - 8; degrees -= 0.1) {
      const x = Math.min(1, Math.max(0, (degrees - ends) / (full - ends)));
      const drawn = 1 - (1 - lowSun.real) * x * x * (3 - 2 * x);
      expect(drawn * snowSunlight(degrees).left).toBeLessThanOrEqual(snowAtSunset.most + 1e-9);
    }
    expect(snowSunlight(-1).pale).toBeCloseTo(snowAtSunset.pale);
  });

  it('comes in without a jump', () => {
    for (let degrees = 8; degrees > -6; degrees -= 0.05) { // a quarter of a minute
      const [before, after] = [snowSunlight(degrees), snowSunlight(degrees - 0.05)];
      expect(Math.abs(after.left - before.left)).toBeLessThan(0.03);
      expect(Math.abs(after.pale - before.pale)).toBeLessThan(0.02);
    }
  });
});
