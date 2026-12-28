// Opens a view of a build in Chromium and looks at it.
import { chromium } from '@playwright/test';
import { drawnWidth } from './options.ts';
import { trembling } from './trembling.ts';

/** Without `uncapped` a frame lasts at least one refresh of the display. */
export const launch = (uncapped = false) =>
  chromium.launch({ channel: 'chromium', args: uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [] });

/** Says it on the console and lets the command end with an error. */
export function complain(name, problems) {
  for (const problem of new Set(problems)) console.error(`PROBLEM ${name}: ${problem.slice(0, 300)}`);
  if (problems.length > 0) process.exitCode = 1;
}

/** Opens the address and calls `look` as soon as the storm is drawn. Tells what the page complained about, and closes it. */
export async function visit(browser, { name, url, size, ratio = 1, script }, look) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: ratio });
  const problems = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(String(error)));
  // Without this a page that failed at its start would be waited for until the time is up.
  const broken = new Promise((_, reject) => { page.once('pageerror', reject); });
  broken.catch(() => {}); // it may come before anything waits for it
  try {
    if (script) await page.addInitScript(script);
    await page.goto(url);
    await Promise.race([broken, page.waitForSelector('#app[data-storm=shown]', { timeout: 90_000 })]);
    const drawn = await page.evaluate(() => {
      const { width } = document.querySelector('#app canvas');
      return { backend: document.querySelector('#app').dataset.backend, width };
    });
    if (drawn.backend !== 'webgpu') problems.push(`drawn with ${drawn.backend}, not with WebGPU`);
    if (drawn.width !== drawnWidth(size.width, ratio, new URL(url).search)) problems.push(`drawn ${drawn.width} px wide and then scaled`);
    const result = await look(page);
    problems.push(...await page.evaluate(() => [...document.querySelectorAll('#problem')].map((notice) => notice.textContent)));
    return result;
  } catch (error) {
    throw new Error(`${name}: ${error.message}`, { cause: error });
  } finally {
    complain(name, problems);
    await page.close();
  }
}

export const waitFrames = (page, count) => page.evaluate((last) => new Promise((resolve) => {
  let frames = 0;
  const next = () => { if (++frames >= last) resolve(); else requestAnimationFrame(next); };
  requestAnimationFrame(next);
}), count);

/** Goes into the page before its own scripts: after `heldFrames.hold()` it draws only when `heldFrames.step(time)` is called. */
export const frameControl = () => {
  const waiting = new Map();
  const request = requestAnimationFrame.bind(window);
  let [last, held] = [0, false];
  window.requestAnimationFrame = (callback) => {
    const id = ++last;
    waiting.set(id, callback);
    if (!held) request((time) => { if (waiting.delete(id)) callback(time); });
    return id;
  };
  window.cancelAnimationFrame = (id) => waiting.delete(id);
  globalThis.heldFrames = {
    hold: () => { held = true; },
    step: (time) => {
      const callbacks = [...waiting.values()];
      waiting.clear();
      for (const callback of callbacks) callback(time);
    },
  };
  // The movements of the pointer that `measureTrembling` makes up have not captured it.
  Element.prototype.hasPointerCapture = () => true;
};

/**
 * Draws `warm` frames 1/60 s apart, then compares `count` more in the area. Gives the last picture and a map of the trembling too. A picture
 * with fewer pixels than the screen is enlarged first, as the browser does, so that the area is the same place.
 */
export function measureTrembling(page, options) {
  return page.evaluate(async ({ mode, area, screen, warm, count, source }) => {
    const compare = new Function(`return (${source})`)();
    const { heldFrames } = globalThis;
    // oxlint-disable-next-line consistent-function-scoping -- only what is inside goes into the page
    const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
    const place = [area.x, area.y, area.width, area.height];
    await pause(500); // about 30 frames of its own, so that the numbers agree with older ones
    heldFrames.hold();
    await pause(200);
    const game = document.querySelector('#app canvas');
    const copy = Object.assign(document.createElement('canvas'), screen);
    const context = copy.getContext('2d', { willReadFrequently: true });
    let time = performance.now();
    if (mode === 'moving') dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
    const step = (i) => {
      time += 1000 / 60;
      // Back first, so that the compared frames look at about the same place as in the other modes.
      const movementX = i === 0 ? -38 : Number(i >= warm - 30);
      if (mode === 'turning' && movementX !== 0) game.dispatchEvent(new PointerEvent('pointermove', { movementX, movementY: 0 }));
      heldFrames.step(time);
    };
    for (let i = 0; i < warm; i++) {
      step(i);
      if (i % 5 > 0) continue;
      // Reading a pixel waits for the GPU, and the pause lets the thread of the storm answer.
      context.drawImage(game, 0, 0, 8, 8);
      context.getImageData(0, 0, 1, 1);
      await pause(0);
    }
    const greens = [];
    for (let i = 0; i < count; i++) {
      step(warm + i);
      context.drawImage(game, 0, 0, screen.width, screen.height);
      greens.push(new Uint8Array(context.getImageData(...place).data.filter((_, j) => j % 4 === 1)));
      await pause(0);
    }
    const { worst, ...numbers } = compare(greens);
    const picture = copy.toDataURL();
    const map = context.getImageData(...place);
    for (const [i, jump] of worst.entries()) {
      const [red, gray] = [Math.min(jump / 8, 1), map.data[i * 4 + 1] / 2];
      map.data.set([gray + (255 - gray) * red, gray * (1 - red), gray * (1 - red)], i * 4);
    }
    context.putImageData(map, area.x, area.y);
    return { ...numbers, picture, map: copy.toDataURL() };
  }, { ...options, source: trembling.toString() });
}

/** Keeps the code of every shader in `shaders`. Goes into the page before its own scripts. */
export const keepShaders = () => {
  const shaders = [];
  Object.assign(globalThis, { shaders });
  const { createShaderModule } = GPUDevice.prototype;
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    shaders.push({ label: descriptor.label ?? '', code: descriptor.code });
    return createShaderModule.call(this, descriptor);
  };
};
