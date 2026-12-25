import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { build } from 'vite';
import { bendBlade, bladePoint } from '../../src/render/grass-bend';
import type * as FieldGpu from '../helpers/field-gpu';
import { waveAt } from '../helpers/waves';

/** Builds the helper into a script that puts its exports into the global `fieldGpu`. */
async function bundle(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    build: { write: false, lib: { entry: 'tests/helpers/field-gpu.ts', formats: ['iife'], name: 'fieldGpu' } },
  });
  const output = [result].flat().flatMap((part) => ('output' in part ? part.output : []));
  const [chunk] = output;
  if (chunk?.type !== 'chunk' || output.length !== 1) throw new Error('Expected the bundle to be one script');
  return chunk.code;
}

/** That of `wavesOnGpu`, east and north, m/s. */
const wavyWind = (x: number, z: number) => [3.5 + (x - 30_000) / 200, 4.5 - (z + 20_000) / 150] as const;

let script = '';
test.beforeAll(async () => { script = await bundle(); });

type Gpu = { fieldGpu: typeof FieldGpu };

/** WebGPU works only on a page from a server. */
async function open(page: Page): Promise<void> {
  await page.goto('./?viewer');
  await page.addScriptTag({ content: script });
}

for (const webgl of [false, true]) {
  const name = webgl ? 'WebGL 2' : 'WebGPU';

  test(`bends the blades on ${name} by the same formula as the CPU`, async ({ page }) => {
    const cases: FieldGpu.BendCase[] = [];
    for (const speed of [0, 1, 5, 10, 25, 50, 90, 150]) {
      for (const [i, t] of [0.25, 0.5, 1].entries()) {
        const angle = speed + i * 2;
        const droop = [0.5 * Math.cos(i), 0.5 * Math.sin(i)] as const;
        cases.push({ wind: [speed * Math.cos(angle), speed * Math.sin(angle)], droop, bendSpeed: 9 + i * 7, t });
      }
    }
    await open(page);
    const points = await page.evaluate(async ({ forceWebGL, list }) => {
      const { bendOnGpu, start } = (window as unknown as Gpu).fieldGpu;
      return bendOnGpu(await start(forceWebGL), list);
    }, { forceWebGL: webgl, list: cases });
    for (const [i, { wind, droop, bendSpeed, t }] of cases.entries()) {
      const bent = bendBlade(wind, droop, bendSpeed);
      const [along, up] = bladePoint(t, bent);
      const expected = [bent.direction[0] * along, bent.direction[1] * along, up, bent.tip];
      // A tenth of a millimeter on a blade of 1 m.
      for (const [j, value] of expected.entries()) expect(Math.abs((points[i]?.[j] ?? NaN) - value)).toBeLessThan(1e-4);
    }
  });

  test(`keeps the blades still on ${name} 30 km from the origin`, async ({ page }) => {
    const spacing = 0.085;
    const start = [30_012.345, -30_067.891] as const;
    // The camera creeps by 0.3 mm at a time, less than the step of a 32-bit float there, and crosses the edge of a tile.
    const cameras = Array.from({ length: 24 }, (_, i) => [start[0] + i * 3e-4, start[1] + (i % 2) * 1.4] as const);
    const tile = [Math.floor(start[0] / (spacing * 16)), Math.floor(start[1] / (spacing * 16))] as const;
    await open(page);
    const blades = await page.evaluate(async ({ forceWebGL, ...options }) => {
      const { bladesOnGpu, start: startGpu } = (window as unknown as Gpu).fieldGpu;
      return bladesOnGpu(await startGpu(forceWebGL), options.cameras, options.spacing, options.tile);
    }, { forceWebGL: webgl, cameras, spacing, tile });

    const place = (camera: number, blade: number, axis: 0 | 1) =>
      (blades[camera]?.[blade]?.[axis] ?? NaN) + (cameras[camera]?.[axis] ?? NaN);
    for (let blade = 0; blade < 16; blade++) {
      for (let camera = 1; camera < cameras.length; camera++) {
        // 0.05 mm is a twentieth of a pixel 1 m from the eyes at 1080p.
        for (const axis of [0, 1] as const) expect(Math.abs(place(camera, blade, axis) - place(0, blade, axis))).toBeLessThan(5e-5);
        expect(blades[camera]?.[blade]?.slice(2)).toEqual(blades[0]?.[blade]?.slice(2)); // still the same blade
      }
    }
    const numbers = blades[0]?.flatMap((values) => values.slice(2)) ?? [];
    expect(new Set(numbers).size).toBe(32);
    for (const value of numbers) expect(value >= 0 && value < 1).toBe(true);
  });

  test(`reads the given wind from the map on ${name}`, async ({ page }) => {
    const camera = [30_012.3, -20_067.8] as const;
    const offsets = [[0, 0], [1, 2], [-37, 80], [200, -310], [-450, 20], [480, 480], [-900, 700], [0, -1000]] as const;
    await open(page);
    const winds = await page.evaluate(async ({ forceWebGL, from, places }) => {
      const { start, windOnGpu } = (window as unknown as Gpu).fieldGpu;
      return windOnGpu(await start(forceWebGL), from, places);
    }, { forceWebGL: webgl, from: camera, places: offsets });
    for (const [i, [x, z]] of offsets.entries()) {
      const east = 10 + 5 * Math.sin((camera[0] + x) / 200);
      const north = 5 * Math.sin(-(camera[1] + z) / 300);
      expect(Math.abs((winds[i]?.[0] ?? NaN) - east)).toBeLessThan(0.03); // m/s
      expect(Math.abs((winds[i]?.[1] ?? NaN) - north)).toBeLessThan(0.03);
    }
  });

  test(`draws the waves over the crops on ${name} as the CPU adds them up`, async ({ page }) => {
    // The places are middles of the cells of the map, so that nothing is blended, and closer to every camera than the end of the map begins.
    const places = Array.from({ length: 60 }, (_, i) => [30_000.25 + 1.5 * (i % 10), -20_010.25 + 3.5 * Math.floor(i / 10)] as const);
    // Half an hour and two hours after the start, and seen from another place, over the edge of a cell where packets are born.
    const moments = [
      { camera: [30_012.3, -20_007.8], seconds: 1800.4 }, { camera: [30_012.3, -20_007.8], seconds: 7205.1 },
      { camera: [29_981.6, -19_960.2], seconds: 1800.4 },
    ] as const;
    await open(page);
    const results = await page.evaluate(async ({ forceWebGL, ...options }) => {
      const { start, wavesOnGpu } = (window as unknown as Gpu).fieldGpu;
      return wavesOnGpu(await start(forceWebGL), options.moments, options.places);
    }, { forceWebGL: webgl, moments, places });
    for (const [i, { seconds }] of moments.entries()) {
      const expected = places.map((place) => waveAt(place, seconds, wavyWind));
      expect(Math.max(...expected) - Math.min(...expected)).toBeGreaterThan(0.5); // there are waves
      for (const [j, value] of expected.entries()) expect(Math.abs((results[i]?.[j] ?? NaN) - value)).toBeLessThan(0.02);
    }
  });

  test(`follows the storm from before its first moment to another run on ${name}`, async ({ page }) => {
    // Middles of the cells of the map, so that nothing is blended.
    const offsets = [[2, 2], [-38, 82], [202, -310], [-250, 22]] as const;
    await open(page);
    const { before, runs } = await page.evaluate(async ({ forceWebGL, places }) => {
      const { start, stormWindOnGpu } = (window as unknown as Gpu).fieldGpu;
      return stormWindOnGpu(await start(forceWebGL), places);
    }, { forceWebGL: webgl, places: offsets });
    for (const [east, north] of before) expect([east, north]).toEqual([0, 0]);
    expect(runs).toHaveLength(2);
    for (const { gpu, cpu } of runs) {
      for (const [i, wind] of cpu.entries()) {
        const allowed = 0.05 + 0.01 * Math.hypot(...wind); // m/s, as in gpu-tolerance.ts
        for (const axis of [0, 1]) expect(Math.abs((gpu[i]?.[axis] ?? NaN) - (wind[axis] ?? NaN))).toBeLessThan(allowed);
      }
    }
  });
}
