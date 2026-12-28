import { expect, test } from '@playwright/test';
import { privateBytes, privateLimit as limit } from '../../tools/look/private-memory';

// The second camera is far from the storm, where an overcast day has all of its shaders.
for (const { day, query, rays } of [
  { day: 'a clear day', query: 'camera=13433,5420,2,315,12', rays: /light of the cloud|cloud rays/ },
  { day: 'an overcast day', query: 'camera=34000,-6000,2,300,12&sky=overcast', rays: /overcast rays|rays above the overcast/ },
]) test(`keeps every shader of ${day} within the private memory that WGSL allows`, { tag: '@critical' }, async ({ page }) => {
  await page.addInitScript(() => {
    const shaders: { label: string; code: string }[] = [];
    Object.assign(globalThis, { shaders });
    const { createShaderModule } = GPUDevice.prototype;
    GPUDevice.prototype.createShaderModule = function (descriptor) {
      shaders.push({ label: descriptor.label ?? '', code: descriptor.code });
      return createShaderModule.call(this, descriptor);
    };
  });
  await page.setViewportSize({ width: 320, height: 180 });
  await page.goto(`./?panel=off&storm=1230&pause&${query}`);
  await page.locator('#app[data-backend=webgpu][data-storm]').waitFor();
  const shaders = await page.evaluate(() => (globalThis as unknown as { shaders: { label: string; code: string }[] }).shaders);
  const bytes = new Map(shaders.map(({ label, code }) => [label, privateBytes(code)]));
  // The largest two, so that the test does not pass because it found nothing.
  expect([...bytes.keys()].filter((label) => rays.test(label)).length).toBeGreaterThanOrEqual(2);
  expect(Math.max(...bytes.values())).toBeGreaterThan(2000);
  for (const [label, size] of bytes) expect(size, label).toBeLessThanOrEqual(limit);
});
