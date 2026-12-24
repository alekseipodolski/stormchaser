import { flyover, parseFlyover } from './debug/flyover';
import { DebugPanel, isPanelHidden } from './debug/panel';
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

try {
  const view = await createView(app, {
    forceWebGL: webGLForced,
    onProblem: showProblem,
  });
  const freeCamera = new FreeCamera(view.camera);
  const stop = parseFlyover(location.search);
  if (stop !== null) placeCamera(view.camera, flyover(stop));
  freeCamera.connect(view.canvas);
  view.onFrame((dt) => freeCamera.update(dt));
  const panel = new DebugPanel({ run, timer: view.timer, backend: view.backend, webGLForced });
  app.append(panel.element);
  panel.visible = !isPanelHidden(location.search);
  // Set after the first frame: the browser tests wait for it.
  app.dataset['backend'] = view.backend;
} catch (error) {
  if (!(error instanceof NoBackendError)) throw error;
  app.textContent = error.message;
  console.error(error);
}
