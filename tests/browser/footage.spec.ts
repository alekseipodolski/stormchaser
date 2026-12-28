import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab, visitAgain } from '../helpers/player-page';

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
    await visitAgain(page);
    await page.goto(`./?${renderer}grass=0&cloud=0&pause&time=20:00&look=clean`); // without what takes the most time
    const panel = await openTab(page, 'Look');
    await panel.getByText('Resolution').click();
    const group = (label: string) => panel.getByRole('radiogroup', { name: label });
    await expect(panel.getByLabel('Grain')).toBeDisabled();
    const clean = await picture(page);
    expect(clean.size).toBe('1280x800');

    await group('Picture').getByLabel('Footage').check();
    await expect(group('Lines of the picture').getByLabel('720')).toBeChecked();
    await expect(page).toHaveURL(/look=footage$/);
    await expect.poll(async () => (await picture(page)).size).toBe('1152x720');
    const [first, second] = [await picture(page), await picture(page)];
    expect(first.data).not.toBe(second.data); // new noise in every frame

    await panel.getByLabel('Grain').fill('0');
    await expect(page).toHaveURL(/noise=0$/);
    const still = await picture(page);
    expect((await picture(page)).data).toBe(still.data);
    await group('Evening exposure').getByLabel('Off').check();
    expect((await picture(page)).data).not.toBe(still.data);

    await group('Picture').getByLabel('Clean').check();
    await expect(group('Lines of the picture').getByLabel('Full')).toBeChecked();
    await expect.poll(async () => (await picture(page)).data).toBe(clean.data);
    expect(problems).toEqual([]);

    // Without a word about it, the game has the look.
    await page.goto(`./?${renderer}grass=0&cloud=0&pause&time=20:00`);
    await openTab(page, 'Look');
    await expect(group('Picture').getByLabel('Footage')).toBeChecked();
    await expect.poll(async () => (await picture(page)).size).toBe('1152x720');
  });
}
