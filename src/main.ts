import { openBenchmark } from './debug/benchmark';
import { isBenchmark } from './debug/benchmark-report';
import { parseCamera } from './debug/camera-pose';
import { parseFieldOptions } from './debug/field-options';
import { flyover, parseFlyover } from './debug/flyover';
import { DebugPanel, isPanelHidden } from './debug/panel';
import { skyFields } from './debug/sky-fields';
import { isViewer, openViewer } from './debug/viewer';
import { parseTime } from './game/clock';
import { createRun } from './game/run';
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
  } else if (!document.querySelector('#problem')) {
    const notice = document.createElement('p');
    notice.id = 'problem';
    notice.textContent = `The graphics device reported an error, so the picture may be wrong or missing. ${advice}`;
    app.append(notice);
  }
};

const run = createRun(location.search);
const webGLForced = isWebGLForced(location.search);

async function openScene(container: HTMLElement): Promise<void> {
  try {
    const time = parseTime(location.search);
    const view = await createView(container, {
      time,
      forceWebGL: webGLForced,
      field: parseFieldOptions(location.search),
      onProblem: showProblem,
    });
    const freeCamera = new FreeCamera(view.camera);
    const stop = parseFlyover(location.search);
    const pose = parseCamera(location.search) ?? (stop === null ? null : flyover(stop));
    if (pose) placeCamera(view.camera, pose);
    freeCamera.connect(view.canvas);
    view.onFrame((dt) => freeCamera.update(dt));
    const panel = new DebugPanel({ run, timer: view.timer, backend: view.backend, webGLForced });
    panel.addSection(skyFields(view.sky, time));
    container.append(panel.element);
    panel.visible = !isPanelHidden(location.search);
    // Set after the first frame: the browser tests wait for it.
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
