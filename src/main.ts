import { openBenchmark } from './debug/benchmark';
import { isBenchmark } from './debug/benchmark-report';
import { logBoot } from './debug/boot-log';
import { parseCamera } from './debug/camera-pose';
import { isCirrusDrawn, isCloudDrawn, isCumulusDrawn, parseFieldOptions, parseHaze } from './debug/field-options';
import { hazeDays } from './config/sky';
import { hazeOfDay } from './render/haze-of-day';
import { flyover, parseFlyover } from './debug/flyover';
import { footageFields, parseFootage } from './debug/footage-fields';
import { parsePixelRatio, pixelFields } from './debug/pixel-fields';
import { parseCalm, rayFields } from './debug/ray-fields';
import { weatherTab } from './debug/run-fields';
import { sunFacts } from './debug/sky-fields';
import { parseStorm } from './debug/storm-fields';
import { Timings } from './debug/timings';
import { isViewer, openViewer } from './debug/viewer';
import { parseTime } from './game/clock';
import { BootSignals, loadingOver, pageShown } from './game/boot-signals';
import { element } from './game/element';
import { LoadingScreen } from './game/loading/screen';
import { button } from './game/player/icons';
import { viewedRun } from './game/player/link';
import { Player } from './game/player/player';
import { createRun } from './game/run';
import { StormClient } from './game/storm-client';
import { placeCamera, poseOfCamera } from './render/coordinates';
import { FreeCamera } from './render/free-camera';
import { isWebGLForced, NoBackendError } from './render/renderer';
import type { GpuProblem } from './render/renderer';
import { createView } from './render/view';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const loading = new LoadingScreen();

const showProblem = (problem: GpuProblem) => {
  loading.remove();
  const advice = webGLForced
    ? 'Reload the page.'
    : 'Reload the page. If it happens again, add ?renderer=webgl to the address to use WebGL 2.';
  if (problem === 'lost') {
    app.textContent = `The graphics device stopped working, so the scene can no longer be drawn. ${advice}`;
  } else {
    showNotice(`The graphics device reported an error, so the picture may be wrong or missing. ${advice}`);
  }
};

/** The first one stays. */
function showNotice(text: string): HTMLElement | null {
  loading.remove();
  if (document.querySelector('#problem')) return null;
  const notice = document.createElement('p');
  notice.id = 'problem';
  notice.textContent = text;
  app?.append(notice);
  return notice;
}

const run = createRun(location.search);
const webGLForced = isWebGLForced(location.search);

