import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openTab, openTimes, visitAgain } from '../helpers/player-page';

/** Opens the page without grass and clouds: these tests are not about them, and they take most of the time. */
async function open(page: Page, search = ''): Promise<void> {
  await visitAgain(page);
  await page.goto(`./?grass=0&cloud=0&${search}`);
}

/** The time of the storm on the player. */
const stormTime = (page: Page) => page.locator('.of-storm strong').first();

const passRow = (panel: Locator) => panel.getByRole('row', { name: /^ground and roads/ }).getByRole('cell');

for (const { name, search, renderer, timer } of [
  { name: 'WebGPU', search: '', renderer: 'WebGPU', timer: 'timestamp-query' },
  {
    name: 'WebGL 2',
    search: 'renderer=webgl',
    renderer: 'WebGL 2, chosen in the address',
    timer: 'EXT_disjoint_timer_query_webgl2',
  },
]) {
  test(`shows the backend and the times on ${name}`, async ({ page }) => {
    await open(page, search);
    const panel = await openTimes(page);
    await expect(panel.getByRole('definition').first()).toHaveText(renderer);
    await expect(panel).toContainText(`GPU timer${timer}, step`);
    await expect(passRow(panel).nth(1)).toHaveText(/^\d+\.\d\d ms$/);
    await expect(passRow(panel).nth(2)).toHaveText(/^\d+\.\d\d ms$/);
    // A software renderer needs time for every pixel, so a zero would mean that nothing was measured.
    await expect(passRow(panel).nth(2)).not.toHaveText('0.00 ms');
  });

  test(`says that the GPU time is unavailable without a timer on ${name}`, async ({ page }) => {
    await page.addInitScript(`
      const { has } = GPUSupportedFeatures.prototype;
      GPUSupportedFeatures.prototype.has = function (name) {
        return name !== 'timestamp-query' && has.call(this, name);
      };
      const timer = 'EXT_disjoint_timer_query_webgl2';
      const { getExtension, getSupportedExtensions } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.getExtension = function (name) {
        return name === timer ? null : getExtension.call(this, name);
      };
      WebGL2RenderingContext.prototype.getSupportedExtensions = function () {
        return getSupportedExtensions.call(this).filter((name) => name !== timer);
      };
    `);
    await open(page, search);
    const panel = await openTimes(page);
    await expect(panel).toContainText('GPU timerunavailable');
    await expect(passRow(panel).nth(1)).toHaveText(/^\d+\.\d\d ms$/);
    await expect(passRow(panel).nth(2)).toHaveText('unavailable');
  });
}

test('says that WebGL 2 was not chosen but is a fallback', async ({ page }) => {
  await page.addInitScript('GPU.prototype.requestAdapter = async () => null');
  await open(page);
  await expect(await openTimes(page)).toContainText('WebGL 2, because WebGPU did not start');
});

test('keeps an edited seed in the address', async ({ page }) => {
  await open(page, 'renderer=webgl&seed=42');
  await openTab(page, 'Storm');
  const seed = page.getByLabel('Storm number');
  await expect(seed).toHaveValue('42');

  await seed.fill('7');
  await seed.press('Enter');
  await expect(page).toHaveURL(/\?grass=0&cloud=0&renderer=webgl&seed=7$/);

  await seed.fill('1.5');
  await seed.press('Enter');
  await expect(seed).toHaveValue('7');
  await page.reload();
  await openTab(page, 'Storm');
  await expect(seed).toHaveValue('7');
});

test('opens the viewer with the storm of the game in a tab of its own', async ({ page }) => {
  await open(page, 'renderer=webgl&seed=42&pause');
  const panel = await openTab(page, 'Storm');
  const viewer = panel.getByRole('button', { name: 'Storm viewer' });
  await expect(panel.getByRole('button').last()).toHaveText('Storm viewer'); // at the end of the tab
  await expect(panel).toContainText(/This storm from above: rain, wind, tornadoes$/);

  await panel.getByLabel('Storm number').fill('7'); // the click leaves the field
  const [first] = await Promise.all([page.waitForEvent('popup'), viewer.click()]);
  await expect(first).toHaveURL(/\/\?viewer&seed=7$/);
  await expect(page).toHaveURL(/renderer=webgl&seed=7&pause/); // the game is still there

  const weather = await openTab(page, 'Weather');
  await weather.getByRole('button', { name: 'extreme' }).click();
  await weather.getByLabel('Air moisture').fill('16');
  await openTab(page, 'Storm');
  await viewer.focus();
  const [second] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await expect(second).toHaveURL(/\/\?viewer&seed=7&moisture=16&wind=-4,8,15,17$/);
  await expect(second.getByLabel('qv0, g/kg')).toHaveValue('16');
  await expect(second.getByRole('button', { name: 'extreme' })).toHaveAttribute('aria-pressed', 'true');

  await expect((await openTab(page, 'Dev')).getByRole('link')).toHaveText(['Benchmark']);
});

