import { positionLocal } from 'three/tsl';
import { overcastBackground } from './overcast';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { Object3D, WebGPURenderer } from 'three/webgpu';
import type { LocalTime } from '../atmosphere/sun';
import type { Vec2 } from '../atmosphere/types';
import { startTime } from '../config/sky';
import type { HazeOfDay } from '../config/sky';
import { camera as cameraConfig } from '../config/view';
import type { StormMoment } from '../storm/moment';
import { Cloud } from './cloud';
import { placeCamera } from './coordinates';
import { Debris } from './debris';
import { Exposure } from './exposure';
import { createField } from './field';
import type { FieldOptions } from './field';
import type { Footage } from './footage';
import { glowLimitAt, LightningLight } from './lightning';
import { SceneDrawer } from './passes';
import { createRenderer } from './renderer';
import type { Backend, GpuProblem } from './renderer';
import { buildShaders, recordDrawings } from './shader-warm-up';
import { Sky } from './sky';
import { createStormNodes } from './storm-nodes';
import type { StormNodes } from './storm-nodes';
import { FrameTimer } from './timing';
import { Weather } from './weather';
import { setToneMapping } from './tone-mapping';

export interface View {
  readonly renderer: WebGPURenderer;
  /** What the renderer really runs on. */
  readonly backend: Backend;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly sky: Sky;
  readonly storm: StormNodes;
  /** null if it was turned off. */
  readonly cloud: Cloud | null;
  readonly timer: FrameTimer;
  /** Whether the shaders are built, so that frames are drawn. Before that the canvas stays empty. */
  readonly isReady: boolean;
  /** The look as from a video camera. Off until somebody turns it on. */
  readonly footage: Footage;
  /** Draws this moment of the storm from the next frame on. `origin` as in `StormNodes.update`. */
  show(moment: StormMoment, origin?: Vec2): void;
  /** Calls the listener before every frame with the time since the previous one, s, and FrameTiming.time, ms. */
  onFrame(listener: FrameListener): void;
  /** Draws at most this many pixels for each of the page along a side from the next frame on. */
  limitPixelRatio(most: number): void;
  /** Draws the whole scene with this many rows of pixels, and the browser enlarges it to the window. null: as many as `limitPixelRatio` allows. */
  limitLines(most: number | null): void;
}

export type FrameListener = (dt: number, time: number) => void;

export interface ViewOptions {
  forceWebGL: boolean;
  /** Draws exactly this many pixels and scales the picture to the container. Without it the size follows the window. */
  size?: { readonly width: number; readonly height: number };
  /** The most pixels for each of the page along a side. Without it, that of src/config/view.ts. Does not matter with `size`. */
  maxPixelRatio?: number;
  /** Decides where the sun is. Without it, the time of src/config/sky.ts. */
  time?: LocalTime;
  /** The air of the day. Without it, a clear one. */
  haze?: HazeOfDay;
  field?: FieldOptions;
  /** false leaves out the cloud with its shadows, the rain and the lightning, for pictures and tests of something else. */
  cloud?: boolean;
  /** false leaves out the small clouds around the storm. */
  cumulus?: boolean;
  /** false leaves out the thin ice cloud high above. */
  cirrus?: boolean;
  /** Called while the shaders are built, with the passes of a frame that have theirs and all that are known so far. */
  onShaders?: (built: number, all: number) => void;
  /** Called when the GPU fails after the start. The frame loop has already stopped if the device is lost. */
  onProblem: (problem: GpuProblem) => void;
}

