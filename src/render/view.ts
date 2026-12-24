import { Color, PerspectiveCamera, Scene } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { camera as cameraConfig, scene as sceneConfig } from '../config/view';
import { headingToYaw, toScene } from './coordinates';
import { createGround } from './ground';
import { createRenderer } from './renderer';
import type { Backend, GpuProblem } from './renderer';
import { FrameTimer } from './timing';

export interface View {
  readonly renderer: WebGPURenderer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly timer: FrameTimer;
  /** Calls the listener before every frame with the time since the previous one, s. */
  onFrame(listener: (dt: number) => void): void;
}

export interface ViewOptions {
  forceWebGL: boolean;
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

  const scene = new Scene();
  scene.background = new Color(sceneConfig.sky);
  scene.add(createGround());

  const { start } = cameraConfig;
  const camera = new PerspectiveCamera(cameraConfig.fov, 1, cameraConfig.near, cameraConfig.far);
  toScene(start.position, camera.position);
  camera.rotation.set(start.pitch, headingToYaw(start.heading), 0, 'YXZ');

  let size = '';
  const resize = () => {
    // Compared every frame, because moving to a screen with another pixel ratio fires no resize event.
    const { clientWidth: width, clientHeight: height } = container;
    const pixelRatio = Math.min(devicePixelRatio, cameraConfig.maxPixelRatio);
    const newSize = `${width}x${height}@${pixelRatio}`;
    if (newSize === size || width === 0 || height === 0) return;
    size = newSize;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const listeners: ((dt: number) => void)[] = [];
  const timer = new FrameTimer(renderer);
  let previous: number | null = null;
  const frame = (time: number) => {
    const interval = previous === null ? null : time - previous;
    previous = time;
    timer.frame(time, interval, () => {
      for (const listener of listeners) listener((interval ?? 0) / 1000);
      resize();
      timer.pass('scene', () => renderer.render(scene, camera));
    });
  };
  // The browser draws no frames for a hidden page, and that pause is not a slow frame.
  document.addEventListener('visibilitychange', () => { previous = null; });

  resize();
  renderer.render(scene, camera);
  await renderer.setAnimationLoop(frame);

  return { renderer, backend, scene, camera, canvas, timer, onFrame: (listener) => void listeners.push(listener) };
}
