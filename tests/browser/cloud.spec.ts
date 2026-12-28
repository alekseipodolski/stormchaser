import { expect, test } from '@playwright/test';

// The picture of the cloud in the scene. Its shape, its shadow and jumps in time are checked in storm-nodes.spec.ts. A frame
// takes the software renderer about a second, so there is no grass, and the picture is small.

for (const [backend, search] of [['webgpu', ''], ['webgl', '&renderer=webgl']] as const) {
  test(`draws the cloud on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // 15 km southeast of the storm, while it has a tornado, a wall cloud and a clear slot.
    await page.goto(`./?panel=off&look=clean&curtain=0&grass=0&storm=1230&pause&camera=22626,-3773,2,315,16${search}`);
    await page.addStyleTag({ content: '#hint { display: none }' }); // fonts differ between systems
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0); // errors of the GPU are shown there
    expect(await page.locator('#app').getAttribute('data-backend')).toBe(backend);
    await expect(page).toHaveScreenshot('cloud.png');
  });

  // Its shape is checked in storm-nodes.spec.ts.
  test(`draws the funnel and the dust on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // 2 km southeast of the tornado when it is strongest.
    await page.goto(`./?panel=off&look=clean&curtain=0&grass=0&storm=1230&pause&camera=13433,5420,2,315,12${search}`);
    await page.addStyleTag({ content: '#hint { display: none }' });
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0);
    await expect(page).toHaveScreenshot('tornado.png');
  });
}

for (const [backend, search] of [['webgpu', ''], ['webgl', '&renderer=webgl']] as const) {
  test(`draws rain, hail and a flash of lightning on ${backend}`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // In the hail, 5 km from a flash to the ground, which has just begun. The rain of the core is behind it.
    await page.goto(`./?panel=off&look=clean&curtain=0&grass=0&storm=1250.7&pause&camera=17019,13834,2,195,8${search}`);
    await page.addStyleTag({ content: '#hint { display: none }' });
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0);
    expect(await page.locator('#app').getAttribute('data-backend')).toBe(backend);
    await expect(page).toHaveScreenshot('rain.png');
  });
}

test('gives the cloud a time of its own in the debug panel', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('./?grass=0&renderer=webgl');
  const cells = page.getByRole('region', { name: 'Debug panel' }).getByRole('row', { name: /^cloud/ }).getByRole('cell');
  await expect(cells.nth(1)).toHaveText(/^\d+\.\d\d ms$/);
  await expect(cells.nth(2)).toHaveText(/^\d+\.\d\d ms$/);
  await expect(cells.nth(2)).not.toHaveText('0.00 ms');
});
