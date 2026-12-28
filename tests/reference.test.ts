import { describe, expect, it } from 'bun:test';
import golden from '../reference/golden.json';

// Stage 1 compares the simulation with these blocks, so a regenerated file must keep the cases from SPEC §4 and §5.
describe('reference/golden.json', () => {
  it('has thermodynamic results for every reference moisture', () => {
    expect(golden.thermo.map((row) => row.qv0)).toEqual([0.012, 0.013, 0.014, 0.015, 0.016]);
    for (const { ours } of golden.thermo) {
      expect(ours.cape).toBeGreaterThan(0);
      expect(ours.cin).toBeLessThan(0);
      expect(ours.lcl).toBeLessThan(ours.lfc);
      expect(ours.lfc).toBeLessThan(ours.el);
    }
  });

  it('has the four hodographs with their parameters', () => {
    expect(golden.wind.map(({ name, params }) => [name, ...params.sfc, params.L, params.S])).toEqual([
      ['weak', -1, 4, 4, 8],
      ['moderate', -2, 6, 8, 14],
      ['strong', -3, 8, 12, 18],
      ['extreme', -4, 8, 15, 17],
    ]);
  });

  it('has a vortex normalized to its maximum wind at the core radius', () => {
    expect(golden.vortex.find((row) => row.x === 1)?.v).toBe(1);
    expect(golden.centralDeficit).toBeCloseTo(1.702, 3);
  });

  it('has the funnel touchdown speeds and the funnel shape', () => {
    expect(golden.funnel.map((row) => row.base)).toEqual([400, 600, 800, 1000]);
    const radii = golden.funnelShape.map((row) => row.r);
    expect(radii).toHaveLength(7);
    expect(radii).toEqual(radii.toSorted((a, b) => a - b));
  });
});
