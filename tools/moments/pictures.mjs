// Makes the small pictures of the cards with the game itself:  bun tools/moments/pictures.mjs <a built folder>
// Run it again after a change of src/config/moments.ts or of the look, and look at the pictures.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moments } from '../../src/config/moments.ts';
import { findBuilds, serve } from '../look/builds.mjs';
import { launch, visit, waitFrames } from '../look/page.mjs';

const folder = fileURLToPath(new URL('../../src/game/player/pictures/', import.meta.url));
const size = { width: 1728, height: 1000 };
/** px. Twice what a card shows on a computer. */
const small = { width: 192, height: 108, quality: 0.92 };
/** The part of the picture that says the most in so little room: its middle and its width, shares of the window. A narrow card shows only its middle. */
const parts = {
  'Tornado by day': [0.56, 0.5, 0.5],
  'Tornado in gold': [0.56, 0.5, 0.5],
  'Last light': [0.56, 0.5, 0.5],
  'The whole storm': [0.42, 0.44, 0.84],
  'Under the anvil': [0.6, 0.42, 0.78],
  'Storm at sunset': [0.4, 0.46, 0.78],
};

const [given] = process.argv.slice(2);
if (!given) throw new Error('Give a built folder: bun run build --outDir <new folder>');
const builds = findBuilds([given], folder);
const server = serve(builds, 0);
const browser = await launch();
try {
  mkdirSync(folder, { recursive: true });
  let sum = 0;
  for (const { name, seed, storm, minute, position, heading, pitch } of moments) {
    const time = [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, '0')).join(':');
    const url = `${server.url}0/?panel=off&pause&lines=full&seed=${seed}&storm=${storm}&time=${time}&camera=${[...position, heading, pitch].join(',')}`;
    await visit(browser, { name, url, size, ratio: 1 }, async (page) => {
      await waitFrames(page, 170); // the cloud is built up over frames
      const source = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
      const [x, y, share] = parts[name];
      const width = size.width * share;
      const height = width * small.height / small.width;
      const area = [
        Math.min(Math.max(x * size.width - width / 2, 0), size.width - width),
        Math.min(Math.max(y * size.height - height / 2, 0), size.height - height), width, height,
      ];
      const data = await page.evaluate(async ({ source: from, area: place, small: to }) => {
        const image = Object.assign(new Image(), { src: from });
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: to.width, height: to.height });
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, ...place, 0, 0, to.width, to.height);
        return canvas.toDataURL('image/webp', to.quality);
      }, { source, area, small });
      const bytes = Buffer.from(data.split(',')[1], 'base64');
      sum += bytes.length;
      const file = `${name.toLowerCase().replaceAll(' ', '-')}.webp`;
      writeFileSync(join(folder, file), bytes);
      console.log(file, bytes.length);
    });
  }
  console.log(`together ${(sum / 1000).toFixed(1)} KB`);
} finally {
  await browser.close();
  await server.stop(true);
}
