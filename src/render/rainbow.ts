import { DataTexture, DataUtils, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderTarget, RGBAFormat } from 'three/webgpu';
import type { Node, Vector2, WebGPURenderer } from 'three/webgpu';
import { acos, float, Fn, If, screenUV, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { rainbow as config } from '../config/rainbow';
import type { RainNodes } from './rain-nodes';
import type { Ray } from './rain-nodes';
import { rainbowTable } from './rainbow-model';
import type { Sky } from './sky';

// Draws the rainbow. A small picture has the sunlight on the rain in every direction, which is smooth. The colors depend only on the angle to
// the point opposite to the sun and are read from a table in every pixel. So the bow is where the sun shines on rain, and nowhere else.

type Vector3Node = Node<'vec3'>;

const degree = Math.PI / 180;

/** What the rainbow needs from the rays of the cloud. */
export interface RainbowRays {
  /** The ray through a point of the picture, from 0 at the upper left to 1. */
  readonly rayAt: (point: Node<'vec2'>) => Ray & { readonly toSun: Vector3Node };
  /** Distance of what the ray there has met, m, the share that this and the rain hide, and the share that the rain hides. */
  readonly metAt: (point: Node<'vec2'>) => { readonly distance: Node<'float'>; readonly hidden: Node<'float'>; readonly rain: Node<'float'> };
}

function tableTexture(): DataTexture {
  const { texels } = config;
  const table = rainbowTable();
  const data = new Uint16Array(texels * 4);
  for (let i = 0; i < texels; i++) {
    for (let channel = 0; channel < 3; channel++) data[i * 4 + channel] = DataUtils.toHalfFloat(table[i * 3 + channel] ?? 0);
    data[i * 4 + 3] = DataUtils.toHalfFloat(1);
  }
  const found = new DataTexture(data, texels, 1, RGBAFormat, HalfFloatType);
  found.minFilter = LinearFilter;
  found.magFilter = LinearFilter;
  found.needsUpdate = true;
  return found;
}

export class Rainbow {
  readonly #sky: Sky;
  readonly #target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  readonly #sunlit = texture(this.#target.texture);
  readonly #table = texture(tableTexture());
  readonly #tracing: QuadMesh;
  readonly #rays: RainbowRays;
  readonly #isShown = uniform(0);

  constructor(sky: Sky, rain: RainNodes, rays: RainbowRays) {
    this.#sky = sky;
    this.#rays = rays;
    const material = new NodeMaterial();
    material.name = 'rainbow';
    material.depthTest = false;
    material.depthWrite = false;
    material.fragmentNode = Fn(() => {
      const point = uv().toVar();
      const ray = rays.rayAt(point);
      const sunlit = vec4(0).toVar();
      If(this.#angle(ray.direction, ray.toSun).lessThan(config.reach), () => {
        const { distance, hidden, rain: byRain } = rays.metAt(point);
        // Where a cloud or the tornado hides the rest, only the rain before it has a bow.
        const last = byRain.lessThan(hidden.mul(0.5)).select(ray.last.min(distance), ray.last).toVar();
        const found = rain.sunlitAlong({ ...ray, last }).toVar();
        const { direction } = ray;
        const air = sky.hazeAlong(vec3(direction.x, direction.z, direction.y.negate()), found.w);
        sunlit.assign(vec4(found.xyz.mul(air.transmittance), 1));
      });
      return sunlit;
    })();
    this.#tracing = new QuadMesh(material);
  }

  /** Degrees from the point opposite to the sun. */
  #angle(direction: Vector3Node, toSun: Vector3Node): Node<'float'> {
    return acos(direction.dot(toSun).negate().clamp(-1, 1)).div(degree);
  }

  /** The light of the bow at this pixel, kcd/m². For the picture of the cloud. */
  light(): Vector3Node {
    return Fn(() => {
      const light = vec3(0).toVar();
      If(this.#isShown.greaterThan(0), () => {
        const { direction, toSun } = this.#rays.rayAt(screenUV);
        const at = this.#angle(direction, toSun).div(config.reach).toVar();
        If(at.lessThan(1), () => {
          const color = vec4(this.#table.sample(vec2(at, 0.5))).rgb;
          light.assign(color.mul(vec4(this.#sunlit.sample(screenUV)).rgb).mul(float(config.share * config.strength)));
        });
      });
      return light;
    })();
  }

  /** `size`: of the picture, pixels. The rays of the cloud have to be drawn before. */
  render(renderer: WebGPURenderer, size: Vector2): void {
    // Higher up the sun moves the whole bow below the horizon.
    const { apparentElevation: elevation } = this.#sky.sun;
    const isShown = elevation > -1 && elevation < config.reach;
    this.#isShown.value = isShown ? 1 : 0;
    if (!isShown) return;
    const [width, height] = [Math.ceil(size.x / config.scale), Math.ceil(size.y / config.scale)];
    if (this.#target.width !== width || this.#target.height !== height) this.#target.setSize(width, height);
    renderer.setRenderTarget(this.#target);
    this.#tracing.render(renderer);
  }
}
