import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loading as config } from '../../src/config/loading';

// The loading screen. How the row fills and how the blocks fall is in loading.test.ts.

const search = 'grass=0&cloud=0&pause&time=20:05';
const screen = (page: Page) => page.locator('#loading');
const row = (page: Page) => page.getByRole('progressbar', { name: 'Loading the storm' });
const date = (page: Page) => page.locator('#loading .date');
const showButton = (page: Page) => page.getByRole('button', { name: 'Show controls' });

/** Notes in `window.seen` what happens to the screen, in order, and in `window.times` when, ms. */
const watch = `
  window.seen = [];
  window.times = {};
  const note = (text) => {
    if (window.seen.includes(text)) return;
    window.seen.push(text);
    window.times[text] = performance.now();
  };
  new MutationObserver(() => {
    const screen = document.querySelector('#loading');
    const button = document.querySelector('.player .show');
    if (screen) {
      const { ariaValueNow } = screen.querySelector('[role=progressbar]');
      note('row ' + ariaValueNow);
      if (screen.classList.contains('open')) note('open');
      if (screen.querySelector('.blocks')) note('blocks');
    } else if (window.seen.length > 0) note('screen gone');
    if (button && !button.hidden) note('button');
  }).observe(document, { subtree: true, childList: true, attributes: true });
`;
const seen = (page: Page) => page.evaluate<string[]>('window.seen');
/** From the first moment of the picture until nothing lies over it, ms. */
const lasted = (page: Page) => page.evaluate<number>(`window.times['screen gone'] - window.times.open`);

test('is there before the code of the game, and says so when that cannot be loaded', async ({ page }) => {
  const { promise: held, resolve: fail } = Promise.withResolvers<void>();
  await page.route(/assets\/index-.*\.js$/, async (route) => {
    await held;
    await route.abort();
  });
  await page.goto(`./?${search}`, { waitUntil: 'commit' });
  await expect(row(page)).toHaveAttribute('aria-valuenow', '0');
  await expect(date(page)).toBeVisible();
  await expect(page.locator('#loading .play')).toBeVisible();
  await expect(page.locator('#loading .ground')).toHaveCSS('background-color', 'rgb(29, 23, 166)');
  await expect(page.locator('body')).toHaveText(/^\s*$/); // no words on the blue
  fail();
  await expect(page.locator('#problem')).toHaveText('The game could not be loaded. Check the connection and reload the page.');
  await expect(screen(page)).toHaveCount(0);
});

for (const renderer of ['webgpu', 'webgl']) {
  test(`fills the row, breaks up over the picture and goes on ${renderer}`, async ({ page }) => {
    // What the copy of the canvas holds: in the wrong moment it is empty.
    await page.addInitScript(`
      const { drawImage } = OffscreenCanvasRenderingContext2D.prototype;
      window.copies = [];
      OffscreenCanvasRenderingContext2D.prototype.drawImage = function (from, ...rest) {
        drawImage.call(this, from, ...rest);
        if (from instanceof HTMLCanvasElement) window.copies.push([...this.getImageData(this.canvas.width / 2, 5, 1, 1).data]);
      };
    `);
    await page.addInitScript(watch);
    await page.goto(`./?${search}${renderer === 'webgl' ? '&renderer=webgl' : ''}`);
    await expect(showButton(page)).toBeVisible();
    await expect(screen(page)).toHaveCount(0);

    const all = await seen(page);
    const steps = all.filter((text) => text.startsWith('row')).map((text) => Number(text.slice(4)));
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(100);
    expect(steps).toEqual(steps.toSorted((a, b) => a - b)); // never backwards
    expect(steps.length).toBeGreaterThan(3);
    expect(all.filter((text) => !text.startsWith('row'))).toEqual(['open', 'blocks', 'screen gone', 'button']);
    expect(await lasted(page)).toBeGreaterThanOrEqual(config.end - 20);
    expect(all.indexOf('open')).toBe(steps.length); // only a full row opens

    const copies = await page.evaluate<number[][]>('window.copies');
    expect(copies).toHaveLength(1);
    expect(copies[0]?.[3]).toBe(255);
    expect(Math.max(...copies[0]?.slice(0, 3) ?? [])).toBeGreaterThan(50); // the sky
  });
}

for (const { name, address, isClean } of [{ name: 'reduced motion', address: '', isClean: false }, { name: 'the clean look', address: '&look=clean', isClean: true }]) {
  test(`only fades with ${name}`, async ({ page }) => {
    if (!isClean) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(watch);
    await page.goto(`./?${search}&renderer=webgl${address}`);
    await expect(row(page)).toBeVisible();
    await expect(page.locator('#loading .play')).toHaveCount(isClean ? 0 : 1);
    if (!isClean) await expect(page.locator('#loading .play')).toHaveCSS('animation-name', 'none');
    await expect(date(page)).toHaveCount(isClean ? 0 : 1);
    await expect(showButton(page)).toBeVisible();
    expect((await seen(page)).filter((text) => !text.startsWith('row'))).toEqual(['open', 'screen gone', 'button']);
    expect(await lasted(page)).toBeGreaterThanOrEqual((isClean ? config.fade : config.end) - 20);
  });
}

test('ends at once with a key, which the game gets too', async ({ page }) => {
  await page.addInitScript(watch);
  // The key comes in the first moment of the effect.
  await page.addInitScript(`
    new MutationObserver((_, observer) => {
      if (!document.querySelector('#loading.open')) return;
      observer.disconnect();
      setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })));
    }).observe(document, { subtree: true, childList: true, attributes: true });
  `);
  await page.goto(`./?${search}&renderer=webgl`);
  await expect(showButton(page)).toBeVisible();
  expect(await lasted(page)).toBeLessThan(config.signs);
});

test('gives way to a message at once', async ({ page }) => {
  await page.addInitScript(`
    GPU.prototype.requestAdapter = async () => null;
    HTMLCanvasElement.prototype.getContext = () => null;
  `);
  await page.goto(`./?${search}`);
  await expect(page.locator('#app')).toHaveText(/needs WebGPU or WebGL 2/);
  await expect(screen(page)).toHaveCount(0);
});

for (const address of [`${search}&renderer=webgl&panel=off`, 'benchmark', 'viewer&renderer=webgl']) {
  test(`is not there with ${address}`, async ({ page }) => {
    await page.addInitScript(watch);
    await page.goto(`./?${address}`);
    if (address.includes('panel')) await page.locator('#app[data-storm]').waitFor();
    else await expect(page.locator('#app')).not.toBeEmpty();
    expect(await seen(page)).toEqual([]);
  });
}
