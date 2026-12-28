import { chromium, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab } from '../helpers/player-page';

// The tests mostly wait for the clock, so they run side by side.
test.describe.configure({ mode: 'parallel' });

/** Starts a short run without the cloud. The software renderer draws 1080p slowly, so even that gives only a few frames. */
async function start(page: Page, search = '', seconds = 1): Promise<void> {
  await page.goto(`./?benchmark&seconds=${seconds}&cloud=0&${search}`);
  await page.getByRole('button', { name: 'Start' }).click();
}

const distribution = {
  mean: expect.any(Number), median: expect.any(Number), p95: expect.any(Number), p99: expect.any(Number), max: expect.any(Number),
};

/** With the budget of docs/PLAN.md in ms. */
const drawn = [['sky', null], ['scene', null], ['grass and crops', 1.5], ['ground and roads', 2], ['post-processing', 1.5]] as const;

for (const { backend, search, method } of [
  { backend: 'webgpu', search: '', method: 'timestamp-query' },
  { backend: 'webgl', search: 'renderer=webgl', method: 'EXT_disjoint_timer_query_webgl2' },
]) {
  test(`measures a flight and gives the report on ${backend}`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await start(page, search, 4); // the CI machine has needed 1.3 s for a frame, and the report has to have several
    // The CI machine needs several seconds for a frame of 1080p with grass, and the flight has to be drawn twice.
    await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText('This is a shortened run')).toBeVisible();
    await expect(page.getByText('This is a run without the cloud')).toBeVisible();

    const downloading = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download JSON' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(new RegExp(`^stormchaser-benchmark-${backend}-shortened-without-cloud-.*Z\\.json$`));
    const text = await new Blob(await Array.fromAsync(await download.createReadStream())).text();
    const { raw, ...report } = JSON.parse(text);

    expect(report).toMatchObject({
      schemaVersion: 1,
      build: { commit: expect.stringMatching(/^[0-9a-f]{40}$/), dirty: expect.any(Boolean), devServer: false },
      shortened: true,
      cloud: false,
      durationSeconds: 4,
      backend,
      drawingBuffer: { width: 1920, height: 1080 }, // the window is 960×540
      gpuTimer: { method },
      framesWithoutTimings: 0,
      frameInterval: distribution,
      cpuPerFrame: distribution,
    });
    // The tables of the sky are drawn only in frames in which the camera has gone up or down.
    const passes = Object.fromEntries(report.passes.map((pass: { name: string }) => [pass.name, pass]));
    expect(passes).toEqual(Object.fromEntries(drawn.map(([name, budget]) =>
      [name, { name, budget, cpu: distribution, gpu: distribution, lostGpuSamples: 0 }])));
    expect(report.display.refreshRateHz).toBeGreaterThan(0);
    expect(report.adapter.vendor).not.toBe('');
    // A software renderer needs time for every pixel, so a zero would mean that nothing was measured.
    for (const [name] of drawn) expect(passes[name].gpu.median).toBeGreaterThan(0);

    expect(Object.keys(raw).toSorted()).toEqual(
      ['cpu', 'interval', 'time', ...drawn.flatMap(([name]) => [`${name} cpu`, `${name} gpu`])].toSorted());
    for (const values of Object.values(raw)) expect(values).toHaveLength(report.frameCount);
    expect(raw.time[0]).toBe(0);
    // The last frame starts before the end, but its time is rounded in the report: 3999.9999 becomes 4000.
    expect(raw.time.at(-1)).toBeLessThanOrEqual(4000);

    await page.getByRole('button', { name: 'Copy JSON' }).click();
    await expect(page.getByText('Copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  });
}

const noResults = (page: Page) => page.getByRole('heading', { name: 'No results' });

test('gives no results if the window was resized', async ({ page }) => {
  await start(page, 'renderer=webgl');
  await page.locator('canvas').waitFor();
  await page.setViewportSize({ width: 800, height: 540 });
  await expect(noResults(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(/window size or zoom changed/);
  await expect(page.getByRole('link', { name: 'Download JSON' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
});

test('gives no results if the tab was hidden', async ({ page }) => {
  await start(page, 'renderer=webgl');
  // A headless page never becomes hidden by itself, so the event is sent by hand.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(noResults(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(/tab was hidden/);
  await page.waitForTimeout(1500); // the scene, already on its way, must not appear under the message
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('gives no results if the graphics device was lost', async () => {
  // A browser of its own, because this really crashes the GPU process.
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await start(page);
    await page.locator('canvas').waitFor();
    const devtools = await browser.newBrowserCDPSession();
    await devtools.send('Browser.crashGpuProcess');
    await expect(noResults(page)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText(/device stopped working/);
  } finally {
    await browser.close();
  }
});

test('explains that neither WebGPU nor WebGL 2 works', async ({ page }) => {
  await page.addInitScript(`
    GPU.prototype.requestAdapter = async () => null;
    HTMLCanvasElement.prototype.getContext = () => null;
  `);
  await start(page);
  await expect(page.getByRole('alert')).toHaveText(/needs WebGPU or WebGL 2/);
});

test('is linked from the scene and lets choose the renderer', async ({ page }) => {
  await page.goto('./?grass=0&cloud=0&renderer=webgl');
  await (await openTab(page, 'Dev')).getByRole('link', { name: 'Benchmark' }).click();
  await expect(page.getByText('Renderer: WebGPU')).toBeVisible();
  await page.getByRole('link', { name: 'Use WebGL 2' }).click();
  await expect(page.getByText('Renderer: WebGL 2')).toBeVisible();
  await expect(page).toHaveURL(/\?benchmark=?&renderer=webgl$/);
});
