import { FreeCamera } from './render/free-camera';
import { isWebGLForced, NoBackendError } from './render/renderer';
import type { GpuProblem } from './render/renderer';
import { createView } from './render/view';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const showProblem = (problem: GpuProblem) => {
  const advice = isWebGLForced(location.search)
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

try {
  const view = await createView(app, {
    forceWebGL: isWebGLForced(location.search),
    onProblem: showProblem,
  });
  const freeCamera = new FreeCamera(view.camera);
  freeCamera.connect(view.canvas);
  view.onFrame((dt) => freeCamera.update(dt));
  // Set after the first frame: the browser tests wait for it.
  app.dataset['backend'] = view.backend;
} catch (error) {
  if (!(error instanceof NoBackendError)) throw error;
  app.textContent = 'Stormchaser needs WebGPU or WebGL 2, and this browser could not start either. '
    + 'Update the browser or turn on hardware acceleration in its settings.';
  console.error(error);
}
