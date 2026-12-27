import { HalfFloatType, NearestFilter, NodeMaterial, QuadMesh, RenderTarget } from 'three/webgpu';
import type { Node, Texture, Vector2, WebGPURenderer } from 'three/webgpu';
import { Fn, float, int, Loop, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { cloudDrawing } from '../config/cloud-drawing';

// Which tiles of the picture get new rays through the cloud in a frame. Calm ones get them in every other frame, in turn like the fields of a
// chessboard, and `Cloud` keeps their last rays in between.

const { calm: config } = cloudDrawing;

type Place = Node<'vec2'>;

/** What decides in a frame whether calm tiles are left out. */
export interface FrameView {
  /** Number of the frame, 0 after a jump. */
  readonly count: number;
  /** Pixels by which far things move over the picture since the last frame. */
  readonly motion: number;
  /** Whether lightning is lit. */
  readonly isLit: boolean;
  /** m from the eye to the mesocyclone, on the map. */
  readonly away: number;
}

/** Knows in which frames all tiles need rays. Call it once for every frame. */
export class CalmFrames {
  #from = 0; // the frame

  isCalm({ count, motion, isLit, away }: FrameView): boolean {
    if (count === 0 || motion > config.motion || isLit) this.#from = count + config.rest;
    return count >= this.#from && away > config.away;
  }
}

export class CalmTiles {
  readonly #target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  /** 0 or 1: which half of the calm tiles has its turn. */
  readonly #turn = uniform(0);
  readonly #size: Place;
  readonly #quad: QuadMesh;

  /**
   * `distances`: those of the last rays, km. `size` of the picture of the rays, pixels. `isBusy`: whether something that needs all rays is
   * between two places of it, 0..1 from the upper left.
   */
  constructor(distances: Texture, size: Place, isBusy: (from: Place, to: Place) => Node<'bool'>) {
    this.#size = size;
    const material = new NodeMaterial();
    material.name = 'calm tiles';
    material.depthTest = false;
    material.depthWrite = false;
    material.fragmentNode = Fn(() => {
      const tile = uv().mul(size.div(config.tile).ceil()).floor().toVar();
      const corner = tile.mul(config.tile).toVar();
      const nearest = float(1e6).toVar();
      Loop({ start: int(0), end: int(config.tile ** 2), type: 'int', condition: '<' }, ({ i }) => {
        const ray = corner.add(vec2(float(i).mod(config.tile), float(i).div(config.tile).floor())).min(size.sub(1));
        nearest.assign(nearest.min(vec4(texture(distances, ray.add(0.5).div(size)).level(int(0))).x));
      });
      const isCalm = nearest.greaterThan(config.from / 1000).and(isBusy(corner.div(size), corner.add(config.tile).div(size)).not());
      const waits = isCalm.and(tile.x.add(tile.y).add(this.#turn).mod(2).equal(0));
      return vec4(waits.select(float(0), 1), 0, 0, 1);
    })();
    this.#quad = new QuadMesh(material);
  }

  /** Chooses the tiles of this frame. `size` as in the constructor. */
  render(renderer: WebGPURenderer, count: number, size: Vector2): void {
    this.#turn.value = count % 2;
    this.#target.setSize(Math.ceil(size.x / config.tile), Math.ceil(size.y / config.tile));
    renderer.setRenderTarget(this.#target);
    this.#quad.render(renderer);
  }

  /** Whether a pixel of the picture of the rays has some of another tile among the 5 x 5 around it. */
  static isAtBorder(pixel: Place): Node<'bool'> {
    const within = pixel.mod(config.tile).sub((config.tile - 1) / 2).abs();
    return within.x.max(within.y).greaterThan(config.tile / 2 - 2);
  }

  /** Whether this pixel of the picture of the rays gets a new ray. */
  hasRay(pixel: Place): Node<'bool'> {
    const tiles = this.#size.div(config.tile).ceil();
    return vec4(texture(this.#target.texture, pixel.div(config.tile).floor().add(0.5).div(tiles)).level(int(0))).x.greaterThan(0.5);
  }
}
