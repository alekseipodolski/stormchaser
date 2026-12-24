import { expect, test } from '@playwright/test';

// The picture of the cloud in the scene. Its shape, its shadow and jumps in time are checked in storm-nodes.spec.ts. A frame
// takes the software renderer about a second, so there is no grass, and the picture is small.

for (const [backend, search] of [['webgpu', ''], ['webgl', '&renderer=webgl']] as const) {
  test(`draws the cloud on ${backend}`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // 15 km southeast of the storm, while it has a tornado, a wall cloud and a clear slot.
    await page.goto(`./?panel=off&grass=0&storm=1230&pause&camera=22626,-3773,2,315,16${search}`);
    await page.addStyleTag({ content: '#hint { display: none }' }); // fonts differ between systems
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0); // errors of the GPU are shown there
    expect(await page.locator('#app').getAttribute('data-backend')).toBe(backend);
    await expect(page).toHaveScreenshot('cloud.png');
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
