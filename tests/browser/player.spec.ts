import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab, openTimes, showPlayer, visitAgain } from '../helpers/player-page';

// The player at the bottom of the page. Its calculations and words are in player-scale, player-texts and player-moments.test.ts,
// and what the settings do is in player-settings.spec.ts.

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', ({ message }) => problems.push(message));
});
test.afterEach(() => expect(problems).toEqual([]));

/** Opens the page and then the player. Without grass and clouds, which take most of the time. */
async function open(page: Page, search = 'pause', isFirst = false): Promise<void> {
  if (!isFirst) await visitAgain(page);
  await page.goto(`./?grass=0&cloud=0&look=clean&renderer=webgl&${search}`);
  await page.locator('#app[data-storm]').waitFor();
  await showPlayer(page);
}

const stormBar = (page: Page) => page.getByRole('slider', { name: 'Time of the storm' });
const dayBar = (page: Page) => page.getByRole('slider', { name: 'Time of day' });
const stormTime = (page: Page) => page.locator('.of-storm strong').first();
const stormText = (page: Page) => page.locator('.of-storm span');
const dayTime = (page: Page) => page.locator('.of-day strong');
const cards = (page: Page) => page.getByRole('group', { name: 'Beautiful moments' });
const card = (page: Page, name: string) => cards(page).getByRole('button', { name });
/** The canvas alone, whatever lies over it. */
const picture = (page: Page) => page.locator('#app canvas').evaluate((canvas: HTMLCanvasElement) => new Promise<string>((resolve) => {
  requestAnimationFrame(() => {
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
    copy.getContext('2d')?.drawImage(canvas, 0, 0);
    resolve(copy.toDataURL());
  });
}));

test('is hidden when the page opens, and greets with a hint the first time only', async ({ page }) => {
  await page.goto('./?grass=0&cloud=0&look=clean&renderer=webgl&pause');
  const showButton = page.getByRole('button', { name: 'Show controls' });
  await expect(showButton).toBeVisible();
  await page.keyboard.press('KeyM'); // nobody would see them
  await expect(page.locator('.player :visible')).toHaveCount(await showButton.locator('*').count() + 1);
  await page.waitForTimeout(3000);
  await expect(showButton).toHaveCSS('opacity', '1'); // it does not fade before somebody knows what it opens
  await showButton.click();
  await expect(page.getByText('Drag to look around')).toBeVisible();
  await expect(cards(page)).toBeHidden();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByText('Drag to look around')).toHaveCount(0);
  await page.reload();
  await expect(showButton).toBeVisible();
  await expect(showButton).toHaveCSS('opacity', '0');
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
  await expect(page.getByText('Drag to look around')).toHaveCount(0);
  await expect(cards(page)).toBeHidden();
});

test('opens the cards only when somebody wants them, and keeps them so', async ({ page }) => {
  await open(page, 'pause', true);
  const moments = page.getByRole('button', { name: 'Moments' });
  const player = page.getByRole('region', { name: 'Player' });
  await expect(cards(page)).toBeHidden();
  await expect(moments).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('KeyM');
  await expect(cards(page).getByRole('button')).toHaveCount(6);
  await expect(moments).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('KeyP');
  await expect(player).toBeHidden();
  await page.keyboard.press('KeyP');
  await expect(cards(page)).toBeVisible();
  await moments.click();
  await expect(cards(page)).toBeHidden();
  await expect(moments).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('KeyP');
  await expect(player).toBeHidden();
  await page.keyboard.press('KeyP');
  await expect(player).toBeVisible();
  await expect(cards(page)).toBeHidden();

  await page.keyboard.press('KeyM');
  await page.reload();
  await showPlayer(page);
  await expect(cards(page)).toBeHidden(); // not kept for the next visit
});

/** Holds back or fails what the page asks the storm for, as `window.stormMode` says. */
const stormSwitch = (first: 'answers' | 'silent' | 'fails') => `
  const { postMessage } = Worker.prototype;
  const held = [];
  window.stormMode = '${first}';
  Worker.prototype.postMessage = function (...message) {
    if (window.stormMode === 'silent') held.push(() => postMessage.apply(this, message));
    else if (window.stormMode === 'fails') this.dispatchEvent(new ErrorEvent('error', { message: 'trial' }));
    else postMessage.apply(this, message);
  };
  window.releaseStorm = () => { window.stormMode = 'answers'; for (const send of held) send(); };
`;

