import { describe, expect, it } from 'bun:test';
import { splitCoordinate } from '../src/render/anchor';

const { abs, fround } = Math;

describe('splitting the place of the camera', () => {
  it('gives the coordinate back', () => {
    for (const value of [0, 0.3, -0.3, 1.5, -1.5, 30_000.123, -99_999.9]) {
      const [index, rest] = splitCoordinate(value, 1.36);
      expect(Number.isInteger(index)).toBe(true);
      expect(rest).toBeGreaterThanOrEqual(0);
      expect(rest).toBeLessThan(1);
      expect((index + rest) * 1.36).toBeCloseTo(value, 9);
    }
  });

  it('keeps steps of 0.01 mm in 32 bits 30 km from the origin, where a plain coordinate loses them', () => {
    const start = 30_000.4;
    const step = 1e-5;
    const size = 1.36;
    let lost = 0;
    for (let i = 0; i < 1000; i++) {
      const value = start + i * step;
      const [index, rest] = splitCoordinate(value, size);
      expect(abs((index + fround(rest)) * size - value)).toBeLessThan(1e-6);
      lost = Math.max(lost, abs(fround(value) - value));
    }
    expect(lost).toBeGreaterThan(5e-4);
  });
});
