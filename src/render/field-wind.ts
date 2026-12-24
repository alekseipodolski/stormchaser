import { HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderTarget, Vector2 } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { Fn, float, int, ivec2, texture, uint, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { evenWind as config, windMap as mapConfig } from '../config/field';
import { smoothNoise } from './noise';

/** From a position in the scene, m, to the wind relative to the ground, m/s, both in scene axes: `StormNodes.windAt`. */
export type WindFunction = (position: Node<'vec3'>) => Node<'vec3'>;

/**
 * One wind everywhere, with gusts that move along with it, for tests and pictures that need a wind of a certain speed.
 * `seconds` is the time of the scene, `speed` in m/s.
 */
export function createEvenWind(seconds: Node<'float'>, speed: number): WindFunction {
  const mean = vec2(speed * Math.sin(config.heading), -speed * Math.cos(config.heading));
  return (position) => {
    const pattern = position.xz.sub(mean.mul(seconds));
    const gusts = config.gusts.map(({ size, share }, i) => {
      const place = pattern.div(size).toVar();
      const cell = place.floor().toVar();
      return smoothNoise(ivec2(cell), place.sub(cell), uint(100 + i)).xy.mul(share);
    }).reduce((sum, gust) => sum.add(gust));
    // Along the wind the full gust, across it half of it.
    const across = vec2(mean.y.negate(), mean.x);
    const wind = mean.mul(gusts.x.add(1)).add(across.mul(gusts.y.mul(0.5))).toVar();
    return vec3(wind.x, 0, wind.y);
  };
}

/**
 * The wind near the ground around the camera, computed once per frame on nested square grids, each coarser and wider than
 * the one before. So the cost of the wind does not grow with the number of blades and pixels. The cells keep their places in
 * the world when the camera moves. `Ghost of Tsushima` reads its wind from a texture for the same reason (GDC 2021, known
 * from summaries).
 */
export class WindMap {
  readonly #target: RenderTarget;
  readonly #quad: QuadMesh;
  /** Of each level: the place of the camera in cells from the corner of the grid. */
  readonly #camera = mapConfig.cells.map(() => uniform(new Vector2()));
  /** Of each level: east and north of the corner, m. */
  readonly #corner = mapConfig.cells.map(() => uniform(new Vector2()));

  constructor(wind: WindFunction) {
    const { size, cells, height } = mapConfig;
    this.#target = new RenderTarget(size * cells.length, size, {
      type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false,
    });
    this.#target.texture.name = 'wind near the ground';
    const material = new NodeMaterial();
    material.name = 'wind near the ground';
    material.fragmentNode = Fn(() => {
      const place = uv().mul(vec2(size * cells.length, size)).toVar(); // cells, in the middle of one
      const level = int(place.x.div(size));
      const cell = vec2(place.x.mod(size), place.y).toVar();
      const position = cells
        .map((width, i) => ({ i, at: this.#corner[i]?.add(cell.mul(width)) ?? vec2(0) }))
        .reduceRight<Node<'vec2'> | null>((rest, { i, at }) => rest ? level.equal(i).select(at, rest) : at, null);
      const at = (position ?? vec2(0)).toVar();
      const { x, z } = wind(vec3(at.x, height, at.y.negate())).toVar();
      return vec4(x, z.negate(), 0, 1); // east, north
    })();
    this.#quad = new QuadMesh(material);
    this.#quad.name = 'wind near the ground';
  }

  /** Call before every frame. The position is in scene axes. */
  update({ x, z }: { x: number; z: number }): void {
    const { size, cells } = mapConfig;
    for (const [i, width] of cells.entries()) {
      const column = Math.floor(x / width) - size / 2;
      const row = Math.floor(-z / width) - size / 2;
      this.#corner[i]?.value.set(column * width, row * width);
      this.#camera[i]?.value.set(x / width - column, -z / width - row);
    }
  }

  render(renderer: WebGPURenderer): void {
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.#target);
    this.#quad.render(renderer);
    renderer.setRenderTarget(target);
  }

  /** The horizontal wind, east and north, m/s, at an offset from the camera in the scene axes x and z, m. */
  at(offset: Node<'vec2'>): Node<'vec2'> {
    const { size, cells } = mapConfig;
    const place = vec2(offset.x, offset.y.negate()).toVar();
    const farthest = place.abs().x.max(place.abs().y).toVar();
    return cells.map((width, i) => {
      // Half a cell from the edge, so that the filter does not reach into the next level.
      const cell = place.div(width).add(this.#camera[i] ?? vec2(0)).clamp(0.5, size - 0.5);
      const value = texture(this.#target.texture, cell.add(vec2(i * size, 0)).div(vec2(size * cells.length, size))).level(float(0)).xy;
      const reach = width * size / 2;
      return { value, share: farthest.smoothstep(reach * 0.75, reach * 0.95) };
    }).reduceRight<Node<'vec2'> | null>((coarser, { value, share }) =>
      coarser ? value.mul(share.oneMinus()).add(coarser.mul(share)) : value, null) ?? vec2(0);
  }
}