test('has nothing over the page until the first picture', async ({ page }) => {
  await page.addInitScript(stormSwitch('silent'));
  await page.goto('./?grass=0&look=clean&pause'); // with the cloud, which waits for the storm
  await expect(page.locator('#app')).toHaveAttribute('data-backend', 'webgpu');
  await page.waitForTimeout(1500);
  await page.keyboard.press('KeyM');
  await expect(page.locator('.player :visible')).toHaveCount(0);
  await expect(page.locator('#loading')).toBeVisible();
  await expect(page.locator('#app')).not.toHaveAttribute('data-storm', 'shown');
  await page.evaluate('window.releaseStorm()');
  await showPlayer(page);
  await expect(page.locator('#app')).toHaveAttribute('data-storm', 'shown');
  await expect(page.getByText('Drag to look around')).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(cards(page).getByRole('button')).toHaveCount(6);
});

test('says at once that the first storm has failed, and lets one choose another', async ({ page }) => {
  await page.addInitScript(stormSwitch('fails'));
  await visitAgain(page);
  await page.goto('./?grass=0&look=clean&pause');
  await expect(page.locator('#problem')).toHaveText('This storm cannot be calculated. Choose another one or reload the page.');
  await expect(page.locator('#loading')).toHaveCount(0);
  await showPlayer(page);
  await expect(stormText(page)).toHaveText('Calculation failed');
  problems.splice(0);
  await page.evaluate(`window.stormMode = 'answers'`);
  await (await openTab(page, 'Storm')).getByRole('button', { name: 'Next storm' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-storm', 'shown');
  await expect(page.locator('#problem')).toHaveCount(0);
});

test('has the settings above the hint in a low window', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await open(page, 'pause', true);
  await openTab(page, 'Dev');
  await expect(page.getByText('Drag to look around')).toBeVisible();
});

test('gives each bar what is over it, and a drag stays with its bar', async ({ page }) => {
  await open(page, 'pause&storm=1410&time=20:00');
  const [storm, day] = [await page.locator('.bar.storm').boundingBox(), await page.locator('.bar.day').boundingBox()];
  if (!storm || !day) throw new Error('There are no bars.');
  expect(day.y).toBe(storm.y + storm.height); // no gap between them
  const border = day.y;
  const at = (share: number) => storm.x + storm.width * share;
  const seconds = async () => (await stormTime(page).textContent() ?? '').split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  const minutes = async () => (await dayTime(page).textContent() ?? '').split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

  await page.mouse.click(at(0.5), border - 1);
  // Half of the life of 17,881 s, and a pixel is 30 s and more.
  await expect.poll(async () => Math.abs(await seconds() - 8940)).toBeLessThan(60);
  await expect(dayTime(page)).toHaveText('20:00');
  const chosen = await stormTime(page).textContent() ?? '';
  await page.mouse.click(at(0.5), border + 1);
  await expect.poll(async () => Math.abs(await minutes() - 1005)).toBeLessThan(3); // the middle of 12:00 to 21:30
  await expect(stormTime(page)).toHaveText(chosen);

  const bubble = page.locator('.bar.day .bubble');
  await page.mouse.move(at(0.4), border + 10);
  await expect(bubble).toHaveText(/^15:4\d  Afternoon$/);
  await page.mouse.down();
  await page.mouse.move(at(0.85), border - 15, { steps: 5 });
  await expect(bubble).toHaveText(/^20:0\d  Golden light$/);
  await page.mouse.move(at(0.9), border - 15);
  await expect(bubble).toHaveText(/^20:3\d  Sunset 20:43$/); // within 13 px of the sign
  await expect(dayTime(page)).toHaveText(/^20:3\d$/);
  await expect(stormTime(page)).toHaveText(chosen);
  await page.mouse.move(at(1) + 300, border - 100);
  await expect(dayTime(page)).toHaveText('21:30'); // not past the end
  await page.mouse.up();
  await expect(page).toHaveURL(/time=21:30$/);
  await page.mouse.move(at(0.2), border - 60);
  await expect(dayTime(page)).toHaveText('21:30');
});

test('is worked with the keyboard, also beside flying and typing', async ({ page }) => {
  await open(page, 'pause&storm=1000&time=18:00');
  const pressed = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key); };
  await pressed('ArrowRight', 'ArrowRight', 'ArrowLeft', 'Shift+ArrowRight');
  await expect(stormTime(page)).toHaveText('0:17:50');
  await pressed('Period', 'Period', 'Comma');
  await expect(dayTime(page)).toHaveText('18:05');
  await pressed('KeyN');
  await expect(stormTime(page)).toHaveText('0:20:29');
  await expect(stormText(page)).toHaveText('Tornado 1 at its peak');

  // The arrows move the bar that has the focus.
  await dayBar(page).focus();
  await pressed('ArrowLeft', 'Shift+ArrowRight', 'ArrowUp');
  await expect(dayTime(page)).toHaveText('18:20');
  await expect(stormTime(page)).toHaveText('0:20:29');
  await stormBar(page).focus();
  await pressed('End');
  await expect(stormTime(page)).toHaveText('4:58:01');
  await expect(stormText(page)).toHaveText('Storm is over');
  await pressed('Home', 'PageUp');
  await expect(stormTime(page)).toHaveText('0:01:00');

  // A click leaves Space to the storm: it does not press the same button again.
  await page.getByRole('button', { name: 'Next tornado' }).click();
  await expect(stormTime(page)).toHaveText('0:20:29');
  await pressed('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await pressed('Space');
  await expect(stormTime(page)).toHaveText(/^0:20:\d\d$/);

  // While somebody flies, the keys of the storm work and do not stop the flight.
  const before = await picture(page);
  await page.keyboard.down('KeyW');
  const time = await stormTime(page).textContent();
  await pressed('ArrowRight');
  await expect(stormTime(page)).not.toHaveText(time ?? '');
  await expect.poll(() => picture(page)).not.toBe(before);
  const inFlight = await picture(page);
  await expect.poll(() => picture(page)).not.toBe(inFlight);
  await page.keyboard.up('KeyW');

  // A field keeps its keys.
  await openTab(page, 'Storm');
  const seed = page.getByLabel('Storm number');
  await seed.focus();
  const second = await stormTime(page).textContent();
  await pressed('End', 'Space', 'Comma', 'Period', 'n', 'm', 'p');
  await expect(seed).toHaveValue('1 ,.nmp');
  await expect(stormTime(page)).toHaveText(second ?? '');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(cards(page)).toBeHidden();
  await pressed('Escape');
  await expect(seed).toHaveValue('1');
  await pressed('Escape');
  await expect(page.locator('.settings')).toBeHidden();
});

