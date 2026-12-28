import { expect, test } from '@playwright/test';
import { showPlayer } from '../helpers/player-page';

/** The mean brightness of the lowest third of the picture, 0..255, at these minutes of the day. */
const field = (minutes: number[]) => new Promise<number[]>((resolve) => {
  const slider = document.querySelector<HTMLInputElement>('input[aria-label="Time of day"]');
  const canvas = document.querySelector<HTMLCanvasElement>('#app canvas');
  const copy = new OffscreenCanvas(64, 12);
  const context = copy.getContext('2d', { willReadFrequently: true });
  if (!slider || !canvas || !context) throw new Error('There is no slider or no picture.');
  slider.step = '0.0001';
  const means: number[] = [];
  let frame = 0;
  const next = () => {
    const minute = minutes[means.length];
    if (minute === undefined) { resolve(means); return; }
    if (frame === 0) {
      slider.value = String(minute);
      slider.dispatchEvent(new Event('input'));
    }
    if (frame === 3) {
      context.drawImage(canvas, 0, canvas.height * 2 / 3, canvas.width, canvas.height / 3, 0, 0, 64, 12);
      const { data } = context.getImageData(0, 0, 64, 12);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0);
      means.push(sum * 4 / data.length);
    }
    frame = (frame + 1) % 4;
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
});

// The field under the storm lost its shadow, and with it the light from the side, when the sun went below the horizon at 20:43.
for (const { name, view, from } of [
  { name: 'the ground', view: 'storm=1600&camera=34000,-6000,2,300,12&sky=overcast&grass=0', from: 1242.8 },
  { name: 'the grass', view: 'storm=1410&camera=16609,6244,1.8,293,9&grass=1', from: 1243.2 },
]) {
  test(`has no step in the light on ${name} under the storm when the sun sets`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await page.goto(`./?seed=1&${view}&time=20:42&pause&look=clean`);
    await expect(page.locator('#app')).toHaveAttribute('data-storm', 'shown', { timeout: 60_000 });
    await showPlayer(page); // its slider is moved
    const [before = 0, after = 0] = await page.evaluate(field, [from, from, from + 0.4]).then((means) => means.slice(1));
    expect(before).toBeGreaterThan(15); // the field is seen
    expect(before - after).toBeLessThan(1.5); // of 255 in 24 s. It was 2.5 to 2.9
  });
}

// It lost its light 5 to 7 times from 20:30 to 20:45, and with one ramp against that it became lighter again after sunset.
test('lets the field under the storm get darker evenly, and it is still seen at 20:45', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('./?seed=1&storm=1430&camera=16900,6400,1.8,302,9&grass=0&time=20:30&pause&look=clean');
  await expect(page.locator('#app')).toHaveAttribute('data-storm', 'shown', { timeout: 60_000 });
  await showPlayer(page);
  const means = await page.evaluate(field, [1230, 1230, 1235, 1240, 1245, 1250, 1255]).then((all) => all.slice(1));
  for (const [i, mean] of means.entries()) if (i > 0) expect(mean - (means[i - 1] ?? NaN), `step ${i}`).toBeLessThan(0.5); // of 255
  expect((means[3] ?? NaN) / (means[0] ?? NaN)).toBeGreaterThan(0.7); // it was about 0.2
});
