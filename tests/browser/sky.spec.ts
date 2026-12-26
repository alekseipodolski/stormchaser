import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { sunPosition, toJulianDay } from '../../src/atmosphere/sun';
import { hazeDays, place } from '../../src/config/sky';
import type { HazeKind } from '../../src/config/sky';
import { ambientLight, buildSkyTables, lightAlong, skyLight, sunlight } from '../../src/render/sky-model';
import type { Rgb } from '../../src/render/sky-model';
import type * as SkyPage from '../helpers/sky-page';
import { heights, moments, points } from '../helpers/sky-points';

/** Builds the helper alone into a script that puts its exports into the global `skyPage`. */
async function bundle(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    build: { write: false, lib: { entry: 'tests/helpers/sky-page.ts', formats: ['iife'], name: 'skyPage' } },
  });
  const [chunk] = [result].flat().flatMap((one) => ('output' in one ? one.output : []));
  if (chunk?.type !== 'chunk') throw new Error('Expected a script');
  return chunk.code;
}

/** The usual day lies between the two. */
const hazes: HazeKind[] = ['clear', 'thick'];
/** Steps of the sums that the tables are compared with. */
const steps = 1000;

// The limits were set before the first comparison. Differences of light are relative to the value, or to 2% of the
// brightest sky of the moment where the value is smaller.
const limits = { sky: 0.05, hazeLight: 0.05, hazeTransmittance: 0.02, sunlight: 0.02, above: 0.02, below: 0.02 };

for (const [backend, haze] of ['webgpu', 'webgl'].flatMap((name) => hazes.map((day) => [name, day] as const))) {
  test(`the tables of the sky agree with the model on ${backend}, ${haze} day`, async ({ page }) => {
    test.setTimeout(120_000);
    const tables = buildSkyTables(hazeDays[haze]);
    await page.goto('./?viewer'); // any page of the origin without a renderer: WebGPU needs a secure one
    await page.addScriptTag({ content: await bundle() });
    const worst: Record<string, { error: number; where: string }> = {};
    for (const { name, time } of moments) {
      for (const height of heights) {
        // One renderer after another.
        // oxlint-disable-next-line no-await-in-loop
        const measured = await page.evaluate(([webgl, at, h, air]) =>
          (window as unknown as { skyPage: typeof SkyPage }).skyPage.measure(webgl, at, h, air),
        [backend === 'webgl', time, height, haze] as const);
        expect(measured.backend).toBe(backend);

        const sun = sunPosition(toJulianDay(time), place);
        const muSun = Math.sin(sun.apparentElevation);
        const flat = Math.cos(sun.apparentElevation);
        const expected = points.map(({ direction: [east, north, up], distance }) => {
          const nu = east * Math.sin(sun.azimuth) * flat + north * Math.cos(sun.azimuth) * flat + up * muSun;
          const ray = { height, mu: up, muSun, nu };
          const along = lightAlong(tables, ray, distance, steps);
          return {
            sky: skyLight(tables, ray, steps), hazeLight: along.light, hazeTransmittance: along.transmittance,
            sunlight: sunlight(tables, distance / 10, muSun), ...ambientLight(tables, distance / 10, muSun),
          };
        });
        const brightest = Math.max(...expected.flatMap(({ sky }) => sky));
        for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
          for (const [i, value] of expected.entries()) {
            const got = measured.values[key][i] as Rgb;
            const smallest = key === 'hazeTransmittance' ? 1 : 0.02 * brightest;
            const error = Math.max(...value[key].map((x, c) => Math.abs((got[c] ?? NaN) - x) / Math.max(x, smallest)));
            if (!(error <= (worst[key]?.error ?? 0))) {
              worst[key] = { error, where: `${name}, camera at ${height} m, point ${i}: ${got.join(' ')} instead of ${value[key].join(' ')}` };
            }
          }
        }
      }
    }
    for (const [key, limit] of Object.entries(limits)) {
      expect.soft(worst[key]?.error, `${key}: ${worst[key]?.where}`).toBeLessThan(limit);
    }
    test.info().annotations.push({ type: 'worst', description: JSON.stringify(worst) });
    console.log(Object.entries(worst).map(([key, { error }]) => `${key} ${(100 * error).toFixed(2)}%`).join(', '));
  });
}