test('marks a card while the view is the one it set', async ({ page }) => {
  await open(page, 'pause');
  await page.keyboard.press('KeyM');
  const gold = card(page, 'Tornado in gold');
  const marked = cards(page).locator('[aria-current=true]');
  await expect(gold).toHaveText('Tornado in gold20:00, storm 1');
  const speed = page.getByRole('button', { name: /^Speed of the storm/ });
  await speed.click();
  await expect(speed).toHaveText('10×');
  await gold.click();
  await expect(gold).toHaveText('Tornado in goldYou are here');
  await expect(speed).toHaveText('1×');
  await expect(marked).toHaveCount(1);
  await expect(stormTime(page)).toHaveText('0:23:30');
  await expect(dayTime(page)).toHaveText('20:00');
  await expect(page).toHaveURL(/time=20:00$/);

  await page.keyboard.press('Period'); // a setting is another one now, and the mark simply goes
  await expect(gold).toHaveText('Tornado in gold20:00, storm 1');
  await expect(marked).toHaveCount(0);

  await card(page, 'Storm at sunset').click();
  await expect(card(page, 'Storm at sunset')).toContainText('You are here');
  await expect(page).toHaveURL(/seed=42.*time=20:45|time=20:45.*seed=42/);
  await page.keyboard.down('KeyW');
  await expect(marked).toHaveCount(0);
  await page.keyboard.up('KeyW');

  // Also the weather that was changed by hand goes back to that of the card.
  await (await openTab(page, 'Weather')).getByRole('button', { name: 'extreme' }).click();
  await card(page, 'Tornado by day').click();
  await expect(card(page, 'Tornado by day')).toContainText('You are here');
  await expect(page.getByRole('button', { name: 'moderate' })).toHaveAttribute('aria-pressed', 'true');
});

