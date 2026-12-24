import { expect, test } from '@playwright/test';
import { tolerances } from '../helpers/gpu-tolerance';
import type * as StormPage from '../helpers/storm-page';
import { buildStormPage, openStormPage } from '../helpers/storm-page-build';

// The storm on the page: its worker, and the wind and the precipitation on the GPU against those on the CPU.

type Exposed = { stormPage: typeof StormPage };

let files: Map<string, string>;
test.beforeAll(async () => { files = await buildStormPage(); });

let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', ({ message }) => problems.push(message));
  await openStormPage(page, files);
});
test.afterEach(() => expect(problems).toEqual([]));

for (const backend of ['webgl', 'webgpu']) {
  test(`gives the same wind, pressure and precipitation on the CPU and on ${backend}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compare(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results).toHaveLength(4 * (6 + 3));
    for (const { name, worst } of found.results) {
      for (const [quantity, { used, ...where }] of Object.entries(worst)) {
        expect(used, `${name}: ${quantity}, ${JSON.stringify(where)}`).toBeLessThanOrEqual(1);
      }
    }
    // The points have met the strong parts of the storm.
    const highest = (quantity: 'wind' | 'pressure' | 'rain' | 'hail') => Math.max(...found.results.map((result) => result.highest[quantity]));
    expect(highest('wind')).toBeGreaterThan(100);
    expect(highest('pressure')).toBeGreaterThan(15_000);
    expect(highest('rain')).toBeGreaterThan(50);
    expect(highest('hail')).toBeGreaterThan(15);
  });
}

for (const backend of ['webgl', 'webgpu']) {
  test(`gives the same cloud on the CPU and on ${backend}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareCloud(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results).toHaveLength(4 * (6 + 1));
    for (const { name, worst, inEdge } of found.results) {
      expect(worst.density, name).toBeLessThanOrEqual(1);
      expect(worst.distance, name).toBeLessThanOrEqual(1);
      expect(inEdge, name).toBeGreaterThan(500); // the points have met the surface of the cloud
    }
  });
}

for (const backend of ['webgl', 'webgpu']) {
  test(`gives the same values in vertex and compute shaders on ${backend}`, async ({ page }) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareStages(forceWebGL), backend === 'webgl');
    expect(found.cpu[3]).toBeGreaterThan(5);
    const { fixed, share } = tolerances.wind;
    for (const values of [found.vertex, found.compute]) {
      const [cpuWind, gpuWind] = [found.cpu.slice(0, 3), values.slice(0, 3)];
      const difference = Math.hypot(...cpuWind.map((value, i) => value - (gpuWind[i] ?? NaN)));
      expect(difference).toBeLessThanOrEqual(fixed + share * Math.hypot(...cpuWind));
      const [cpuRain = NaN, gpuRain = NaN] = [found.cpu[3], values[3]];
      expect(Math.abs(cpuRain - gpuRain)).toBeLessThanOrEqual(tolerances.rain.fixed + tolerances.rain.share * cpuRain);
    }
  });
}

test('plays exactly the storm of createStorm in the worker', async ({ page }) => {
  const found = await page.evaluate(() => (window as unknown as Exposed).stormPage.checkWorker(1));
  expect(found.problems).toEqual([]);
  expect(found.moments).toBeGreaterThan(100);
  expect(found.maps).toBeGreaterThan(6);
});

test('never shows a jump that was replaced by another one', async ({ page }) => {
  expect(await page.evaluate(() => (window as unknown as Exposed).stormPage.replaceJump())).toEqual([0, 700]);
});

test('does not block the page during a jump over an hour', async ({ page }, info) => {
  const found = await page.evaluate(() => (window as unknown as Exposed).stormPage.measureJumps(true));
  await info.attach('jumps', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
  // 50 ms is where browsers begin to call a task long, https://www.w3.org/TR/longtasks-1/.
  for (const { longest } of found.jumps) expect(longest).toBeLessThan(50);
});
