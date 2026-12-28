import { expect, test } from '@playwright/test';
import { openTimes } from '../helpers/player-page';

// The picture of the cloud in the scene. Its shape, its shadow and jumps in time are checked in storm-nodes.spec.ts. A frame
// takes the software renderer about a second, so there is no grass, and the picture is small.

for (const [backend, search] of [['webgpu', ''], ['webgl', '&renderer=webgl']] as const) {
  test(`draws the cloud on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // 15 km southeast of the storm, while it has a tornado, a wall cloud and a clear slot.
    await page.goto(`./?panel=off&look=clean&grass=0&storm=1230&pause&camera=22626,-3773,2,315,16${search}`);
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0); // errors of the GPU are shown there
    expect(await page.locator('#app').getAttribute('data-backend')).toBe(backend);
    await expect(page).toHaveScreenshot('cloud.png');
  });

  // Its shape is checked in storm-nodes.spec.ts.
  test(`draws the funnel and the dust on ${backend}`, { tag: backend === 'webgpu' ? '@critical' : [] }, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // 2 km southeast of the tornado when it is strongest.
    await page.goto(`./?panel=off&look=clean&grass=0&storm=1230&pause&camera=13433,5420,2,315,12${search}`);
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0);
    await expect(page).toHaveScreenshot('tornado.png');
  });
}

for (const [backend, search] of [['webgpu', ''], ['webgl', '&renderer=webgl']] as const) {
  test(`draws rain, hail and a flash of lightning on ${backend}`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    // In the hail, 5 km from a flash to the ground, which has just begun. The rain of the core is behind it.
    await page.goto(`./?panel=off&look=clean&grass=0&storm=1250.7&pause&camera=17019,13834,2,195,8${search}`);
    await page.locator('#app[data-backend][data-storm]').waitFor();
    await expect(page.locator('#problem')).toHaveCount(0);
    expect(await page.locator('#app').getAttribute('data-backend')).toBe(backend);
    await expect(page).toHaveScreenshot('rain.png');
  });
}

test('gives the cloud a time of its own in the settings', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('./?grass=0&renderer=webgl');
  const cells = (await openTimes(page)).getByRole('row', { name: /^cloud/ }).getByRole('cell');
  await expect(cells.nth(1)).toHaveText(/^\d+\.\d\d ms$/);
  await expect(cells.nth(2)).toHaveText(/^\d+\.\d\d ms$/);
  await expect(cells.nth(2)).not.toHaveText('0.00 ms');
});

/** Holds the key for the first frames, then stands as long. Brightness of the rows of the picture, 0..255, at the end of both. */
const rowsAfterFlight = ({ code, frames }: { code: string; frames: number }) => new Promise<{ moving: number[]; standing: number[] }>((resolve) => {
  const canvas = document.querySelector<HTMLCanvasElement>('#app canvas');
  if (!canvas) throw new Error('There is no picture.');
  const { width, height } = canvas;
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('The picture cannot be read.');
  const read = () => {
    context.drawImage(canvas, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    return Array.from({ length: height }, (_, y) => {
      let sum = 0;
      for (let x = 0; x < width; x++) sum += data[4 * (y * width + x) + 1] ?? 0; // green
      return sum / width;
    });
  };
  let frame = 0;
  let moving: number[] = [];
  const next = () => {
    if (frame === frames) {
      moving = read();
      dispatchEvent(new KeyboardEvent('keyup', { code }));
    }
    if (frame === 2 * frames) resolve({ moving, standing: read() });
    else requestAnimationFrame(next);
    frame++;
  };
  dispatchEvent(new KeyboardEvent('keydown', { code }));
  requestAnimationFrame(next);
});

// The old picture of the ground was looked for at the distance of the thin rain before it: a black band below the horizon, only while the camera moved.
test('draws no dark band on the ground while the camera rises', async ({ page }) => {
  await page.setViewportSize({ width: 64, height: 360 }); // few rays, but rows as low as in the game
  await page.goto('./?panel=off&look=clean&grass=0&seed=1&storm=1410&time=20:00&pause&camera=16609,6244,100,293,0');
  await page.locator('#app[data-backend=webgpu][data-storm]').waitFor();
  const { moving, standing } = await page.evaluate(rowsAfterFlight, { code: 'KeyE', frames: 16 });
  const ground = 190; // the horizon is at 180
  expect(Math.max(...standing.slice(ground))).toBeGreaterThan(60); // the ground is seen
  // Of 255. It was 101 and is 28 here, where the slow software renderer lets the camera rise 2 m in a frame.
  expect(Math.max(...standing.map((value, y) => value - (moving[y] ?? NaN)).slice(ground))).toBeLessThan(60);
});
