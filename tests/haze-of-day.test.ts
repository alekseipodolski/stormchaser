import { expect, it } from 'bun:test';
import { hazeDays, hazeMoisture } from '../src/config/sky';
import type { HazeKind } from '../src/config/sky';
import { hazeOfDay } from '../src/render/haze-of-day';

const kinds = Object.keys(hazeDays) as HazeKind[];

it.each(kinds)('gives the %s day at its moisture', (kind) => {
  const haze = hazeOfDay(hazeMoisture[kind]);
  for (const key of ['scattering', 'absorption', 'scaleHeight', 'asymmetry'] as const) {
    expect(haze[key] / hazeDays[kind][key]).toBeCloseTo(1, 9);
  }
});

it('gets denser with the moisture, and stays within the three days', () => {
  const densities = [0.008, 0.0125, 0.013, 0.0135, 0.014, 0.0145, 0.015, 0.0155, 0.02].map((qv0) => hazeOfDay(qv0).scattering);
  expect(densities).toEqual(densities.toSorted((a, b) => a - b));
  expect(densities[0]).toBeCloseTo(hazeDays.clear.scattering, 12);
  expect(densities.at(-1)).toBeCloseTo(hazeDays.thick.scattering, 12);
});