test('sets the atmosphere with presets and sliders', async ({ page }) => {
  await open(page, 'renderer=webgl');
  const panel = await openTab(page, 'Weather');
  await expect(panel.getByLabel('Air moisture')).toHaveValue('14');
  await expect(panel.getByRole('button', { name: 'moderate' })).toHaveAttribute('aria-pressed', 'true');

  await panel.getByRole('button', { name: 'extreme' }).click();
  await panel.getByText('Exact wind values').click();
  await expect(panel.getByRole('slider')).toHaveCount(5); // the moisture and the four values of the wind
  await expect(panel.getByLabel('Turning, ground to 2 km')).toHaveValue('15');
  await panel.getByLabel('Turning, ground to 2 km').press('ArrowRight');
  await expect(panel.locator('label', { hasText: 'Turning' }).locator('output')).toHaveText('15.5');
  await expect(panel.locator('[aria-pressed=true]')).toHaveCount(0);
});

test('plays the storm, stops it, jumps and begins another run', async ({ page }) => {
  await open(page, 'look=clean&renderer=webgl&storm=300&pause');
  await page.locator('#app[data-storm]').waitFor();
  const panel = await openTab(page, 'Weather');
  const time = stormTime(page);
  await expect(time).toHaveText('0:05:00');
  const picture = async () => (await page.screenshot({ clip: { x: 0, y: 250, width: 400, height: 200 } })).toString('base64');
  const before = await picture();

  await page.getByRole('slider', { name: 'Time of the storm' }).fill('600');
  await expect(time).toHaveText('0:10:00');
  await expect.poll(picture).not.toBe(before);
  const later = await picture();
  await panel.getByRole('button', { name: 'extreme' }).click();
  await expect(time).toHaveText('0:10:00'); // the same moment on another day
  await expect.poll(picture).not.toBe(later);

  await page.getByRole('button', { name: 'Play' }).click();
  await expect(time).toHaveText(/^0:10:0[1-9]$/);
  await page.getByRole('button', { name: 'Pause' }).click();
  const stopped = await time.textContent();
  await page.waitForTimeout(1200);
  await expect(time).toHaveText(stopped ?? '');
});

test('moves the sun and keeps the time in the address', async ({ page }) => {
  await open(page, 'look=clean&renderer=webgl&date=2016-05-24&time=18:00');
  const panel = await openTab(page, 'Dev');
  await expect(panel).toContainText('Sky, 2016-05-24 in Kansas');
  // The Naval Observatory has 30.34° and 273.69° for this moment.
  await expect(panel).toContainText('Sun: azimuth 273.7°, elevation 30.4°');
  const picture = async () => (await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } })).toString('base64');
  const before = await picture();

  const day = page.getByRole('slider', { name: 'Time of day' });
  await day.press('ArrowRight');
  await expect(page.locator('.of-day strong')).toHaveText('18:01');
  await expect(panel).not.toContainText('azimuth 273.7°, elevation 30.4°');
  await expect(page).toHaveURL(/date=2016-05-24&time=18:01$/);
  await day.fill('1240');
  await expect(page).toHaveURL(/time=20:40$/);
  await expect.poll(picture).not.toBe(before);
});

