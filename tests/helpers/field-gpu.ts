import { FloatType, NodeMaterial, QuadMesh, RenderTarget, Vector2, Vector3, Vector4 } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { Fn, int, screenCoordinate, sin, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { generateSounding } from '../../src/atmosphere/hodograph';
import { hodographs } from '../../src/config/day';
import { windMap } from '../../src/config/field';
import { Anchor } from '../../src/render/anchor';
import { WaveMap } from '../../src/render/field-waves';
import { WindMap } from '../../src/render/field-wind';
import { placeBlade } from '../../src/render/grass';
import { bendBladeNode, bladePointNode } from '../../src/render/grass-bend';
import { createRenderer } from '../../src/render/renderer';
import { createStormNodes } from '../../src/render/storm-nodes';
import { createStormRun } from '../../src/storm/playback';
import { packMaps } from '../../src/storm/precipitation';
import { createStorm } from '../../src/storm/storm';
import { createWindField, windAt, windFrame } from '../../src/storm/wind';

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

/**
 * The sum of the waves at places in the world, scene axes x and z, m, for each place of the camera and time, s. The wind is that of the test. It is
 * linear, so the wind map gives it back without an error.
 */
export async function wavesOnGpu(
  renderer: WebGPURenderer, moments: readonly { camera: readonly [x: number, z: number]; seconds: number }[], places: readonly (readonly [x: number, z: number])[],
): Promise<number[][]> {
  const anchor = new Anchor();
  const seconds = uniform(0);
  const corner = uniform(new Vector2()); // the shaders get only small numbers
  const wind = new WindMap(({ x, z }) => vec3(x.sub(30_000).div(200).add(3.5), 0, z.add(20_000).div(150).sub(4.5)));
  const waves = new WaveMap(anchor, wind, seconds);
  const [first] = places;
  if (!first) throw new Error('No places');
  const offsets = uniformArray(places.map(([x, z]) => new Vector2(x - first[0], z - first[1])));
  const results: number[][] = [];
  for (const { camera: [x, z], seconds: time } of moments) {
    seconds.value = time;
    corner.value.set(first[0] - x, first[1] - z);
    anchor.update(new Vector3(x, 1.7, z));
    wind.update({ x, z });
    waves.update({ x, z });
    wind.render(renderer);
    waves.render(renderer);
    // oxlint-disable-next-line no-await-in-loop
    const values = await evaluate(renderer, places.length, (index) => (
      vec4(waves.at((offsets.element(index) as unknown as Node<'vec2'>).add(corner)), 0, 0, 1)));
    results.push(values.map(([value]) => value ?? NaN));
  }
  return results;
}

/**
 * The wind on the ground around the scene from the storm, for two runs one after the other. The map is drawn before the first
 * moment too, as on the page. For each run, wind on the GPU and on the CPU, east and north, m/s.
 */
export async function stormWindOnGpu(renderer: WebGPURenderer, offsets: readonly (readonly [x: number, z: number])[]) {
  const nodes = createStormNodes();
  const map = new WindMap(nodes.windAt);
  map.update({ x: 0, z: 0 });
  const places = uniformArray(offsets.map((offset) => new Vector2(...offset)));
  const read = () => {
    map.render(renderer);
    return evaluate(renderer, offsets.length, (index) => vec4(map.at(places.element(index) as unknown as Node<'vec2'>), 0, 1));
  };
  const before = await read();
  const runs: { gpu: number[][]; cpu: number[][] }[] = [];
  for (const [seed, hodograph] of [[1, hodographs.moderate], [2, hodographs.extreme]] as const) {
    const sounding = generateSounding({ qv0: 0.014, hodograph });
    const storm = createStorm(sounding, seed);
    const wind = createWindField(sounding, seed);
    const maps = storm.precipitation();
    const state = storm.state();
    nodes.update({ run: createStormRun(sounding, storm.indices, seed), state, maps: { minute: 0, data: packMaps(maps.before, maps.after) }, mapShare: 0 });
    const gpu = await read(); // oxlint-disable-line no-await-in-loop
    const frame = windFrame(wind, state);
    const cpu = offsets.map(([x, z]) => {
      const out = new Float64Array(3);
      windAt(frame, [x, -z, windMap.height], out);
      return [...out];
    });
    runs.push({ gpu, cpu });
  }
  return { before, runs };
}
