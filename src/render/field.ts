import type { Object3D, PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Anchor } from './anchor';
import { createFieldLight } from './field-light';
import { createPlaceholderWind, WindMap } from './field-wind';
import { Grass } from './grass';
import { createGround } from './ground';
import { GroundSurface } from './ground-surface';
import type { Sky } from './sky';

/** For debugging and pictures. */
export interface FieldOptions {
  /** Draws lines every 1, 10, 100 and 1000 m. */
  readonly grid?: boolean;
  /** Speed of the placeholder wind, m/s. */
  readonly windSpeed?: number;
  /** Stops the time of the scene at this second. */
  readonly time?: number;
}

/** The ground and the grass with what they share. */
export interface Field {
  readonly ground: Object3D;
  readonly grass: Object3D;
  /** Call before every frame, when the camera has its place. `dt` is the time since the previous one, s. */
  update(camera: PerspectiveCamera, dt: number): void;
  /** Computes the wind around the camera. Call after `update`, before the ground or the grass is drawn. */
  renderWind(renderer: WebGPURenderer): void;
}

export function createField(sky: Sky, { grid = false, windSpeed, time }: FieldOptions = {}): Field {
  const seconds = uniform(time ?? 0);
  const anchor = new Anchor();
  const surface = new GroundSurface(anchor);
  const light = createFieldLight(sky);
  const wind = new WindMap(createPlaceholderWind(seconds, windSpeed)); // task 2.1 puts its own here
  const grass = new Grass({ anchor, surface, wind, light, seconds });
  return {
    ground: createGround({ anchor, surface, wind, light, grid }),
    grass: grass.object,
    update(camera, dt) {
      if (time === undefined) seconds.value += dt;
      anchor.update(camera.position);
      wind.update(camera.position);
      grass.update(camera);
    },
    renderWind: (renderer) => wind.render(renderer),
  };
}