test.describe('on a dense screen', () => {
  test.use({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 2 });

  test('changes the pixel ratio at once and keeps it in the address', async ({ page }) => {
    await open(page, 'renderer=webgl');
    const panel = page.getByRole('tabpanel', { name: 'Look' });
    const showResolution = async () => {
      await openTab(page, 'Look');
      await panel.getByText('Resolution').click();
    };
    await showResolution();
    const size = () => page.locator('#app canvas').evaluate(({ width, height }: HTMLCanvasElement) => [width, height]);
    await expect.poll(size).toEqual([720, 450]);
    const [usual, high] = [panel.getByRole('radio', { name: 'Usual' }), panel.getByRole('radio', { name: 'High' })];
    await expect(usual).toBeChecked();
    await high.check();
    await expect(usual).not.toBeChecked();
    await expect.poll(size).toEqual([960, 600]);
    await expect(page).toHaveURL(/[?&]ratio=2$/);
    await page.reload();
    await expect.poll(size).toEqual([960, 600]);
    await showResolution();
    await expect(high).toBeChecked();
    await usual.check();
    await expect.poll(size).toEqual([720, 450]);
    await expect(page).toHaveURL(/[?&]ratio=1\.5$/);
  });
});

test('cannot change the pixel ratio on a usual screen', async ({ page }) => {
  await open(page, 'renderer=webgl&ratio=2');
  const panel = await openTab(page, 'Look');
  await panel.getByText('Resolution').click();
  expect(await page.locator('#app canvas').evaluate(({ width }: HTMLCanvasElement) => width)).toBe(960);
  const choices = await panel.getByRole('radiogroup', { name: 'Sharpness' }).getByRole('radio').all();
  expect(choices.length).toBeGreaterThan(1);
  for (const choice of choices) await expect(choice).toBeDisabled();
  await expect(panel).toContainText('This screen has a ratio of 1, so both would look the same.');
});

test('changes the rays of the cloud at once and keeps the choice in the address', async ({ page }) => {
  await visitAgain(page);
  await page.goto('./?grass=0&storm=1230&pause&calm=0');
  await page.locator('#app[data-storm]').waitFor();
  await openTab(page, 'Dev');
  const [all, fewer] = [page.getByLabel('All', { exact: true }), page.getByLabel('Fewer', { exact: true })];
  await expect(all).toBeChecked();
  await fewer.check();
  await expect(page).toHaveURL(/storm=1230&pause=?&calm=1$/);
  await expect(page.locator('#problem')).toHaveCount(0);
  await page.reload();
  await openTab(page, 'Dev');
  await expect(fewer).toBeChecked();
  await all.check();
  await expect(page).toHaveURL(/calm=0$/);
});

test('is hidden by the address and by P', async ({ page }) => {
  await page.goto('./?grass=0&cloud=0&renderer=webgl&panel=off');
  await page.locator('#app[data-backend]').waitFor();
  const panel = page.getByRole('region', { name: 'Player' });
  await expect(page.locator('.player :visible')).toHaveCount(0); // nothing at all, no hint and no cards either
  await page.keyboard.press('KeyP');
  await expect(panel).toBeVisible();
  await expect(page.locator('.hint')).toHaveCount(0);
  await openTimes(page);
  await page.keyboard.press('Control+KeyP');
  await expect(panel).toBeVisible();
  await page.keyboard.press('KeyP');
  await expect(panel).toBeHidden();
});

/** Holds a key until the page has drawn some frames. A slow machine may need longer than any fixed time for that. */
async function holdForFrames(page: Page, key: string): Promise<void> {
  await page.keyboard.down(key);
  await page.evaluate(() => new Promise<void>((resolve) => {
    let left = 4;
    const next = () => { if (left-- > 0) requestAnimationFrame(next); else resolve(); };
    next();
  }));
  await page.keyboard.up(key);
}

test('shares the keyboard with the camera', async ({ page }) => {
  await open(page, 'look=clean&renderer=webgl&pause'); // the grass has to stand still
  await page.locator('#app[data-storm]').waitFor();
  const panel = await openTab(page, 'Storm');
  const height = page.viewportSize()?.height ?? 0;
  // The corner without the settings and the player.
  const picture = async () => (await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: height - 80 } })).toString('base64');
  const start = await picture();

  const seed = panel.getByLabel('Storm number');
  await seed.focus();
  await page.keyboard.press('KeyP');
  await holdForFrames(page, 'KeyE');
  await expect(panel).toBeVisible();
  expect(await picture()).toBe(start);
  await seed.press('Escape');

  await (await openTab(page, 'Weather')).getByLabel('Air moisture').click();
  await holdForFrames(page, 'KeyE');
  await expect.poll(picture).not.toBe(start);
});
