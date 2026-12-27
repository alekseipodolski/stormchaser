import { HalfFloatType, NearestFilter, NodeMaterial, QuadMesh, RenderTarget, Vector2, Vector4 } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { float, int, outputStruct, texture, uint, uniform, uv, vec2, vec4 } from 'three/tsl';
import { cloudDrawing } from '../config/cloud-drawing';

// Where the rays of the cloud are stored. A graphics card with tiles gives each of its cores whole tiles of the picture. The rays that need the most
// steps lie next to each other, in the few rows above the horizon, so the cores with these tiles worked on while the others had nothing left to do.
// Blocks of rays in mixed order, in a texture of their own, give every tile some of all parts of the picture. The rays of a block stay together, because they take similar ways.
// With many rays every core gets enough tiles anyway, and rays that are near each other read the same parts of the textures: then nothing is mixed.

const { block: side, most } = cloudDrawing.mixedBlocks;

type Place = Node<'vec2'>;

const common = (a: number, b: number): number => b === 0 ? a : common(b, a % b);

/** Block `i` of `count` is stored as number `i * factor % count`, and `inverse` leads back. */
export function mixedOrder(count: number): { readonly factor: number; readonly inverse: number } {
  // Near the golden ratio neighbors get far apart, and also those of the next rows.
  let factor = Math.max(Math.round(count * 0.618), 1);
  while (common(factor, count) > 1) factor++;
  let inverse = 1;
  while (factor * inverse % count !== 1 % count) inverse++;
  return { factor, inverse };
}

/** A texture in which the rays are followed in mixed order, and the pass that puts them back. */
export class RayBlocks {
  /** Blocks across and down, `factor` and `inverse` of `mixedOrder`. */
  readonly #blocks = uniform(new Vector4(1, 1, 1, 1));
  /** Pixels of the texture in which the rays are followed. */
  readonly #size = uniform(new Vector2(1, 1));
  readonly #mixed = new RenderTarget(1, 1, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, count: 2 });
  readonly #ordering: QuadMesh;
  readonly #rays: Place;
  #isMixed = false;

  /** `rays`: of the picture, across and down. */
  constructor(rays: Place) {
    this.#rays = rays;
    const [color, depth] = this.#mixed.textures;
    if (!color || !depth) throw new Error('The rays need two textures.');
    // The same names as in the texture of the picture, because the shader of the rays writes to both.
    color.name = 'cloud';
    depth.name = 'cloudDepth';
    const material = new NodeMaterial();
    material.name = 'rays in order';
    const place = this.#moved(uv().mul(rays).floor().toVar(), this.#blocks.z).add(0.5).div(this.#size).toVar();
    material.fragmentNode = outputStruct(vec4(texture(color, place).level(int(0))), vec4(texture(depth, place).level(int(0)))) as unknown as Node<'vec4'>;
    material.depthTest = false;
    material.depthWrite = false;
    this.#ordering = new QuadMesh(material);
  }

  /** Whether the rays are few enough. */
  get isMixed(): boolean {
    return this.#isMixed;
  }

  /** Where the rays have to be followed; null if they are too many to mix them and can go to the picture at once. */
  get target(): RenderTarget | null {
    return this.#isMixed ? this.#mixed : null;
  }

  /** The same size as in the constructor. */
  resize({ x, y }: Vector2): void {
    const [across, down] = [Math.ceil(x / side), Math.ceil(y / side)];
    this.#isMixed = x * y <= most;
    if (!this.#isMixed) {
      this.#mixed.setSize(1, 1);
      return;
    }
    const { factor, inverse } = mixedOrder(across * down);
    this.#blocks.value.set(across, down, factor, inverse);
    this.#size.value.set(across * side, down * side);
    this.#mixed.setSize(this.#size.value.x, this.#size.value.y);
  }

  /** Brings the rays from `target` to the picture of the rays. */
  putInOrder(renderer: WebGPURenderer, picture: RenderTarget): void {
    if (!this.#isMixed) return;
    renderer.setRenderTarget(picture);
    this.#ordering.render(renderer);
  }

  #moved(pixel: Place, factor: Node<'float'>): Place {
    const { x: across, y: down } = this.#blocks;
    const block = pixel.div(side).floor().toVar();
    const to = float(uint(block.y.mul(across).add(block.x)).mul(uint(factor)).mod(uint(across.mul(down)))).toVar();
    const row = to.add(0.5).div(across).floor().toVar(); // a graphics card may divide 141 by 47 to a little less than 3
    const target: Place = vec2(to.sub(row.mul(across)), row);
    return target.sub(block).mul(side).add(pixel);
  }

  /** The ray that belongs to a place of the texture, 0..1. The last blocks reach beyond the picture and repeat its last rays. */
  rayAt(place: Place): Place {
    return this.#moved(place.mul(this.#size).floor().toVar(), this.#blocks.w).min(this.#rays.sub(1));
  }
}
