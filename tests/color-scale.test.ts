import { describe, expect, it } from 'bun:test';
import { radialScale, reflectivityScale, windScale } from '../src/config/viewer';
import { bandChannels, bandOf } from '../src/debug/color-scale';

describe('color scale', () => {
  it('gives the band whose range contains the value', () => {
    expect([-32, 4.9, 5, 9.9, 10, 52, 75, 300].map((dbz) => bandOf(reflectivityScale, dbz))).toEqual([-1, -1, 0, 0, 1, 9, 14, 14]);
    expect(bandOf(reflectivityScale, NaN)).toBe(-1);
  });

  it('shows 50 dBZ in the red of the weather service', () => {
    expect(reflectivityScale.bands[bandOf(reflectivityScale, 50)]).toEqual({ from: 50, color: '#ff0000' });
  });

  it('is symmetric for radial velocity', () => {
    const last = radialScale.bands.length - 1;
    for (const speed of [0, 5, 15, 25, 40, 50, 90]) {
      expect(bandOf(radialScale, speed)).toBe(last - bandOf(radialScale, -speed));
    }
  });

  it.each([reflectivityScale, windScale, radialScale])('has rising limits and valid colors: $name', ({ bands }) => {
    const limits = bands.map(({ from }) => from);
    expect(limits).toEqual(limits.toSorted((a, b) => a - b));
    for (const { color } of bands) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('splits colors into channels', () => {
    expect([...bandChannels(reflectivityScale).subarray(3, 6)]).toEqual([0x01, 0xa0, 0xf6]);
  });
});
