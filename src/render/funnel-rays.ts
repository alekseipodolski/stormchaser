import { BufferGeometry, Float32BufferAttribute, HalfFloatType, Mesh, NearestFilter, NodeMaterial, OrthographicCamera, RenderTarget, Vector4 } from 'three/webgpu';
import type { Node, Vector2, Vector3, WebGPURenderer } from 'three/webgpu';
import { float, Fn, If, int, mix, outputStruct, positionGeometry, property, texture, uniform, varying, vec4 } from 'three/tsl';
import type { FunnelFrame } from '../storm/funnel';
import { bendReach } from '../storm/wind';
import type { CloudLight } from './cloud-light';
import type { FunnelNodes, Traced, VortexRay } from './funnel-nodes';
import type { LightningNodes } from './lightning';
import type { Sky } from './sky';

// The rays of the cloud through the funnel and the dust, docs/SPEC.md section 10, task 2.6. They are followed in a pass of their
// own before those through the cloud, and only in the part of the picture where the tornado can be. So the rest of the picture
// pays nothing, also not for a longer shader.

/** The camera in the axes of a place, as `Cloud` has it. `right` and `down` go from the middle of the picture to its edge. */
export interface EyeValues { readonly place: Vector3; readonly forward: Vector3; readonly right: Vector3; readonly down: Vector3 }

/** Upright box around the axis, leaning with it, that contains the funnel and the dust. */
function* corners({ foot, top, bend, base, reach, ceiling, dust }: FunnelFrame): Generator<[number, number, number], void> {
  const wide = Math.max(reach, dust.reach) + bendReach(bend);
  for (const z of [0, ceiling]) {
    for (const [x, y] of [[-wide, -wide], [wide, -wide], [-wide, wide], [wide, wide]] as const) {
      yield [foot[0] + top[0] * z / base + x, foot[1] + top[1] * z / base + y, z];
    }
  }
}

/** The part of the picture that contains the tornado: left, top, right, bottom, 0..1. null if it is outside. */
export function boundsOf(frame: FunnelFrame, { place, forward, right, down }: EyeValues): [number, number, number, number] | null {
  let [left, top, low, bottom] = [1, 1, 0, 0];
  let [ahead, behind] = [0, 0];
  for (const [x, y, z] of corners(frame)) {
    const [dx, dy, dz] = [x - place.x, y - place.y, z - place.z];
    const along = (way: Vector3) => (dx * way.x + dy * way.y + dz * way.z);
    const depth = along(forward);
    if (depth < 1) { behind++; continue; }
    ahead++;
    const [u, v] = [along(right) / right.lengthSq() / depth / 2 + 0.5, along(down) / down.lengthSq() / depth / 2 + 0.5];
    [left, top, low, bottom] = [Math.min(left, u), Math.min(top, v), Math.max(low, u), Math.max(bottom, v)];
  }
  if (ahead === 0) return null;
  if (behind > 0) return [0, 0, 1, 1]; // the camera is next to it or in it
  const bounds = [Math.max(left, 0), Math.max(top, 0), Math.min(low, 1), Math.min(bottom, 1)] as [number, number, number, number];
  return bounds[0] < bounds[2] && bounds[1] < bounds[3] ? bounds : null;
}

export class FunnelRays {
  readonly #target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, count: 2 });
  readonly #bounds = uniform(new Vector4(0, 0, 0, 0));
  readonly #size: Node<'vec2'>;
  // Not a `QuadMesh`: that always covers the whole picture.
  readonly #quad: Mesh;
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  #isReady = false;

  /** `rayAt` gives the ray of a pixel of the small picture, `size` in pixels. */
  constructor(funnel: FunnelNodes, sky: Sky, light: CloudLight, lightning: LightningNodes | null, size: Node<'vec2'>, rayAt: (pixel: Node<'vec2'>) => VortexRay) {
    this.#size = size;
    const [colors, distances] = this.#target.textures;
    if (!colors || !distances) throw new Error('The rays need two textures.');
    colors.name = 'funnel';
    distances.name = 'funnelDistance';
    const distance = property('vec4', 'funnelRayDistance');
    const corner = mix(this.#bounds.xy, this.#bounds.zw, positionGeometry.xy);
    const at = varying(corner, 'funnelPlace');
    const material = new NodeMaterial();
    material.name = 'funnel rays';
    material.depthTest = false;
    material.depthWrite = false;
    material.vertexNode = vec4(corner.x.mul(2).sub(1), corner.y.mul(-2).add(1), 0.5, 1);
    const color = Fn(() => {
      const { gathered, through, seenAt } = funnel.trace(sky, light, lightning, rayAt(at.mul(size).floor().toVar()));
      distance.assign(vec4(seenAt.div(1000), 0, 0, 1));
      return vec4(gathered, through);
    })();
    material.fragmentNode = outputStruct(color, distance) as unknown as Node<'vec4'>;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0], 3));
    this.#quad = new Mesh(geometry, material);
    this.#quad.frustumCulled = false;
  }

  /** `size` as in the constructor. */
  render(renderer: WebGPURenderer, frame: FunnelFrame | null, eye: EyeValues, size: Vector2): void {
    const bounds = frame && boundsOf(frame, eye);
    if (!bounds) {
      this.#bounds.value.set(0, 0, 0, 0);
      // Once without a tornado and without a pixel, so that the shader is ready before the first one comes down.
      if (!this.#isReady) this.#draw(renderer);
      return;
    }
    this.#target.setSize(size.x, size.y);
    // Whole pixels, so that the test in `read` agrees with what was drawn.
    const [left, top, right, bottom] = bounds;
    this.#bounds.value.set(
      Math.floor(left * size.x) / size.x, Math.floor(top * size.y) / size.y, Math.ceil(right * size.x) / size.x, Math.ceil(bottom * size.y) / size.y,
    );
    this.#draw(renderer);
  }

  #draw(renderer: WebGPURenderer): void {
    this.#isReady = true;
    renderer.setRenderTarget(this.#target);
    renderer.render(this.#quad, this.#camera);
  }

  /** Whether the tornado can be in a column of the picture, 0..1 from the left. */
  coversColumn(x: Node<'float'>): Node<'bool'> {
    return x.greaterThan(this.#bounds.x).and(x.lessThan(this.#bounds.z));
  }

  /** Whether the tornado can be between two places of the picture, 0..1 from the upper left. */
  covers(from: Node<'vec2'>, to: Node<'vec2'>): Node<'bool'> {
    const { x, y, z, w } = this.#bounds;
    return to.x.greaterThan(x).and(to.y.greaterThan(y)).and(from.x.lessThan(z)).and(from.y.lessThan(w));
  }

  /** What the ray of this pixel met. Has to be called inside `Fn`. */
  read(pixel: Node<'vec2'>): Traced {
    const light = vec4(0, 0, 0, 1).toVar();
    const seenAt = float(0).toVar();
    const at = pixel.add(0.5).div(this.#size).toVar();
    If(this.coversColumn(at.x).and(at.y.greaterThan(this.#bounds.y)).and(at.y.lessThan(this.#bounds.w)), () => {
      const [colors, distances] = this.#target.textures;
      light.assign(vec4(texture(colors, at).level(int(0))));
      seenAt.assign(vec4(texture(distances, at).level(int(0))).x.mul(1000));
    });
    return { gathered: light.xyz, through: light.w, seenAt };
  }
}
