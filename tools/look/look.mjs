// `bun run look help`. Plain JavaScript because the project has no Node types; what needs no browser is in TypeScript next to it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findBuilds, serve, timingMarker } from './builds.mjs';
import { inTurn, median, readOptions } from './options.ts';
import { complain, frameControl, keepShaders, launch, measureTrembling, visit, waitFrames } from './page.mjs';
import { privateBytes, privateLimit } from './private-memory.ts';
import { sheetPage } from './sheet.ts';
import views from './views.json';

const help = () => `bun run look <command> --build <build> --view <view> --out <folder>

  views     lists the named views (tools/look/views.json)
  shots     pictures: <out>/<build>/<view>.png
  sheet     the same pictures and <out>/sheet.png: a row for a view, a column for a build, at most 40
  tremble   how much a place trembles, and a map of it: <out>/<build>/<view>-<mode>.png, -map.png
  memory    private memory of the largest shaders, bytes; Safari refuses more than ${privateLimit}
  time      ms per frame, builds in turn; the numbers also go into <out>/time.json or flight.json

For all commands:
  --build   a built folder, or a commit or branch, which is built into <out>/builds. Repeat it to compare.
            With "?ratio=1.5" at its end this is added to the address of every view, to compare two addresses of one build
  --view    a name, or an address like "seed=1&storm=1410&time=20:00&camera=-9000,14000,1.8,100,24". Repeat it for more
            (memory: without it, two views that have all shaders)
  --out     the folder for everything that is written. Relative to the root of the repository
  --size    1920x1080, the window. --ratio 1, its pixel ratio, at most 2. Both do not matter for memory and a flight
  --port    of the server; without it any free one

For some:
  --area    x,y,width,height in pixels of the picture: only this place (shots, sheet, tremble)
  --label   of a column of the sheet, one for every build. Two builds are "Сейчас" and "Стало"
  --picture label=file, instead of --build and --view: a sheet of pictures that are there, two in a row
  --mode    paused, running, moving, turning; without it all four (tremble)
  --rounds  5, how often every build is measured (time)
  --flight  the flight of ?benchmark, 35 s for each build and round, instead of --view (time)
  --seconds shortens the flight, only to try it out (time)

tremble prints the mean and the 99th percentile of the jumps of a pixel between frames, in levels of 255, and the share of 4 and more.
Before "time" make the marker file, and delete it afterwards: ${timingMarker()}
While it is there, the other commands do not start. The exit code is 1 if a page reported a problem.

  bun run look sheet --build main --build draft/x --view w2 --view near --out /tmp/x
  bun run look tremble --build /tmp/x/builds/1234567 --view bub1600 --mode moving --area 0,200,900,400 --out /tmp/x`;

const pageOf = (options, build, view) => ({
  name: `${build.name}, ${view.name}`, url: `${build.url}?panel=off&pause&${view.address}${build.address && `&${build.address}`}`, size: options.size, ratio: options.ratio,
});
const everyPair = ({ builds, views: chosen }) => chosen.flatMap((view) => builds.map((build) => ({ build, view })));

function save(...path) {
  const file = join(...path);
  mkdirSync(dirname(file), { recursive: true });
  return file;
}
const savePicture = (file, data) => writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));

async function shots(browser, options) {
  const { x, y, width, height } = options.area;
  const clip = { x: x / options.ratio, y: y / options.ratio, width: width / options.ratio, height: height / options.ratio };
  const waiting = everyPair(options);
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { build, view } = next;
      const path = save(options.out, build.name, `${view.name}.png`);
      await visit(browser, pageOf(options, build, view), async (page) => {
        await waitFrames(page, 170); // the cloud is built up over frames
        await page.addStyleTag({ content: '#hint { display: none; }' });
        await page.screenshot({ path, clip });
      });
      console.log(path);
    }
  };
  await Promise.all([work(), work()]); // not more at once, because other agents draw on the same graphics card
}