async function openScene(container: HTMLElement): Promise<void> {
  const boot = new BootSignals();
  logBoot(boot, location.search);
  boot.listen(({ isRunning }) => { container.dataset['boot'] = isRunning ? 'running' : 'loading'; });
  boot.listen((state) => loading.show(state));
  await pageShown();
  try {
    const time = parseTime(location.search);
    const chosenHaze = parseHaze(location.search);
    const maxPixelRatio = parsePixelRatio(location.search);
    let hazeFor = run.day.qv0;
    const view = await createView(container, {
      time,
      maxPixelRatio,
      forceWebGL: webGLForced,
      haze: chosenHaze ? hazeDays[chosenHaze] : hazeOfDay(hazeFor),
      field: parseFieldOptions(location.search),
      cloud: isCloudDrawn(location.search),
      cumulus: isCumulusDrawn(location.search),
      cirrus: isCirrusDrawn(location.search),
      onShaders: (built, all) => boot.shadersBuilt(built, all),
      onProblem: showProblem,
    });
    boot.sceneMade();
    view.sky.setOvercast(run.day.overcast ?? false);
    const { cloud } = view;
    if (cloud) cloud.hasCalmTiles = parseCalm(location.search);
    const freeCamera = new FreeCamera(view.camera);
    const stop = parseFlyover(location.search);
    const pose = parseCamera(location.search) ?? (stop === null ? null : flyover(stop));
    if (pose) placeCamera(view.camera, pose);
    freeCamera.connect(view.canvas);
    view.onFrame((dt) => freeCamera.update(dt));

    let failure: HTMLElement | null = null;
    const stormFailed = Promise.withResolvers<void>();
    const storm = new StormClient((message) => {
      console.error(`The storm cannot be calculated: ${message}`);
      failure ??= showNotice('This storm cannot be calculated. Choose another one or reload the page.');
      stormFailed.resolve();
    });
    const { time: stormStart, playing } = parseStorm(location.search);
    storm.playing = playing;
    storm.start(run, stormStart);

    const weather = weatherTab(run.day, () => player.changeDay());
    const { look, rows } = footageFields(view, parseFootage(location.search));
    const timings = new Timings({ timer: view.timer, backend: view.backend, webGLForced });
    const sun = sunFacts(view.sky, time);
    const copy = button({ text: 'Copy link to this view' }, () => {
      navigator.clipboard.writeText(player.link)
        .then(() => player.say('Link copied. It has no wind and moisture'), () => player.say('The browser did not let the link be copied'));
    });
    const player: Player = new Player({
      storm,
      run,
      onRunChange: (second) => {
        storm.start(run, second);
        weather.show();
      },
      onRunShown: () => {
        view.sky.setOvercast(run.day.overcast ?? false);
        if (chosenHaze || run.day.qv0 === hazeFor) return;
        hazeFor = run.day.qv0;
        view.sky.setHaze(hazeOfDay(hazeFor));
      },
      time,
      onTime: (chosen) => {
        view.sky.setTime(chosen);
        sun.show();
      },
      pose: () => poseOfCamera(view.camera),
      place: (chosen) => placeCamera(view.camera, chosen),
      tabs: {
        weather: { name: 'Weather', content: weather.content },
        look: {
          name: 'Look',
          content: [...look, element('details', {}, element('summary', {}, 'Resolution'), rows,
            ...pixelFields(maxPixelRatio, (most) => view.limitPixelRatio(most)))],
        },
        dev: {
          name: 'Dev',
          content: [
            timings.element, sun.element,
            ...cloud ? [rayFields(cloud.hasCalmTiles, (isOn) => { cloud.hasCalmTiles = isOn; })] : [],
            copy,
            element('p', { className: 'links' }, element('a', { href: '?benchmark' }, 'Benchmark')),
          ],
          onVisible: (isVisible) => { timings.visible = isVisible; },
        },
      },
    });
    container.append(player.element);
    view.onFrame((dt, now) => {
      const moment = storm.update(dt);
      player.show(moment, now);
      if (failure && !storm.seeking) {
        failure.remove();
        failure = null;
      }
      if (!moment) return;
      view.show(moment);
      boot.stormCalculated();
      if (view.isReady) container.dataset['storm'] = 'shown'; // the browser tests wait for it
    });
    view.onFrame((_, now) => {
      if (!view.isReady) return;
      boot.frameDrawn(now);
      // The frame is drawn after this function, and a copy of the canvas has a picture only until the browser shows it.
      if (boot.state.hasStorm && loading.needsPicture) queueMicrotask(() => loading.keep(view.canvas));
    });
    // Nothing lies over the page while it loads. A storm that has failed needs the controls to choose another one.
    void Promise.race([loadingOver(boot).then(() => loading.play()), stormFailed.promise]).then(() => player.offer());
    // The browser tests wait for it.
    container.dataset['backend'] = view.backend;
  } catch (error) {
    if (!(error instanceof NoBackendError)) {
      showNotice('The game could not start. Reload the page.');
      throw error;
    }
    loading.remove();
    container.textContent = error.message;
    console.error(error);
  }
}

if (isBenchmark(location.search)) openBenchmark(app, location.search);
else if (isViewer(location.search)) openViewer(app, viewedRun(location.search));
else await openScene(app);
