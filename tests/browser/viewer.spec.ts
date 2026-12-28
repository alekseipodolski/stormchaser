import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab } from '../helpers/player-page';

// Seed 1 on the moderate day has tornadoes, and the page opens at the strongest moment of the first one.

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', ({ message }) => problems.push(message));
});
test.afterEach(() => expect(problems).toEqual([]));

/** Waits until the picture shows everything that was asked for. */
async function finished(page: Page): Promise<void> {
  await expect(page.locator('.viewer')).toHaveAttribute('aria-busy', 'false', { timeout: 20_000 });
}

async function open(page: Page, search = 'seed=1'): Promise<void> {
  await page.goto(`./?viewer&${search}`);
  await finished(page);
}

/** What the page shows about the storm: the time, the values and the picture. */
async function snapshot(page: Page) {
  await finished(page);
  return {
    step: await page.locator('.viewer').getAttribute('data-step'),
    values: await page.locator('.viewer-side dl').allTextContents(),
    picture: await page.locator('.viewer-map canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL()),
  };
}

const time = (page: Page) => page.getByRole('slider', { name: 'Time' });

test('opens from the scene', async ({ page }) => {
  await page.goto('./?renderer=webgl&cloud=0');
  const panel = await openTab(page, 'Storm');
  const [viewer] = await Promise.all([page.waitForEvent('popup'), panel.getByRole('button', { name: 'Storm viewer' }).click()]);
  await finished(viewer);
  await expect(viewer.getByRole('heading', { name: 'Storm viewer' })).toBeVisible();
  await expect(viewer.locator('.viewer-side')).toContainText('Phasetornado');
  await expect(viewer.getByText('no radar delay, no beam height')).toBeVisible();
});

test('shows the same storm again after going back', async ({ page }) => {
  await open(page);
  const start = await snapshot(page);
  await time(page).fill('24000');
  const later = await snapshot(page);
  expect(later.step).toBe('24000');
  expect(later.values).not.toEqual(start.values);
  expect(later.picture).not.toBe(start.picture);
  await time(page).fill(start.step ?? '');
  expect(await snapshot(page)).toEqual(start);
});

test('shows the same storm playing and jumping', async ({ page }) => {
  await open(page);
  const start = await snapshot(page);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('300');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Pause' }).click();
  const played = await snapshot(page);
  // 300 s of the storm, less if the machine is slow.
  expect(Number(played.step) - Number(start.step)).toBeGreaterThan(500);
  await time(page).fill('0');
  await finished(page);
  await time(page).fill(played.step ?? '');
  expect(await snapshot(page)).toEqual(played);
});

test('moves in time with the keyboard', async ({ page }) => {
  await open(page);
  const step = async () => Number((await snapshot(page)).step);
  const start = await step();
  await time(page).press('ArrowRight');
  expect(await step()).toBe(start + 10);
  await time(page).press('PageDown');
  expect(await step()).toBe(start - 590);
  await page.keyboard.press('KeyN');
  await finished(page);
  await expect(page.locator('.viewer-side')).toContainText(/Phaserope, [01]%/);
  await page.keyboard.press('KeyT');
  await finished(page);
  await expect(page.locator('.viewer-side')).toContainText(/Phasetornado, [01]%/);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('switches layers, zooms and moves the map', async ({ page }) => {
  await open(page);
  const pictures = [(await snapshot(page)).picture];
  const changes = [
    () => page.getByRole('button', { name: 'Wind speed' }).click(),
    () => page.getByRole('group', { name: 'Wind' }).getByRole('button', { name: 'Storm' }).click(),
    () => page.getByRole('button', { name: 'Radial velocity' }).click(),
    () => page.getByLabel('Height').press('ArrowLeft'),
    () => page.getByRole('group', { name: 'Zoom' }).getByRole('button', { name: 'Tornado' }).click(),
    () => page.locator('.viewer-map canvas').press('ArrowLeft'),
    () => page.locator('.viewer-map canvas').press('+'),
    () => page.getByLabel('Vortices').click(),
  ];
  for (const change of changes) {
    await change();
    pictures.push((await snapshot(page)).picture);
  }
  expect(new Set(pictures).size).toBe(changes.length + 1);
});

test('reads the values at the pointer', async ({ page }) => {
  await open(page);
  const side = page.locator('.viewer-side');
  await expect(side).toContainText('At the middle of the map');
  await page.locator('.viewer-map canvas').hover({ position: { x: 200, y: 100 } });
  await expect(side).toContainText('At the pointer');
  await expect(side).toContainText(/Wind\d+\.\d m\/s \(\d+ km\/h\) from \d+°/);
});

test('says when a run has no tornado and finds a seed with one', async ({ page }) => {
  await open(page, 'seed=2');
  const side = page.locator('.viewer-side');
  await expect(side).toContainText(/No tornado in this run: \d+ mesocyclones?, each with a chance of 17%/);
  await side.getByRole('button', { name: 'Next seed with a tornado' }).click();
  await finished(page);
  await expect(side).toContainText(/\d+ tornado(es)? from \d+ mesocyclone/);
  await expect(side).toContainText('Phasetornado');
  await expect(page).toHaveURL(/seed=5/);

  await side.getByLabel('qv0').fill('8');
  await finished(page);
  await expect(side).toContainText('No storm on this day');
});
