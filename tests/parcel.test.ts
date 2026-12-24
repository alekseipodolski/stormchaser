import { describe, expect, it } from 'vitest';
import golden from '../reference/golden.json';
import { liftParcel } from '../src/atmosphere/parcel';
import { weismanKlemp } from '../src/atmosphere/profile';
import type { Sounding } from '../src/atmosphere/types';

/** Tolerance as a share of the expected value. */
function expectShare(actual: number, expected: number, share: number): void {
  expect(Math.abs(actual / expected - 1)).toBeLessThanOrEqual(share);
}

function expectWithin(actual: number | null, expected: number, distance: number): void {
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(distance);
}

function keepLevels(sounding: Sounding, keep: (i: number) => boolean): Sounding {
  const { z, p, t, qv, u, v } = sounding;
  const pick = (values: Float64Array) => values.filter((_, i) => keep(i));
  return { z: pick(z), p: pick(p), t: pick(t), qv: pick(qv), u: pick(u), v: pick(v) };
}

// The tolerances are those of docs/SPEC.md section 4.
describe.each(golden.thermo)('liftParcel with $qv0 kg/kg at the ground', ({ qv0, ours, metpy }) => {
  const result = liftParcel(weismanKlemp(qv0));

  it('agrees with the reference calculation', () => {
    expectShare(result.cape, ours.cape, 0.005);
    expectShare(result.cin, ours.cin, 0.005);
    expectWithin(result.lcl, ours.lcl, 5);
    expectWithin(result.lfc, ours.lfc, 5);
    expectWithin(result.el, ours.el, 5);
  });

  it('agrees with MetPy', () => {
    expectShare(result.cape, metpy.cape, 0.025);
    expectWithin(result.lcl, metpy.lcl, 10);
  });

  it('gives nearly the same on uneven levels', () => {
    // Gaps of 50, 100 and 150 m in turn up to 3 km, then of 200, 350 and 600 m. The tropopause at 12 km stays, as in
    // real soundings: it is a kink in the profile, and without it EL moves by up to 165 m, in the reference too.
    const kept = new Set([12_000 / 50]);
    for (let i = 0, n = 0; i <= 300; n++) {
      kept.add(i);
      i += (i < 60 ? [1, 2, 3] : [4, 7, 12])[n % 3] ?? NaN;
    }
    const uneven = liftParcel(keepLevels(weismanKlemp(qv0), (i) => kept.has(i)));
    expectShare(uneven.cape, ours.cape, 0.005);
    expectWithin(uneven.cin, ours.cin, 0.5);
    expectWithin(uneven.lcl, ours.lcl, 5);
    expectWithin(uneven.lfc, ours.lfc, 5);
    expectWithin(uneven.el, ours.el, 5);
  });
});

describe('liftParcel', () => {
  it('finds a cloud base but no free rise on a dry day', () => {
    const { lcl, ...rest } = liftParcel(weismanKlemp(0.008));
    expect(rest).toEqual({ cape: 0, cin: 0, lfc: null, el: null });
    expect(lcl).toBeGreaterThan(2000);
    expect(lcl).toBeLessThan(2100);
  });

  it('puts the cloud base at the ground when the air there is saturated', () => {
    const { lcl, cin } = liftParcel(weismanKlemp(0.03)); // more than the air can hold, the profile cuts it to saturation
    expect(lcl).toBe(0);
    expect(cin).toBe(0);
  });

  it('has no cloud base below the end of the search in air without moisture', () => {
    const { lcl, lfc } = liftParcel(weismanKlemp(0));
    expect(lcl).toBeGreaterThan(7000);
    expect(lfc).toBeNull();
  });

  it('does not change the sounding', () => {
    const sounding = weismanKlemp(0.014);
    liftParcel(sounding);
    expect(sounding).toEqual(weismanKlemp(0.014));
  });
});
