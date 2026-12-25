import type { Object3D, PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Anchor } from './anchor';
import type { Cloud } from './cloud';
import { createFieldLight } from './field-light';
import { WaveMap } from './field-waves';
import { createEvenWind, WindMap } from './field-wind';
import { Grass } from './grass';
import { createGround } from './ground';
import { GroundSurface } from './ground-surface';
import type { Sky } from './sky';
import type { StormNodes } from './storm-nodes';

/** For debugging and pictures. */
export interface FieldOptions {
  /** Draws lines every 1, 10, 100 and 1000 m. */
  readonly grid?: boolean;
  /** An even wind of this speed, m/s, instead of the wind of the storm. */
  readonly windSpeed?: number;
  /** Share of the blades that is drawn, 0 to 1. A thinner stand has wider blades. */
  readonly blades?: number;
}

/** The ground and the grass with what they share. */
export interface Field {
  readonly ground: Object3D;
  readonly grass: Object3D;
  /** Call before every frame, when the camera has its place. `time` is that of the storm, s: with it the blades swing. */
  update(camera: PerspectiveCamera, time: number): void;
  /** Computes the wind and its waves around the camera. Call after `update`, before the ground or the grass is drawn. */
  renderWind(renderer: WebGPURenderer): void;
}

export function createField(sky: Sky, cloud: Cloud | null, storm: StormNodes, { grid = false, windSpeed, blades = 1 }: FieldOptions = {}): Field {
  const seconds = uniform(0);
  const anchor = new Anchor();
  const surface = new GroundSurface(anchor);
  const light = createFieldLight(sky, cloud);
  const wind = new WindMap(windSpeed === undefined ? storm.windAt : createEvenWind(seconds, windSpeed));
  const waves = new WaveMap(anchor, wind, seconds);
  const grass = new Grass({ anchor, surface, wind, waves, light, seconds, blades });
  return {
    ground: createGround({ anchor, surface, wind, waves, light, grid }),
    grass: grass.object,
    update(camera, time) {
      seconds.value = time;
      anchor.update(camera.position);
      wind.update(camera.position);
      waves.update(camera.position);
      grass.update(camera);
    },
    renderWind(renderer) {
      wind.render(renderer);
      waves.render(renderer);
    },
  };
}