async function sheet(browser, options) {
  const { builds, pictures, labels, out } = options;
  if (pictures.length === 0) await shots(browser, options);
  const cells = pictures.length > 0 ? pictures : everyPair(options).map(({ build, view }) => ({
    label: `${labels[builds.indexOf(build)] ?? build.name}: ${view.title}`, file: join(out, build.name, `${view.name}.png`),
  }));
  const page = await browser.newPage();
  await page.setContent(sheetPage(cells.map(({ label, file }) =>
    ({ label, source: `data:image/png;base64,${readFileSync(file).toString('base64')}` })), pictures.length > 0 ? 2 : builds.length));
  const path = save(out, 'sheet.png');
  await page.locator('main').screenshot({ path });
  console.log(path);
}

async function tremble(browser, options) {
  const screen = { width: Math.floor(options.size.width * options.ratio), height: Math.floor(options.size.height * options.ratio) };
  for (const { build, view } of everyPair(options)) for (const mode of options.modes) {
    const target = pageOf(options, build, view);
    const url = mode === 'paused' ? target.url : target.url.replace('&pause&', '&');
    const { picture, map, mean, p99, share } = await visit(browser, { ...target, url, script: frameControl }, (page) =>
      measureTrembling(page, { mode, area: options.area, screen, warm: 150, count: 17 }));
    const file = save(options.out, build.name, `${view.name}-${mode}`);
    savePicture(`${file}.png`, picture);
    savePicture(`${file}-map.png`, map);
    console.log(`${build.name}  ${view.name}  ${mode.padEnd(7)}  mean ${mean.toFixed(4)}  p99 ${p99}  >=4: ${share.toFixed(3)}%  ${file}-map.png`);
  }
}

async function memory(browser, options) {
  for (const { build, view } of everyPair(options)) {
    const target = { ...pageOf(options, build, view), size: { width: 320, height: 180 }, ratio: 1, script: keepShaders };
    const shaders = await visit(browser, target, async (page) => {
      await waitFrames(page, 60);
      return page.evaluate(() => globalThis.shaders);
    });
    const sizes = shaders.map(({ label, code }) => ({ label, bytes: privateBytes(code) })).toSorted((a, b) => b.bytes - a.bytes);
    console.log(`${build.name}  ${view.name}  ${shaders.length} shaders, the largest:`);
    for (const { label, bytes } of sizes.slice(0, 4)) console.log(`  ${bytes} of ${privateLimit}  ${label}${bytes > privateLimit ? '  TOO LARGE' : ''}`);
  }
}

const output = (command, ...options) => spawnSync(command, options, { encoding: 'utf8' }).stdout?.trim() ?? '';

/** How busy the graphics card is, %, from macOS. 0 elsewhere. */
const cardUse = () => Math.max(0, ...[...output('ioreg', '-r', '-d', '1', '-c', 'IOAccelerator').matchAll(/"Device Utilization %"=(\d+)/g)]
  .map(([, use]) => Number(use)));
const busyCard = 20; // %

/** Waits at most 20 s until nobody else uses the card. Gives the last use. */
async function waitForCard() {
  let use = cardUse();
  for (let i = 0; i < 100 && use >= busyCard; i++) {
    await Bun.sleep(200);
    use = cardUse();
  }
  return use;
}

const ms = (value) => value.toFixed(2).padStart(6);

/** Measures every build once a round. Gives the results of every build in the order of the rounds. */
async function measureInTurn({ builds, rounds }, card, measure) {
  const all = builds.map(({ name }) => ({ build: name, rounds: [] }));
  for (let round = 0; round < rounds; round++) for (const build of inTurn(builds, round)) {
    card.push(await waitForCard());
    all[builds.indexOf(build)].rounds.push(await measure(build));
  }
  return all;
}