/** Creates the scene inside the container and starts the frame loop, which begins with building the shaders. */
export async function createView(container: HTMLElement, options: ViewOptions): Promise<View> {
  const { renderer, backend } = await createRenderer(options.forceWebGL, (problem) => {
    if (problem === 'lost') void renderer.setAnimationLoop(null);
    options.onProblem(problem);
  });
  const canvas = renderer.domElement;
  container.append(canvas);

  const scene = new Scene();
  const sky = new Sky(options.time ?? startTime, options.haze);
  setToneMapping(renderer, sky.mood);
  scene.backgroundNode = sky.background();
  scene.fogNode = sky.fog();
  const storm = createStormNodes();
  const lightning = new LightningLight();
  const cloud = options.cloud === false ? null : new Cloud(sky, { storm, lightning });
  if (cloud) scene.backgroundNode = overcastBackground(sky, cloud, sky.background(), positionLocal.normalize());
  if (cloud && options.cumulus === false) cloud.cumulus.amount.value = 0;
  if (cloud && options.cirrus === false) cloud.cirrus.amount.value = 0;
  const weather = cloud && new Weather(sky, cloud, lightning);
  const field = createField(sky, cloud, storm, options.field);
  scene.add(field.grass, field.ground, sky.lights);
  const debris = cloud && new Debris(sky, cloud);
  if (cloud && debris) scene.add(debris.object, cloud.object);
  if (weather) scene.add(weather.object);

  const camera = new PerspectiveCamera(cameraConfig.fov, 1, cameraConfig.near, cameraConfig.far);
  placeCamera(camera, cameraConfig.start);

  const setAspect = (aspect: number) => {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };
  let size = '';
  let maxPixelRatio = options.maxPixelRatio ?? cameraConfig.maxPixelRatio;
  let maxLines: number | null = null;
  const fitToContainer = () => {
    // Compared every frame, because moving to a screen with another pixel ratio fires no resize event.
    const { clientWidth: width, clientHeight: height } = container;
    // The renderer rounds down, so it gets a little more than the whole number.
    const pixelRatio = Math.min(devicePixelRatio, maxPixelRatio, maxLines === null ? Infinity : (maxLines + 0.01) / Math.max(height, 1));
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
  const drawer = new SceneDrawer(renderer, scene, sky, [
    { name: 'grass and crops', object: field.grass, prepare: field.renderWind },
    { name: 'ground and roads', object: field.ground },
    ...cloud ? [{ name: 'cloud', object: cloud.object, prepare: () => cloud.render(renderer, camera) }] : [],
    ...weather ? [{ name: 'rain and particles', object: weather.object, prepare: () => weather.render(renderer) }] : [],
  ]);
  // Solid like the ground, so it comes before the cloud. A pass of its own there costs 0.3 ms at 1080p also while it is hidden.
  if (cloud && debris) debris.object.renderOrder = cloud.object.renderOrder - 0.5;
  const exposure = new Exposure(sky, cloud);
  /**
   * Draws once what is hidden now: lightning, debris, rain near the camera. Their shaders are built when they are drawn for the first time,
   * and in the middle of the game that would be a jerk. The frame is drawn over it before anybody sees it.
   */
  const drawHidden = () => {
    const hidden: Object3D[] = [];
    scene.traverse((object) => { if (!object.visible) hidden.push(object); });
    for (const object of hidden) object.visible = true;
    weather?.render(renderer);
    drawer.drawUnseen(camera);
    for (const object of hidden) object.visible = false;
  };
  let isReady = false;
  let isBuilding = false;
  let isWarm = false; // everything was drawn once, also what is hidden
  let fieldBuilt: Promise<void> | null = null;
  const shaders = { built: 0, all: 0 };
  const build = (draw: () => void) => {
    const drawings = recordDrawings(renderer, draw);
    shaders.all += drawings.length;
    const onBuilt = () => options.onShaders?.(++shaders.built, shaders.all);
    // Without them the browser builds the shaders when they are drawn, so an error here must not keep the picture away.
    return buildShaders(renderer, drawings, onBuilt).catch(console.error);
  };
  /**
   * Builds the shaders in the background, first those of the field, then with the first moment of the storm all others. There is no picture
   * until then: the browser would build the shaders when they are drawn, and the whole page would stand still for seconds.
   */
  const prepare = () => {
    if (cloud && !cloud.shown) {
      fieldBuilt ??= build(() => {
        sky.update(renderer, camera.position.y);
        drawer.draw(camera, timer);
      });
      return;
    }
    isBuilding = true;
    const allBuilt = build(() => {
      if (sky.needsUpdate(camera.position.y)) sky.update(renderer, camera.position.y);
      drawHidden();
      drawer.draw(camera, timer);
    });
    void Promise.all([fieldBuilt, allBuilt]).then(() => {
      for (const part of [sky, cloud, weather, drawer.footage]) part?.startOver();
      [isBuilding, isReady, previous] = [false, true, null];
    });
  };
  let stormTime = 0;
  let previous: number | null = null;
  const frame = (time: number) => {
    if (isBuilding) return;
    const interval = previous === null ? null : time - previous;
    previous = time;
    timer.frame(time, interval, () => {
      for (const listener of listeners) listener((interval ?? 0) / 1000, time);
      resize();
      field.update(camera, stormTime);
      renderer.toneMappingExposure = exposure.follow(camera.position, (interval ?? 0) / 1000);
      lightning.glowLimit = glowLimitAt(sky.sun.apparentElevation * 180 / Math.PI) * drawer.footage.flashes;
      weather?.update(renderer, camera, (interval ?? 0) / 1000);
      if (!isReady) {
        prepare();
        return;
      }
      if (sky.needsUpdate(camera.position.y)) timer.pass('sky', () => sky.update(renderer, camera.position.y));
      if (!isWarm) {
        isWarm = true;
        drawHidden();
      }
      drawer.draw(camera, timer);
    });
  };
  // The browser draws no frames for a hidden page, and that pause is not a slow frame.
  document.addEventListener('visibilitychange', () => { previous = null; });

  resize();
  field.update(camera, 0);
  renderer.toneMappingExposure = exposure.follow(camera.position, 0);
  await renderer.setAnimationLoop(frame);

  return {
    renderer, backend, scene, camera, canvas, sky, storm, cloud, timer, footage: drawer.footage,
    get isReady() { return isReady; },
    show(moment, origin) {
      sky.mood.setDay(moment.run.indices.cape);
      storm.update(moment, origin);
      cloud?.show(moment, origin);
      debris?.update(moment.state, origin);
      stormTime = moment.state.time;
    },
    onFrame: (listener) => void listeners.push(listener),
    limitPixelRatio: (most) => { maxPixelRatio = most; },
    limitLines: (most) => { maxLines = most; },
  };
}
