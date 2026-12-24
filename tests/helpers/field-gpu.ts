import { FloatType, NodeMaterial, QuadMesh, RenderTarget, Vector2, Vector3, Vector4 } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { Fn, int, screenCoordinate, sin, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { Anchor } from '../../src/render/anchor';
import { WindMap } from '../../src/render/field-wind';
import { placeBlade } from '../../src/render/grass';
import { bendBladeNode, bladePointNode } from '../../src/render/grass-bend';
import { createRenderer } from '../../src/render/renderer';

// Runs parts of the shaders on the GPU of a browser and returns numbers instead of a picture. tests/browser/grass.spec.ts
// builds this file into a script.

export async function start(forceWebGL: boolean): Promise<WebGPURenderer> {
  const { renderer } = await createRenderer(forceWebGL, (problem) => { throw new Error(`GPU: ${problem}`); });
  return renderer;
}

/** Four numbers for each index from 0 to `count`. */
async function evaluate(renderer: WebGPURenderer, count: number, node: (index: Node<'int'>) => Node<'vec4'>): Promise<number[][]> {
  const target = new RenderTarget(count, 1, { type: FloatType, depthBuffer: false });
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => node(int(screenCoordinate.x)))();
  renderer.setRenderTarget(target);
  new QuadMesh(material).render(renderer);
  renderer.setRenderTarget(null);
  const values = Array.from(await renderer.readRenderTargetPixelsAsync(target, 0, 0, count, 1) as Float32Array);
  target.dispose();
  material.dispose();
  return Array.from({ length: count }, (_, i) => values.slice(i * 4, i * 4 + 4));
}

export interface BendCase {
  readonly wind: readonly [number, number];
  readonly droop: readonly [number, number];
  readonly bendSpeed: number;
  /** Share of the length of the blade. */
  readonly t: number;
}

/** For each case the lean of the point to the two sides and its height, and the angle of the tip. */
export function bendOnGpu(renderer: WebGPURenderer, cases: readonly BendCase[]): Promise<number[][]> {
  const winds = uniformArray(cases.map(({ wind, droop }) => new Vector4(...wind, ...droop)));
  const others = uniformArray(cases.map(({ bendSpeed, t }) => new Vector2(bendSpeed, t)));
  return evaluate(renderer, cases.length, (index) => {
    const wind = winds.element(index) as unknown as Node<'vec4'>;
    const other = others.element(index) as unknown as Node<'vec2'>;
    const { direction, foot, tip } = bendBladeNode(wind.xy, wind.zw, other.x);
    const point = bladePointNode(other.y, foot, tip).toVar();
    return vec4(direction.mul(point.x), point.y, tip);
  });
}

/** Offsets from the camera, m, x and z, of 16 blades of one tile of the world, for each place of the camera. */
export async function bladesOnGpu(
  renderer: WebGPURenderer, cameras: readonly (readonly [x: number, z: number])[], spacing: number, tile: readonly [number, number],
): Promise<number[][][]> {
  const anchor = new Anchor();
  const size = spacing * 16;
  const results: number[][][] = [];
  for (const [x, z] of cameras) {
    anchor.update(new Vector3(x, 1.7, z));
    const fromCamera = vec2(tile[0] - Math.floor(x / size), tile[1] - Math.floor(z / size));
    // One after another, because all of them use the same uniforms.
    // oxlint-disable-next-line no-await-in-loop
    results.push(await evaluate(renderer, 16, (index) => {
      const { offset, random } = placeBlade(anchor, 0, spacing, fromCamera, vec2(index.toFloat(), 3));
      return vec4(offset, random[0].xy);
    }));
  }
  return results;
}

/** East and north wind from the map around the camera for a wind of (10 + 5 sin(east / 200), 5 sin(north / 300)) m/s, given in scene axes. */
export function windOnGpu(
  renderer: WebGPURenderer, camera: readonly [x: number, z: number], offsets: readonly (readonly [x: number, z: number])[],
): Promise<number[][]> {
  const wind = new WindMap((position) => vec3(sin(position.x.div(200)).mul(5).add(10), 0, sin(position.z.div(300)).mul(5)));
  wind.update({ x: camera[0], z: camera[1] });
  wind.render(renderer);
  const places = uniformArray(offsets.map((offset) => new Vector2(...offset)));
  return evaluate(renderer, offsets.length, (index) => vec4(wind.at(places.element(index) as unknown as Node<'vec2'>), 0, 1));
}
