import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import type { LocalTime } from '../atmosphere/sun';
import { startTime } from '../config/sky';
import { camera as cameraConfig } from '../config/view';
import { placeCamera } from './coordinates';
import { createField } from './field';
import type { FieldOptions } from './field';
import { SceneDrawer } from './passes';
import { createRenderer } from './renderer';
import type { Backend, GpuProblem } from './renderer';
import { Sky } from './sky';
import { FrameTimer } from './timing';
import { setToneMapping } from './tone-mapping';

export interface View {
  readonly renderer: WebGPURenderer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly sky: Sky;
  readonly timer: FrameTimer;
  /** Calls the listener before every frame with the time since the previous one, s, and FrameTiming.time, ms. */
  onFrame(listener: FrameListener): void;
}

export type FrameListener = (dt: number, time: number) => void;

export interface ViewOptions {
  forceWebGL: boolean;
  /** Draws exactly this many pixels and scales the picture to the container. Without it the size follows the window. */
  size?: { readonly width: number; readonly height: number };
  /** Decides where the sun is. Without it, the time of src/config/sky.ts. */
  time?: LocalTime;
  field?: FieldOptions;
  /** Called when the GPU fails after the start. The frame loop has already stopped if the device is lost. */
  onProblem: (problem: GpuProblem) => void;
}

/** Creates the scene inside the container, draws the first frame and starts the frame loop. */
export async function createView(container: HTMLElement, options: ViewOptions): Promise<View> {
  const { renderer, backend } = await createRenderer(options.forceWebGL, (problem) => {
    if (problem === 'lost') void renderer.setAnimationLoop(null);
    options.onProblem(problem);
  });
  const canvas = renderer.domElement;
  container.append(canvas);

  setToneMapping(renderer);
  const scene = new Scene();
  const sky = new Sky(options.time ?? startTime);
  scene.backgroundNode = sky.background();
  scene.fogNode = sky.fog();
  const field = createField(sky, options.field);
  scene.add(field.grass, field.ground, sky.lights);

  const camera = new PerspectiveCamera(cameraConfig.fov, 1, cameraConfig.near, cameraConfig.far);
  placeCamera(camera, cameraConfig.start);

  const setAspect = (aspect: number) => {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };
  let size = '';
  const fitToContainer = () => {
    // Compared every frame, because moving to a screen with another pixel ratio fires no resize event.
    const { clientWidth: width, clientHeight: height } = container;
    const pixelRatio = Math.min(devicePixelRatio, cameraConfig.maxPixelRatio);
    const newSize = `${width}x${height}@${pixelRatio}`;
    if (newSize === size || width === 0 || height === 0) return;
    size = newSize;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    setAspect(width / height);
  };
  if (options.size) {
    const { width, height } = options.size;
    renderer.setDrawingBufferSize(width, height, 1);
    setAspect(width / height);
    Object.assign(canvas.style, { width: '100%', height: '100%', objectFit: 'contain' });
  }
  const resize = options.size ? () => {} : fitToContainer;

  const listeners: FrameListener[] = [];
  const timer = new FrameTimer(renderer);
  const drawer = new SceneDrawer(renderer, scene, [
    { name: 'grass and crops', object: field.grass, prepare: field.renderWind },
    { name: 'ground and roads', object: field.ground },
  ]);
  let previous: number | null = null;
  const frame = (time: number) => {
    const interval = previous === null ? null : time - previous;
    previous = time;
    timer.frame(time, interval, () => {
      const dt = (interval ?? 0) / 1000;
      for (const listener of listeners) listener(dt, time);
      resize();
      field.update(camera, dt);
      if (sky.needsUpdate(camera.position.y)) timer.pass('sky', () => sky.update(renderer, camera.position.y));
      drawer.draw(camera, timer);
    });
  };
  // The browser draws no frames for a hidden page, and that pause is not a slow frame.
  document.addEventListener('visibilitychange', () => { previous = null; });

  resize();
  field.update(camera, 0);
  sky.update(renderer, camera.position.y);
  drawer.draw(camera, timer);
  await renderer.setAnimationLoop(frame);

  return { renderer, backend, scene, camera, canvas, sky, timer, onFrame: (listener) => void listeners.push(listener) };
}