test('keeps the camera beside the storm after a jump, but not while the storm plays', async ({ page }) => {
  const start = [16_609, 6244, 1.7, 293, 10];
  await open(page, `pause&storm=1410&time=20:00&camera=${start.join(',')}`);
  await page.addScriptTag({ content: 'navigator.clipboard.writeText = async (link) => { window.link = link; };' });
  await openTab(page, 'Dev');
  const camera = async () => {
    await expect(stormText(page)).not.toHaveText('Calculating the storm…');
    await page.getByRole('button', { name: 'Copy link' }).click();
    const link = await page.evaluate<string>('window.link');
    return (new URL(link).searchParams.get('camera') ?? '').split(',').map(Number);
  };
  expect(await camera()).toEqual(start); // the address counts
  await page.keyboard.press('KeyN');
  await expect(stormTime(page)).toHaveText('1:01:36');
  const [east = NaN, north = NaN, ...view] = await camera();
  expect(view).toEqual([1.7, 293, 10]);
  // The storm goes 5.6 m/s to the north, and to the east faster than that, for 2286 s.
  expect(north - 6244).toBeGreaterThan(12_600);
  expect(north - 6244).toBeLessThan(12_800);
  expect(east - 16_609).toBeGreaterThan(20_000);
  // Back to the same second, and it stands where it stood.
  await stormBar(page).fill('1410');
  await expect(stormTime(page)).toHaveText('0:23:30');
  expect(await camera()).toEqual(start);
  // Another storm at another place, and back again.
  await page.keyboard.press('ArrowRight');
  await expect(stormTime(page)).toHaveText('0:23:40');
  expect((await camera())[1]).toBeCloseTo(6244 + 55.6, 0);

  const before = await camera();
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  expect(await camera()).toEqual(before); // the storm goes on alone
  const speed = page.getByRole('button', { name: /^Speed of the storm/ });
  await speed.click();
  await speed.click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  expect((await camera())[1]).toBeGreaterThan((before[1] ?? NaN) + 100); // at 60 times it takes the camera along
});

test('says that a storm cannot be calculated, and goes on with the next one', async ({ page }) => {
  await page.addInitScript(stormSwitch('answers'));
  await open(page, 'pause&storm=1410&time=18:00');
  await page.keyboard.press('KeyM');
  await page.evaluate(`window.stormMode = 'fails'`);
  await card(page, 'Storm at sunset').click();
  await expect(stormText(page)).toHaveText('Calculation failed');
  await expect(page.locator('#problem')).toHaveText('This storm cannot be calculated. Choose another one or reload the page.');
  await expect(card(page, 'Storm at sunset')).toHaveText('Storm at sunset20:45, storm 42');
  await expect(dayTime(page)).toHaveText('18:00');
  await page.evaluate(`window.stormMode = 'answers'`);
  await card(page, 'Tornado in gold').click();
  await expect(card(page, 'Tornado in gold')).toContainText('You are here');
  await expect(stormText(page)).toHaveText('Tornado 1 weakening');
  await expect(page.locator('#problem')).toHaveCount(0);
  expect(problems.splice(0)).toEqual(['The storm cannot be calculated: trial']);
});

