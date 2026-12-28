import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Opens the page without the debug panel, waits for the first frame and returns the backend it really runs on. */
async function openScene(page: Page, search = ''): Promise<string | null> {
  await page.goto(`./?panel=off&look=clean&storm=480&pause&cloud=0&${search}`); // the grass has to stand still; cloud.spec.ts draws the cloud
  await page.addStyleTag({ content: '#hint { display: none }' }); // fonts differ between systems
  await page.locator('#app[data-backend][data-storm]').waitFor();
  await expect(page.locator('#problem')).toHaveCount(0); // errors of the GPU are shown there
  return page.locator('#app').getAttribute('data-backend');
}

/** The view of scene.png: 25 m over the ground, where the page itself began until 2026-12-28. */
const above = 'camera=35,-20,25,20,-8';

test('draws the scene on forced WebGL 2', async ({ page }) => {
  expect(await openScene(page, `${above}&renderer=webgl`)).toBe('webgl');
  await expect(page).toHaveScreenshot('scene.png');
});

test('draws the same scene on WebGPU', { tag: '@critical' }, async ({ page }) => {
  expect(await openScene(page, above)).toBe('webgpu');
  await expect(page).toHaveScreenshot('scene.png');
});

// The highest point of the benchmark flight: distant ground and wide grid lines, which the start of the scene lacks.
for (const [backend, search] of [['webgpu', ''], ['webgl', 'renderer=webgl']]) {
  test(`draws the middle of the benchmark flight on ${backend}`, async ({ page }) => {
    expect(await openScene(page, `flyover=0.5&${search}`)).toBe(backend);
    await expect(page).toHaveScreenshot('flyover.png');
  });
}

// Toward the sun just before it sets: the disc, the halo and the haze over the ground.
// WebGL draws the edges of thin blades a little differently in so many pixels that it needs a picture of its own.
for (const [backend, search, picture] of [['webgpu', '', 'sunset.png'], ['webgl', 'renderer=webgl', 'sunset-webgl.png']] as const) {
  test(`draws the sunset on ${backend}`, async ({ page }) => {
    expect(await openScene(page, `date=2016-05-24&time=20:35&camera=0,0,2,295,10&${search}`)).toBe(backend);
    await expect(page).toHaveScreenshot(picture);
  });
}

// The strong wind lays the blades to one side. Their glint must have no edge below a low sun.
test('draws grass in a strong wind against the sunset', async ({ page }) => {
  await openScene(page, 'renderer=webgl&wind=40&date=2016-05-24&time=20:30&camera=13500,7350,3,295,-4');
  await expect(page).toHaveScreenshot('sunset-wind.png');
});

test('falls back to WebGL 2 without a WebGPU adapter', { tag: '@critical' }, async ({ page }) => {
  await page.addInitScript('GPU.prototype.requestAdapter = async () => null');
  expect(await openScene(page, above)).toBe('webgl');
  await expect(page).toHaveScreenshot('scene.png');
});

test('explains that neither WebGPU nor WebGL 2 works', async ({ page }) => {
  await page.addInitScript(`
    GPU.prototype.requestAdapter = async () => null;
    HTMLCanvasElement.prototype.getContext = () => null;
  `);
  await page.goto('./');
  await expect(page.locator('#app')).toHaveText(/needs WebGPU or WebGL 2/);
});

test('fits the scene to a resized window', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await openScene(page, `${above}&renderer=webgl`);
  await page.setViewportSize({ width: 960, height: 540 });
  await expect(page).toHaveScreenshot('scene.png');
});

test('stops flying when the window loses focus', async ({ page }) => {
  await openScene(page, 'renderer=webgl&grass=0');
  const picture = async () => (await page.screenshot()).toString('base64');

  const start = await picture();
  await page.keyboard.down('KeyE');
  await expect.poll(picture).not.toBe(start);

  await page.evaluate(() => dispatchEvent(new Event('blur')));
  const stopped = await picture();
  await page.waitForTimeout(300);
  expect(await picture()).toBe(stopped);
});