async function time(browser, options) {
  const card = [];
  const about = { date: new Date().toISOString(), browser: browser.version(), uptime: output('uptime'), power: output('pmset', '-g', 'batt') };
  const results = {};
  if (options.flight) {
    results.flight = await measureInTurn(options, card, (build) => fly(browser, build, options.seconds));
    for (const { build, rounds } of results.flight) for (const report of rounds) printFlight(build, report);
  } else {
    for (const view of options.views) {
      results[view.name] = await measureInTurn(options, card, (build) => visit(browser, pageOf(options, build, view), timeFrames));
      console.log(`${view.name}, ms per frame`);
      for (const { build, rounds } of results[view.name]) console.log(`  ${build.padEnd(24)} median ${ms(median(rounds))}  rounds ${rounds.map(ms).join(' ')}`);
    }
  }
  const busy = card.filter((use) => use >= busyCard).length;
  if (busy > 0) console.log(`The graphics card was busy with something else before ${busy} of ${card.length} measurements`);
  if (about.power.includes('Battery Power')) console.log('The computer runs on its battery');
  const file = save(options.out, options.flight ? 'flight.json' : 'time.json');
  writeFileSync(file, JSON.stringify({ ...about, size: options.size, ratio: options.ratio, cardBefore: card, results }, null, 1));
  console.log(file);
}

/** Mean of 300 frames after 60 others, as fast as they come. */
async function timeFrames(page) {
  await page.waitForTimeout(1500);
  return page.evaluate(() => new Promise((done) => {
    let [frames, start] = [0, 0];
    const next = (now) => {
      frames++;
      if (frames === 60) start = now;
      if (frames === 360) done((now - start) / 300);
      else requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }));
}

/** The report of the benchmark page, see src/debug/benchmark-report.ts. */
async function fly(browser, build, seconds) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  try {
    await page.goto(`${build.url}?benchmark${seconds ? `&seconds=${seconds}` : ''}`);
    await page.click('button.primary');
    await page.waitForSelector('a[download], [role=alert]', { timeout: 120_000 });
    const report = await page.evaluate(async () => {
      const link = document.querySelector('a[download]');
      return link && (await fetch(link.href)).json();
    });
    if (!report) throw new Error(`${build.name}: ${await page.textContent('[role=alert]')}`);
    return report;
  } finally {
    complain(build.name, problems);
    await page.close();
  }
}

function printFlight(build, report) {
  console.log(`${build}  flight of ${report.durationSeconds} s, ${report.frameCount} frames, ms${report.shortened ? ', SHORTENED, not a result' : ''}`);
  const rows = [['interval', report.frameInterval], ['cpu', report.cpuPerFrame], ...report.passes.map(({ name, gpu }) => [`gpu ${name}`, gpu])];
  for (const [name, times] of rows) {
    if (times) console.log(`  ${name.padEnd(24)} median ${ms(times.median)}  95% ${ms(times.p95)}  99% ${ms(times.p99)}  longest ${ms(times.max)}`);
  }
}

const commands = { shots, sheet, tremble, memory, time };

async function main() {
  const [command = 'help', ...rest] = process.argv.slice(2);
  if (['help', '--help', '-h'].includes(command)) {
    console.log(help());
    return;
  }
  if (command === 'views') {
    for (const [name, { title, address }] of Object.entries(views)) console.log(`${name.padEnd(17)} ${title.padEnd(48)} ${address}`);
    return;
  }
  if (!Object.hasOwn(commands, command)) throw new Error(`There is no command "${command}". See: bun run look help`);
  const text = { type: 'string' };
  const many = { type: 'string', multiple: true };
  const { values } = parseArgs({ args: rest, options: {
    build: many, view: many, out: text, size: text, ratio: text, port: text, area: text,
    label: many, picture: many, mode: many, rounds: text, flight: { type: 'boolean' }, seconds: text,
  } });
  const options = readOptions(command, values, views);
  options.out = resolve(options.out);
  if (command !== 'time' && existsSync(timingMarker())) throw new Error(`Somebody measures the time of a frame now, so nothing is drawn: ${timingMarker()}`);

  const builds = findBuilds(options.builds, options.out);
  const server = serve(builds, options.port);
  let browser;
  try {
    browser = await launch(command === 'time' && !options.flight);
    await commands[command](browser, { ...options, builds: builds.map((build, i) => ({ ...build, url: `http://localhost:${server.port}/${i}/` })) });
  } finally {
    await browser?.close();
    await server.stop(true);
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
