import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** The pixels of the canvas right after a frame was drawn, and their size. */
const picture = (page: Page) => page.locator('#app canvas').evaluate((canvas: HTMLCanvasElement) => new Promise<{ size: string; data: string }>((resolve) => {
  requestAnimationFrame(() => {
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
    copy.getContext('2d')?.drawImage(canvas, 0, 0);
    resolve({ size: `${canvas.width}x${canvas.height}`, data: copy.toDataURL() });
  });
}));

for (const { name, renderer } of [{ name: 'WebGPU', renderer: '' }, { name: 'WebGL 2', renderer: 'renderer=webgl&' }]) {
  test(`changes the look at once and back to the same pixels on ${name}`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`./?${renderer}grass=0&cloud=0&pause&time=20:00&look=clean`); // without what takes the most time
    const panel = page.getByRole('region', { name: 'Debug panel' });
    await expect(panel).toHaveText(/Frame interval\d/);
    const group = (label: string) => panel.getByRole('radiogroup', { name: label });
    await expect(panel.getByLabel('Noise')).toBeDisabled();
    const clean = await picture(page);
    expect(clean.size).toBe('1280x800');

    await group('Picture').getByLabel('footage').check();
    await expect(group('Rows').getByLabel('720')).toBeChecked();
    await expect(page).toHaveURL(/look=footage$/);
    await expect.poll(async () => (await picture(page)).size).toBe('1152x720');
    const [first, second] = [await picture(page), await picture(page)];
    expect(first.data).not.toBe(second.data); // new noise in every frame

    await panel.getByLabel('Noise').fill('0');
    await expect(page).toHaveURL(/noise=0$/);
    const still = await picture(page);
    expect((await picture(page)).data).toBe(still.data);
    await group('Rain in the evening').getByLabel('lighter').check();
    await expect(page).toHaveURL(/eveningrain=lighter$/);
    await group('Rain in the evening').getByLabel('as before').check();
    expect((await picture(page)).data).toBe(still.data);
    await group('Evening light').getByLabel('off').check();
    expect((await picture(page)).data).not.toBe(still.data);

    await group('Picture').getByLabel('clean').check();
    await expect(group('Rows').getByLabel('full')).toBeChecked();
    await expect.poll(async () => (await picture(page)).data).toBe(clean.data);
    expect(problems).toEqual([]);

    // Without a word about it, the game has the look.
    await page.goto(`./?${renderer}grass=0&cloud=0&pause&time=20:00`);
    await expect(group('Picture').getByLabel('footage')).toBeChecked();
    await expect.poll(async () => (await picture(page)).size).toBe('1152x720');
  });
}
