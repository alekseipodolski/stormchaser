import { describe, expect, it } from 'bun:test';
import golden from '../reference/golden.json';
import { deficitShare, funnelRadius, pressureDeficit, tangentialShare, touchdownSpeed } from '../src/storm/vortex';
import { expectShare } from './helpers/soundings';

const A = 1.2564312086261695;
const scale = 1 + 1 / (2 * A);

/** From `from` to `to` in equal steps, both included. */
function range(from: number, to: number, steps: number): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => from + (to - from) * i / steps);
}

function midpointRule(from: number, to: number, f: (s: number) => number): number {
  const step = (to - from) / 2000;
  let sum = 0;
  for (let i = 0; i < 2000; i++) sum += f(from + (i + 0.5) * step) * step;
  return sum;
}

/** The profile written out again, without the care for small x. */
function share(x: number): number {
  return scale * (1 - Math.exp(-A * x * x)) / x;
}

/** The integral of (V/vm)² / x from x to infinity, without the table and its formulas. */
function integrate(x: number): number {
  const middle = Math.max(x, 1);
  // With u = 1/x the outer part ends at 0 instead of infinity, and dx / x becomes du / u.
  return midpointRule(x, middle, (s) => share(s) ** 2 / s) + midpointRule(0, 1 / middle, (u) => share(1 / u) ** 2 / u);
}

// docs/SPEC.md section 4: 0.5% or 5 m. The reference cuts the integral off at x = 200, so its deficits are smaller by
// scale² / (2 * 200²) = 0.000024. Linear interpolation in our table adds up to 0.000037 in either direction.
describe('the vortex agrees with the reference calculation', () => {
  it.each(golden.vortex)('at $x rm', ({ x, v, deficit }) => {
    expectShare(tangentialShare(x), v, 0.005);
    expectShare(deficitShare(x), deficit, 0.005);
  });

  it('at the axis', () => {
    expectShare(deficitShare(0), golden.centralDeficit, 0.005);
  });

  it.each(golden.funnel)('in the touchdown speed with the base at $base m', ({ base, vTouch }) => {
    expectShare(touchdownSpeed(base), vTouch, 0.005);
  });

  it.each(golden.funnelShape)('in the funnel radius at $z m', ({ z, base, vm, rm, r }) => {
    expect(Math.abs(funnelRadius(z, base, vm, rm) - r)).toBeLessThanOrEqual(Math.max(0.005 * r, 5));
  });
});

describe('tangentialShare', () => {
  it('is 0 at the axis and has its maximum of 1 at x = 1', () => {
    expect(tangentialShare(0)).toBe(0);
    expect(tangentialShare(1)).toBeCloseTo(1, 14);
    for (const x of [0.99, 0.999, 1.001, 1.01]) expect(tangentialShare(x)).toBeLessThan(1);
  });

  it('grows linearly near the axis', () => {
    expectShare(tangentialShare(1e-9) / 1e-9, scale * A, 1e-12);
  });
});

describe('deficitShare', () => {
  it('has the exact value at the axis', () => {
    // The integral from 0 to infinity has a closed form: integration by parts, then a Frullani integral.
    expect(deficitShare(0)).toBeCloseTo(scale ** 2 * A * Math.LN2, 9);
  });

  it('agrees with direct integration at, between and beyond the points of the table', () => {
    // 1700 steps do not match the 511 cells up to x = 5, so the samples fall on all parts of a cell.
    for (const x of [...range(0, 0.01, 10), ...range(0, 8, 1700), 20, 100, 1000]) {
      const expected = integrate(x);
      expectShare(deficitShare(x), expected, 3e-5);
    }
  });

  it('has no step where the table ends', () => {
    const steps = range(4.98, 5.02, 4000).map((x) => deficitShare(x));
    for (const [i, value] of steps.entries()) {
      if (i > 0) expectShare(value, steps[i - 1] ?? NaN, 1e-5);
    }
    // The last number below 5 must not read past the table.
    expectShare(deficitShare(5 - Number.EPSILON * 2), deficitShare(5), 1e-12);
  });

  it('never grows with the distance', () => {
    const values = range(0, 8, 9000).map(deficitShare);
    expect(values).toEqual(values.toSorted((a, b) => b - a));
  });
});

describe('pressureDeficit', () => {
  it('is in cyclostrophic balance: the pressure rises outward by rho V² / r', () => {
    // The interpolated deficit has a constant slope within a cell of the table, 0.98 m here, which is off by up to half a
    // cell over r. Differences over 4 m, about four cells, even this out. Their own error is below 0.2%.
    const [vm, rm] = [70, 100];
    for (const r of range(5, 1000, 3000)) {
      const rise = (pressureDeficit(r - 2, vm, rm) - pressureDeficit(r + 2, vm, rm)) / 4;
      expectShare(rise, 1.1 * (vm * tangentialShare(r / rm)) ** 2 / r, 0.005);
    }
  });

  it('is rho * vm² times the share', () => {
    expect(pressureDeficit(0, 70, 100)).toBeCloseTo(1.1 * 4900 * deficitShare(0), 9);
  });
});

describe('funnelRadius', () => {
  it('is where the deficit equals that of the height below the base', () => {
    // From the tip, which is in the table, to 1 cm below the base, which is far beyond it.
    for (const z of [...range(0, 599, 599), 599.9, 599.99]) {
      const r = funnelRadius(z, 600, 70, 100);
      expectShare(4900 * deficitShare(r / 100), 9.81 * (600 - z), 1e-9);
    }
    expect(funnelRadius(599.99, 600, 70, 100)).toBeGreaterThan(2000);
  });

  it('reaches the ground just above the touchdown speed', () => {
    const speed = touchdownSpeed(600);
    expect(funnelRadius(0, 600, speed * 0.9999, 100)).toBe(0);
    expect(funnelRadius(0, 600, speed * 1.0001, 100)).toBeGreaterThan(0);
    expect(funnelRadius(0, 600, speed * 1.0001, 100)).toBeLessThan(5);
  });

  it('is 0 below the tip and without a vortex, and has no limit from the base up', () => {
    expect(funnelRadius(100, 600, 40, 100)).toBe(0);
    expect(funnelRadius(400, 600, 0, 100)).toBe(0);
    expect(funnelRadius(600, 600, 40, 100)).toBe(Infinity);
    expect(funnelRadius(700, 600, 0, 100)).toBe(Infinity);
  });
});
