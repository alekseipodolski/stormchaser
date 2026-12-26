import { expect } from 'bun:test';
import type { Sounding } from '../../src/atmosphere/types';

/** Tolerance as a share of the expected value. */
export function expectShare(actual: number, expected: number, share: number): void {
  expect(Math.abs(actual / expected - 1)).toBeLessThanOrEqual(share);
}

export function expectWithin(actual: number | null, expected: number, distance: number): void {
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(distance);
}

export function keepLevels(sounding: Sounding, keep: (i: number) => boolean): Sounding {
  const { z, p, t, qv, u, v } = sounding;
  const pick = (values: Float64Array) => values.filter((_, i) => keep(i));
  return { z: pick(z), p: pick(p), t: pick(t), qv: pick(qv), u: pick(u), v: pick(v) };
}
