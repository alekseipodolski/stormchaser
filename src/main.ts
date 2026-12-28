import { openBenchmark } from './debug/benchmark';
import { isBenchmark } from './debug/benchmark-report';
import { logBoot } from './debug/boot-log';
import { parseCamera } from './debug/camera-pose';
import { isCirrusDrawn, isCloudDrawn, isCumulusDrawn, parseFieldOptions, parseHaze } from './debug/field-options';
import { hazeDays } from './config/sky';
import { hazeOfDay } from './render/haze-of-day';
import { flyover, parseFlyover } from './debug/flyover';
import { DebugPanel, isPanelHidden } from './debug/panel';
import { footageFields, parseFootage } from './debug/footage-fields';
import { parsePixelRatio, pixelFields } from './debug/pixel-fields';
import { parseCalm, rayFields } from './debug/ray-fields';
import { skyFields } from './debug/sky-fields';
import { parseStorm, stormFields } from './debug/storm-fields';
import { isViewer, openViewer } from './debug/viewer';
import { parseTime } from './game/clock';
import { BootSignals, pageShown } from './game/boot-signals';
import { createRun } from './game/run';
import { StormClient } from './game/storm-client';
import { placeCamera } from './render/coordinates';
import { FreeCamera } from './render/free-camera';
import { isWebGLForced, NoBackendError } from './render/renderer';
import type { GpuProblem } from './render/renderer';
import { createView } from './render/view';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const showProblem = (problem: GpuProblem) => {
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
function showNotice(text: string): void {
  if (document.querySelector('#problem')) return;
  const notice = document.createElement('p');
  notice.id = 'problem';
  notice.textContent = text;
  app?.append(notice);
}

const run = createRun(location.search);
const webGLForced = isWebGLForced(location.search);

async function openScene(container: HTMLElement): Promise<void> {
  const boot = new BootSignals();
  logBoot(boot, location.search);
  boot.listen(({ isRunning }) => { container.dataset['boot'] = isRunning ? 'running' : 'loading'; });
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

    const storm = new StormClient((message) => showNotice(`The storm cannot be calculated: ${message}`));
    const { time: stormStart, playing } = parseStorm(location.search);
    storm.playing = playing;
    storm.start(run, stormStart);
    const { elements, update: updateStormFields } = stormFields(storm);
    view.onFrame((dt) => {
      const moment = storm.update(dt);
      updateStormFields();
      if (!moment) return;
      view.show(moment);
      boot.stormCalculated();
      if (view.isReady) container.dataset['storm'] = 'shown'; // the browser tests wait for it
    });
    view.onFrame((_, now) => { if (view.isReady) boot.frameDrawn(now); });

    const onRunChange = () => {
      storm.start(run, storm.time);
      view.sky.setOvercast(run.day.overcast ?? false);
      if (chosenHaze || run.day.qv0 === hazeFor) return;
      hazeFor = run.day.qv0;
      view.sky.setHaze(hazeOfDay(hazeFor));
    };
    const panel = new DebugPanel({ run, onRunChange, timer: view.timer, backend: view.backend, webGLForced });
    panel.addSection(elements);
    panel.addSection(skyFields(view.sky, time));
    panel.addSection(pixelFields(maxPixelRatio, (most) => view.limitPixelRatio(most)));
    if (cloud) panel.addSection(rayFields(cloud.hasCalmTiles, (isOn) => { cloud.hasCalmTiles = isOn; }));
    panel.addSection(footageFields(view, parseFootage(location.search)));
    container.append(panel.element);
    panel.visible = !isPanelHidden(location.search);
    // The browser tests wait for it.
    container.dataset['backend'] = view.backend;
  } catch (error) {
    if (!(error instanceof NoBackendError)) throw error;
    container.textContent = error.message;
    console.error(error);
  }
}

if (isBenchmark(location.search)) openBenchmark(app, location.search);
else if (isViewer(location.search)) openViewer(app, run);
else await openScene(app);
