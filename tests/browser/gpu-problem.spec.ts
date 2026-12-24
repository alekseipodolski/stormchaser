import { chromium, expect, test } from '@playwright/test';

for (const [backend, url] of [['webgpu', './?grass=0&cloud=0'], ['webgl', './?grass=0&cloud=0&renderer=webgl']] as const) {
  test(`explains that the GPU was lost on ${backend}`, async () => {
    // A browser of its own, because this really crashes the GPU process, and Chromium turns the GPU off after a few crashes.
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(url);
      await page.locator(`#app[data-backend=${backend}]`).waitFor();

      const devtools = await browser.newBrowserCDPSession();
      await devtools.send('Browser.crashGpuProcess');
      await expect(page.locator('#app')).toHaveText(/graphics device stopped working.*Reload the page/);
    } finally {
      await browser.close();
    }
  });
}

test('reports a GPU error and keeps the scene', async ({ page }) => {
  await page.addInitScript(`
    const { requestDevice } = GPUAdapter.prototype;
    GPUAdapter.prototype.requestDevice = async function (...options) {
      return window.device = await requestDevice.apply(this, options);
    };
  `);
  await page.goto('./?grass=0&cloud=0');
  await page.locator('#app[data-backend=webgpu]').waitFor();
  await expect(page.locator('#problem')).toHaveCount(0);

  await page.evaluate('void device.createBuffer({ size: 4, usage: 0 })'); // a buffer without a usage is invalid
  await expect(page.locator('#problem')).toHaveText(/reported an error/);
  await expect(page.locator('#app canvas')).toBeVisible();
});
