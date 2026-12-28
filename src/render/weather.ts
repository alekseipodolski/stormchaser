import { Object3D } from 'three/webgpu';
import type { PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import type { Cloud } from './cloud';
import type { LightningLight } from './lightning';
import { LightningChannels } from './lightning-channels';
import { NearRain } from './near-rain';
import type { Sky } from './sky';

/** What is drawn over the cloud: the channels of lightning, and the rain and hail around the camera. */
export class Weather {
  /** Has to be in the scene and is drawn after the cloud. */
  readonly object = new Object3D(); // a Group with a renderOrder below 0 would come before everything else
  readonly #cloud: Cloud;
  readonly #lightning: LightningLight;
  readonly #channels: LightningChannels;
  readonly #near: NearRain | null;

  constructor(sky: Sky, cloud: Cloud, lightning: LightningLight) {
    this.#cloud = cloud;
    this.#lightning = lightning;
    this.#channels = new LightningChannels(lightning, cloud, sky);
    this.#near = cloud.rain && new NearRain(cloud, cloud.rain, sky);
    this.object.name = 'rain and lightning';
    this.object.add(this.#channels.object);
    if (this.#near) this.object.add(this.#near.object);
  }

  /** Call once a frame before the cloud is rendered, when the camera and the exposure are set. `seconds` of real time have passed. */
  update(renderer: WebGPURenderer, camera: PerspectiveCamera, seconds: number): void {
    const { shown } = this.#cloud;
    if (!shown) return;
    const { moment, origin } = shown;
    this.#lightning.update(moment, seconds, renderer.toneMappingExposure);
    this.#channels.update(renderer, camera, moment.run.seed, origin);
    this.#near?.update(renderer, camera, moment, origin, seconds);
  }

  /** As `Sky.startOver`. */
  startOver(): void {
    this.#channels.startOver();
  }

  /** Draws what the objects need into textures. Call it before the scene is drawn. */
  render(renderer: WebGPURenderer): void {
    this.#channels.render(renderer);
  }
}
