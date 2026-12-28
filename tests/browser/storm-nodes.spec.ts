import { expect, test } from '@playwright/test';
import { cloudHoles, cloudShadow, drawnFunnel, rainAlongRays, swirlTolerance, tolerances } from '../helpers/gpu-tolerance';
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
  test(`gives the same wind, pressure and precipitation on the CPU and on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compare(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results).toHaveLength(4 * (6 + 4) + 1);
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
    expect(found.results).toHaveLength(4 * (6 + 1) + 1);
    for (const { name, worst, inEdge } of found.results) {
      expect(worst.density, name).toBeLessThanOrEqual(1);
      expect(worst.distance, name).toBeLessThanOrEqual(1);
      expect(inEdge, name).toBeGreaterThan(500); // the points have met the surface of the cloud
    }
  });
}

for (const backend of ['webgl', 'webgpu']) {
  test(`draws the rain of the radar along rays on ${backend}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareRain(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    // The rays have met no rain, the edge of it and the core.
    for (const count of [found.dry, found.between, found.opaque]) expect(count).toBeGreaterThan(300);
    expect(found.mean).toBeLessThanOrEqual(rainAlongRays.mean);
    expect(found.p95).toBeLessThanOrEqual(rainAlongRays.p95);
    expect(found.thickness).toBeLessThanOrEqual(rainAlongRays.thickness);
    expect(found.hiddenDry).toBeLessThanOrEqual(rainAlongRays.hidden);
    expect(found.withShafts).toBeLessThanOrEqual(rainAlongRays.meanWithShafts);
    expect(found.byShafts).toBeGreaterThan(0.02);
  });

  test(`puts the rain before, between and behind the tornado and the cloud on ${backend}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareRainBetween(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results).toHaveLength(2);
    for (const { first, between, mean, p95 } of found.results) {
      expect(between).toBeGreaterThan(100);
      expect(mean, `tornado first: ${first}`).toBeLessThanOrEqual(rainAlongRays.mean);
      expect(p95, `tornado first: ${first}`).toBeLessThanOrEqual(rainAlongRays.p95);
    }
  });

  test(`gives the same funnel and dust on the CPU and on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareFunnel(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results.length).toBeGreaterThan(4 * 4);
    for (const { name, worst, met, swirlError } of found.results) {
      expect(swirlError.p99, `${name}, ${swirlError.count} points`).toBeLessThanOrEqual(swirlTolerance);
      expect(worst.depth, name).toBeLessThanOrEqual(1);
      expect(worst.radius, name).toBeLessThanOrEqual(1);
      expect(worst.dust, name).toBeLessThanOrEqual(1);
      expect(met.surface, name).toBeGreaterThan(500); // the points have met the surface of the funnel
    }
    for (const quantity of ['inside', 'dust', 'radius'] as const) {
      expect(Math.max(...found.results.map(({ met }) => met[quantity]))).toBeGreaterThan(500);
    }
  });

  test(`draws the funnel with the radius of the CPU and a rope without gaps on ${backend}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.drawFunnel(forceWebGL), backend === 'webgl');
    await info.attach('outline', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.results).toHaveLength(4 * 4 * 3);
    const [least, most] = drawnFunnel.faint;
    for (const { name, heights, inside, outside, faint: [low, high] } of found.results) {
      expect(heights, name).toBeGreaterThan(50);
      expect({ inside, outside }, name).toEqual({ inside: 0, outside: 0 });
      expect(low, name).toBeGreaterThan(least);
      expect(high, name).toBeLessThan(most);
    }
    expect(Math.max(...found.results.map(({ checked }) => checked))).toBeGreaterThan(100);
    expect(found.gaps.length).toBeGreaterThan(9);
    expect(found.gaps.filter(({ name }) => name.startsWith('wide funnel'))).toHaveLength(3 * 3);
    for (const { name, seen } of found.gaps) expect(seen, name).toBe(0);
  });
}

for (const backend of ['webgl', 'webgpu']) {
  test(`puts the shadow of the cloud where the CPU finds it on ${backend}`, async ({ page }, info) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.compareCloudShadow(forceWebGL), backend === 'webgl');
    await info.attach('comparison', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
    expect(found.backend).toBe(backend);
    expect(found.mean).toBeLessThanOrEqual(cloudShadow.mean);
    expect(found.p90).toBeLessThanOrEqual(cloudShadow.p90);
    // The points have met the shadow and the sun, and the cloud does not hide the whole sky anywhere.
    expect(found.dark).toBeGreaterThan(50);
    expect(found.sunny).toBeGreaterThan(50);
    expect(found.leastSky).toBeGreaterThan(0);
  });

  test(`keeps nothing of the old cloud after a jump in time on ${backend}`, async ({ page }) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.jumpWithCloud(forceWebGL), backend === 'webgl');
    expect(found.backend).toBe(backend);
    expect(found.covered).toBeGreaterThan(0.2);
    expect(found.toOld).toBeGreaterThan(0.1);
    expect(found.toFresh).toBeLessThan(1e-3);
  });

  // Every change of the time of day began the picture anew, so with a running clock only one pixel of a block had a ray: a fine mesh.
  test(`keeps the collected picture while the clock runs, and nothing of it after a jump of the clock on ${backend}`, async ({ page }) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.runClock(forceWebGL), backend === 'webgl');
    expect(found.backend).toBe(backend);
    expect(found.running).toBeLessThan(0.2 * found.once);
    expect(found.jump).toBeGreaterThan(found.once);
    expect(found.toFresh).toBeLessThan(1e-3);
  });

  test(`gives calm tiles rays in every other frame, in turn, and the others always on ${backend}`, async ({ page }) => {
    const { frames, ...found } = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.chooseCalmTiles(forceWebGL), backend === 'webgl');
    expect(found.backend).toBe(backend);
    // The second tile has a near ray and the third one is busy.
    expect(frames).toEqual([[0, 1, 1, 1, 0, 1], [1, 1, 1, 0, 1, 0]]);
  });

  test(`draws the same storm with fewer rays in calm tiles on ${backend}`, async ({ page }) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.drawWithCalmTiles(forceWebGL), backend === 'webgl');
    expect(found.backend).toBe(backend);
    expect(found.left).toBe(18); // frames, after the rest
    expect(found.mean).toBeGreaterThan(0); // else no tile was calm
    expect(found.mean / found.brightest).toBeLessThan(2e-3);
  });

  test(`gives the same light of the cloud with and without the tornado in the same pass on ${backend}`, async ({ page }) => {
    const found = await page.evaluate((forceWebGL) => (window as unknown as Exposed).stormPage.drawLightBesideTornado(forceWebGL), backend === 'webgl');
    expect(found.backend).toBe(backend);
    // The places are in the shadow and in the light, and the tornado is in the picture.
    for (const share of [found.dark, found.bright]) expect(share).toBeGreaterThan(0.1);
    expect(found.hidden).toBeGreaterThan(0.01);
    for (const most of [found.light, found.tornado]) expect(most).toBeLessThan(1e-3); // a half float has 0.0005 below 1
  });

  test(`draws the shadow in the air before the ground as far as the horizon in every frame on ${backend}`, async ({ page }) => {
    for (const height of [2, 300, 3000]) {
      // oxlint-disable-next-line no-await-in-loop
      const found = await page.evaluate(([forceWebGL, up]) => (window as unknown as Exposed).stormPage.hideCloudBehindGround(forceWebGL, up),
        [backend === 'webgl', height] as const);
      expect(found.backend).toBe(backend);
      expect(found.covered).toBeGreaterThan(0.5);
      expect(found.hidden, `${height} m`).toEqual(found.hidden.map(() => 0));
    }
  });
}

// A ray that runs out of steps along the surface of the cloud shows the sky where there is cloud behind it.
for (const backend of ['webgl', 'webgpu']) {
  for (const [day, seed] of [['weak', 1], ['moderate', 1], ['moderate', 2], ['strong', 3], ['extreme', 1]] as const) {
    test(`shows no sky through the cloud of a ${day} day, seed ${seed}, on ${backend}`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const found = await page.evaluate(([forceWebGL, ...run]) => (window as unknown as Exposed).stormPage.seeThroughCloud(forceWebGL, ...run),
        [backend === 'webgl', day, seed] as const);
      await info.attach('holes', { body: JSON.stringify(found, null, 1), contentType: 'application/json' });
      expect(found.backend).toBe(backend);
      expect(found.results).toHaveLength(3 * 5);
      for (const { name, thick } of found.results) expect(thick, name).toBeGreaterThan(500);
      expect(found.results.filter(({ thick, holes }) => holes / thick > cloudHoles)).toEqual([]);
    });
  }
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

test('plays exactly the storm of createStorm in the worker', { tag: '@critical' }, async ({ page }) => {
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
