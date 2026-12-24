import { FreeCamera } from './render/free-camera';
import { isWebGLForced, NoBackendError } from './render/renderer';
import { createView } from './render/view';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('index.html has no #app element');

try {
  const view = await createView(app, { forceWebGL: isWebGLForced(location.search) });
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