test('keeps what is written on the bars clear of the handle', async ({ page }) => {
  await open(page, 'pause&storm=1410&time=20:45');
  await page.keyboard.press('KeyM');
  /** The marks that a handle lies on. The point of the triangle reaches 3 px into the bar of the storm, but not to its letters. */
  const covered = () => page.evaluate(() => [...document.querySelectorAll('.player .bar')].flatMap((bar) => {
    const handle = bar.querySelector('.thumb')?.getBoundingClientRect();
    return [...bar.querySelectorAll<HTMLElement>('.name, .tick')].filter((mark) => {
      const { left, right, top } = mark.getBoundingClientRect();
      return handle && mark.style.visibility !== 'hidden' && left < handle.right && right > handle.left && handle.bottom > top + 3.5;
    }).map(({ textContent }) => textContent);
  }));
  const sunset = page.locator('.bar.day .tick.key');
  for (const name of ['Last light', 'Storm at sunset', 'The whole storm']) {
    await card(page, name).click();
    await expect(card(page, name)).toContainText('You are here');
    expect(await covered(), name).toEqual([]);
    await expect(sunset).toBeVisible();
  }
  for (const second of ['0', '1410', '1800', '3700']) {
    await stormBar(page).fill(second);
    await expect.poll(covered, second).toEqual([]);
  }
});

test('keeps the old picture whole and says so until the new storm is there', async ({ page }) => {
  await page.addInitScript(stormSwitch('answers'));
  await open(page, 'pause&storm=1410&time=18:00');
  await page.keyboard.press('KeyM');
  const before = await picture(page);
  await page.evaluate(`window.stormMode = 'silent'`);
  const sunset = card(page, 'Storm at sunset');
  await sunset.click();
  await expect(stormText(page)).toHaveText('Calculating the storm…');
  await expect(sunset).toContainText('Calculating…');
  await expect(sunset).toHaveAttribute('aria-current', 'false');
  await page.waitForTimeout(500);
  expect(await picture(page)).toBe(before); // neither the light nor the camera has gone ahead of the storm
  await page.evaluate('window.releaseStorm()');
  await expect(sunset).toContainText('You are here');
  await expect(stormText(page)).not.toHaveText('Calculating the storm…');
  expect(await picture(page)).not.toBe(before);
});

test('changes the speed, the range of the bars and the storm', async ({ page }) => {
  await open(page, 'pause&storm=1410&time=20:00');
  const speed = page.getByRole('button', { name: /^Speed of the storm/ });
  for (const text of ['1×', '10×', '60×', '1×']) {
    await expect(speed).toHaveText(text);
    await speed.click();
  }
  const zoom = page.getByRole('button', { name: 'Zoom to this tornado' });
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bar.storm .tick.key')).toHaveText('strongest');
  await expect(stormBar(page)).toHaveAttribute('max', '1941');
  await zoom.click();
  await expect(stormBar(page)).toHaveAttribute('max', '17881');

  const tab = await openTab(page, 'Storm');
  await expect(tab).toContainText('5 tornadoes, lives 4 h 58 min');
  await expect(dayBar(page)).toHaveAttribute('min', '720');
  await tab.getByRole('button', { name: 'Show all 24 hours' }).click();
  await expect(dayBar(page)).toHaveAttribute('min', '0');
  await tab.getByLabel('Storm number').fill('2');
  await tab.getByLabel('Storm number').press('Enter');
  await expect(tab).toContainText('No tornado, lives');
  await page.keyboard.press('KeyN');
  await expect(page.getByText('This storm makes no tornado')).toBeVisible();
  await tab.getByRole('button', { name: 'Next with a tornado' }).click();
  await expect(page).toHaveURL(/seed=5/); // as in the storm viewer
  await expect(stormText(page)).toHaveText('Tornado 1 at its peak');
  await tab.getByRole('button', { name: 'Previous storm' }).click();
  await expect(tab.getByLabel('Storm number')).toHaveValue('4');
});

test('stops at the end of the storm and begins again from there', async ({ page }) => {
  await open(page, 'storm=17878&pause');
  await page.keyboard.press('Space');
  await expect(stormText(page)).toHaveText('Storm is over');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(stormTime(page)).toHaveText('4:58:01');
  await page.keyboard.press('Space');
  await expect(stormTime(page)).toHaveText(/^0:00:0\d$/);
});

