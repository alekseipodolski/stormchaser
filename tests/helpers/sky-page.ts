import { DataTexture, FloatType, NodeMaterial, QuadMesh, RenderTarget } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, int, ivec2, screenCoordinate, textureLoad, vec4 } from 'three/tsl';
import type { LocalTime } from '../../src/atmosphere/sun';
import { createRenderer } from '../../src/render/renderer';
import { hazeDays } from '../../src/config/sky';
import type { HazeKind } from '../../src/config/sky';
import { Sky } from '../../src/render/sky';
import { points } from './sky-points';
import type { Colors, Measured } from './sky-points';

// Runs in the browser, for tests/browser/sky.spec.ts: draws the nodes of the sky into numbers.

/** Pixels in a row. three.js wants rows of WebGPU to be a multiple of 256 bytes, and a pixel has 16. */
const width = 64;

export async function measure(forceWebGL: boolean, time: LocalTime, height: number, haze: HazeKind): Promise<{ backend: string; values: Measured }> {
  const { renderer, backend } = await createRenderer(forceWebGL, (problem) => { throw new Error(problem); });
  const sky = new Sky(time, hazeDays[haze]);
  sky.update(renderer, height);

  const data = new Float32Array(4 * width);
  // Scene axes: east, up, south.
  for (const [i, { direction: [east, north, up], distance }] of points.entries()) data.set([east, up, -north, distance], 4 * i);
  const input = new DataTexture(data, width, 1, undefined, FloatType);
  input.needsUpdate = true;

  const values = {} as Record<keyof Measured, Colors>;
  const draw = async (name: keyof Measured, color: (direction: Node<'vec3'>, distance: Node<'float'>) => Node<'vec3'>) => {
    const target = new RenderTarget(width, 1, { type: FloatType, depthBuffer: false });
    const material = new NodeMaterial();
    material.fragmentNode = Fn(() => {
      const point = textureLoad(input, ivec2(int(screenCoordinate.x), 0)).toVar();
      return vec4(color(point.xyz, point.w), 1);
    })();
    renderer.setRenderTarget(target);
    new QuadMesh(material).render(renderer);
    renderer.setRenderTarget(null);
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, 1);
    values[name] = points.map((_, i) => [pixels[4 * i] ?? NaN, pixels[4 * i + 1] ?? NaN, pixels[4 * i + 2] ?? NaN]);
  };
  await draw('sky', (direction) => sky.radiance(direction));
  await draw('hazeLight', (direction, distance) => sky.hazeAlong(direction, distance).light);
  await draw('hazeTransmittance', (direction, distance) => sky.hazeAlong(direction, distance).transmittance);
  await draw('sunlight', (_, distance) => sky.sunlight(distance.div(10)));
  await draw('above', (_, distance) => sky.ambient(distance.div(10)).above);
  await draw('below', (_, distance) => sky.ambient(distance.div(10)).below);
  renderer.dispose();
  return { backend, values };
}