test('writes nothing into the page while nothing changes, and measures only for the developer', async ({ page }) => {
  await open(page, 'pause&storm=1410');
  await page.keyboard.press('KeyM');
  const writes = async () => {
    await page.evaluate('window.writes = 0');
    await page.waitForTimeout(1000);
    return page.evaluate('window.writes');
  };
  await page.evaluate(`
    new MutationObserver((all) => { window.writes += all.length; })
      .observe(document.querySelector('.player'), { subtree: true, childList: true, attributes: true, characterData: true });
  `);
  await expect(page.locator('.bar.day .tick').first()).toBeVisible(); // the bars have been measured and drawn
  expect(await writes()).toBe(0);
  await openTimes(page);
  expect(await writes()).toBeGreaterThan(0);
  await openTab(page, 'Help');
  expect(await writes()).toBe(0);
});

test('hides everything and leaves a way back', async ({ page }) => {
  await open(page, 'pause', true);
  await page.keyboard.press('KeyM');
  await expect(cards(page)).toBeVisible();
  await page.getByRole('button', { name: 'Hide all controls' }).click();
  await expect(page.getByRole('region', { name: 'Player' })).toBeHidden();
  await expect(cards(page)).toBeHidden();
  await expect(page.getByText('Drag to look around')).toBeHidden();
  await expect(page.getByText('Press P to bring the controls back')).toBeVisible();
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show controls' })).toBeHidden();
});

test('copies a link that brings the same view back', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'pause&storm=1410&time=20:00&camera=16609,6244,1.7,293,10');
  await (await openTab(page, 'Dev')).getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('look=clean&renderer=webgl&seed=1&storm=1410&time=20:00&camera=16609,6244,1.7,293,10&pause');
  await page.goto(link);
  await page.locator('#app[data-storm]').waitFor();
  await showPlayer(page);
  await expect(stormTime(page)).toHaveText('0:23:30');
  await expect(dayTime(page)).toHaveText('20:00');
});

/** Everything that answers a pointer and is smaller than it should be, and every text that is too small. */
const tooSmall = (least: number) => {
  const found: string[] = [];
  for (const target of document.querySelectorAll<HTMLElement>('.player :is(button, .bar, summary, a, label)')) {
    const { width, height } = target.getBoundingClientRect();
    if (width === 0) continue;
    if (width < least || height < least) found.push(`${target.ariaLabel ?? target.textContent} ${width}x${height}`);
  }
  for (const text of document.querySelectorAll('.player *')) {
    const size = Number.parseFloat(getComputedStyle(text).fontSize);
    if (size < 12) found.push(`${text.textContent} ${size}px`);
  }
  return found;
};

for (const { name, width, height, least } of [
  { name: 'a computer', width: 1280, height: 720, least: 24 }, { name: 'a phone', width: 390, height: 844, least: 40 },
  { name: 'a phone on its side', width: 844, height: 390, least: 40 },
]) {
  test(`has names, values in words and large enough targets on ${name}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: least > 24, hasTouch: least > 24, ...baseURL && { baseURL } });
    const page = await context.newPage();
    await open(page, 'pause&storm=1410&time=20:00');
    await expect(stormBar(page)).toHaveAttribute('aria-valuetext', '0:23:30, Tornado 1 weakening');
    await expect(dayBar(page)).toHaveAttribute('aria-valuetext', '20:00, Golden light, sunset at 20:43');
    for (const button of ['Play', 'Moments', 'Settings', 'Zoom to this tornado', 'Speed of the storm: 1 times']) {
      await expect(page.getByRole('button', { name: button, exact: true })).toBeVisible();
    }
    await page.keyboard.press('KeyM');
    expect(await page.evaluate(tooSmall, least)).toEqual([]);
    for (const tab of ['Storm', 'Weather', 'Look', 'Help', 'Dev'] as const) {
      await openTab(page, tab);
      for (const more of await page.locator('.player summary:visible').all()) await more.click();
      expect(await page.evaluate(tooSmall, least), tab).toEqual([]);
      const isInside = await page.locator('.settings').evaluate((settings) => settings.scrollWidth <= settings.clientWidth && settings.getBoundingClientRect().top >= 0);
      expect(isInside, tab).toBe(true);
    }
    // The tabs are one stop of the Tab key, and the arrows go from one to the next.
    await page.getByRole('tab', { name: 'Dev' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Storm', exact: true })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Storm' })).toBeVisible();
    await expect(stormTime(page)).toHaveText('0:23:30');
    await context.close();
  });
}
