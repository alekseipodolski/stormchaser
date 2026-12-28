import { generateSounding } from '../../src/atmosphere/hodograph';
import { dayIndices } from '../../src/atmosphere/indices';
import { ease } from '../../src/atmosphere/numeric';
import type { Vec2, Vec3 } from '../../src/atmosphere/types';
import { forwardFlank } from '../../src/config/cloud';
import { cloudDrawing, cloudLight, cloudOptics } from '../../src/config/cloud-drawing';
import { hodographs } from '../../src/config/day';
import { land } from '../../src/config/field';
import { dust as dustConfig, funnel as funnelConfig, swirl, vortexRay } from '../../src/config/funnel';
import { startTime } from '../../src/config/sky';
import { mesocyclone } from '../../src/config/storm';
import { StormClient } from '../../src/game/storm-client';
import { cloudAt, cloudBox, cloudDistanceAt, cloudFrame, cloudShape, cloudShapeAt } from '../../src/storm/cloud';
import { drawnRadius, dustAt, funnelDepthAt, funnelFrame, swirlAt } from '../../src/storm/funnel';
import type { FunnelFrame } from '../../src/storm/funnel';
import { stateBetween } from '../../src/storm/moment';
import type { CloudFrame } from '../../src/storm/cloud';
import type { MapPair, StormMoment, StormRun } from '../../src/storm/moment';
import { createPhases, stepsPerSecond } from '../../src/storm/phases';
import { createPrecipitationField, finishMap, packMaps, readMap, startMap } from '../../src/storm/precipitation';
import { rainExtinction } from '../../src/storm/rain-optics';
import { createStormRun, stepsPerPair } from '../../src/storm/playback';
import { bandFactor, bandsAt } from '../../src/storm/rain-bands';
import { createRandom, streams } from '../../src/storm/random';
import { Replay } from '../../src/storm/replay';
import { createStorm } from '../../src/storm/storm';
import type { StormState } from '../../src/storm/types';
import { axisAt, pressureDeficitAt, windAt, windFrame } from '../../src/storm/wind';
import {
  DataTexture, FloatType, Mesh, NearestFilter, NodeMaterial, PerspectiveCamera, QuadMesh, RenderTarget, RGBAFormat, Scene,
  Vector2, Vector3, WebGPURenderer,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  float, Fn, instancedArray, instanceIndex, ivec2, positionWorld, screenCoordinate, textureLoad, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { describeAdapter } from '../../src/render/renderer';
import { CalmTiles } from '../../src/render/calm-tiles';
import { Cloud } from '../../src/render/cloud';
import { passing } from '../../src/render/cloud-light';
import { createCloudNodes } from '../../src/render/cloud-nodes';
import { createFunnelNodes } from '../../src/render/funnel-nodes';
import { fromScene, placeCamera } from '../../src/render/coordinates';
import { createDisc } from '../../src/render/ground';
import { LightningLight } from '../../src/render/lightning';
import { Sky } from '../../src/render/sky';
import { createStormNodes } from '../../src/render/storm-nodes';
import type { Tolerance } from './gpu-tolerance';
import { drawnFunnel, rainAlongRays, tolerances } from './gpu-tolerance';

// Runs in the browser tests of the storm. It is built by storm-page-build.ts and served by the test itself, because the
// built page of the game gives no access to the storm.

type Quantity = Extract<keyof typeof tolerances, 'wind' | 'pressure' | 'rain' | 'hail'>;

/** The largest difference of a quantity in one case, as a share of what is allowed. */
interface Worst {
  readonly used: number;        // 1 is the limit
  readonly difference: number;
  readonly cpu: readonly number[];
  readonly gpu: readonly number[];
  readonly place: Vec3;         // relative to the mesocyclone
}

export interface CaseResult {
  readonly name: string;
  readonly points: number;
  readonly worst: Record<Quantity, Worst>;
  /** Highest values among the points, so that the test can tell that it has compared something. */
  readonly highest: Record<Quantity, number>;
}

interface Case {
  readonly name: string;
  readonly run: StormRun;
  readonly state: StormState;
  readonly origin: Vec2;
}

interface CaseMaps {
  readonly run: StormRun;
  readonly mesoV: number;
  readonly rfd: number;
  readonly pair: MapPair;
  readonly read: (kind: 'rain' | 'hail', p: Vec3) => number;
}

/** The day of all tests but the first. */
const moderate = { qv0: 0.014, hodograph: hodographs.moderate };
const moderateSounding = generateSounding(moderate);

const width = 64; // of the texture of points

/** Every generated day at several moments of one storm, with the tornado as it is, as narrow and as wide as it can be. */
function* cases(): Generator<Case, void> {
  for (const [number, [day, hodograph]] of Object.entries(hodographs).entries()) {
    const sounding = generateSounding({ qv0: 0.014, hodograph });
    const indices = dayIndices(sounding);
    const seed = firstTornadoSeed(indices);
    const run = createStormRun(sounding, indices, seed);
    const storm = createPhases(indices, seed);
    const seen = new Set<string>();
    for (let step = 0; seen.size < 6; step++) {
      const state = storm.state();
      const { phase, phaseProgress, tornado } = state;
      if (phaseProgress > 0.6 && !seen.has(phase)) {
        seen.add(phase);
        const name = `${day}, ${phase}`;
        yield { name, run, state, origin: [0, 0] };
        if (tornado && phase === 'tornado') {
          yield { name: `${name}, narrow`, run, state: { ...state, tornado: { ...tornado, vm: 100, rm: 30 } }, origin: [0, 0] };
          // There are two to four subvortices at this moment, others in every cycle. Not every day gets as many.
          const wide: StormState = { ...state, tornado: { ...tornado, vm: 100, rm: 500 } };
          while (windFrame(run.wind, wide).subvortices.length !== 2 + number % 3) wide.cycle++;
          yield { name: `${name}, wide`, run, state: wide, origin: [0, 0] };
          if (number === 0) yield { name: `${name}, widest`, run, state: { ...wide, tornado: { ...tornado, vm: 80, rm: 750 } }, origin: [0, 0] };
          yield { name: `${name}, wrapped in rain`, run: { ...run, wrapped: true }, state, origin: [0, 0] };
          // Three hours later the storm is more than 100 km away, and the scene has moved along with it.
          const later = 3 * 3600;
          const pos: Vec2 = [state.pos[0] + state.motion[0] * later, state.pos[1] + state.motion[1] * later];
          yield {
            name: `${name}, narrow and far from the start`, run, origin: [Math.round(pos[0]) - 700, Math.round(pos[1]) + 900],
            state: { ...state, time: state.time + later, pos, tornado: { ...tornado, pos, vm: 100, rm: 30 } },
          };
        }
      }
      storm.step(1 / stepsPerSecond);
    }
  }
}

function firstTornadoSeed(indices: StormRun['indices']): number {
  for (let seed = 1; ; seed++) {
    const storm = createPhases(indices, seed);
    while (storm.state().phase !== 'decay') {
      if (storm.state().tornado) return seed;
      storm.step(1 / stepsPerSecond);
    }
  }
}

/** Points relative to the mesocyclone: around the tornado and its subvortices, around the storm, high up and far away. */
function pointsFor({ run, state }: Case): Vec3[] {
  const random = createRandom(7, streams.wind);
  const points: Vec3[] = [];
  const ring = (center: Vec2, r: number, up: number) => {
    const angle = 2 * Math.PI * random();
    points.push([center[0] + r * Math.cos(angle), center[1] + r * Math.sin(angle), up]);
  };
  const heights = [0, 0.1, 1.7, 10, 50, 200, 1000, 3000, 7500, 12_000, 16_000];
  const base = state.tornado?.base ?? 700;
  const { rm, topOffset } = state.tornado ?? { rm: 100, topOffset: [0, 0] as const };
  const vortices = windFrame(run.wind, state).vortices;
  for (const up of [...heights, base * 0.5, base, base + 500]) {
    const tilt = Math.min(up / base, 1);
    const axis: Vec2 = [topOffset[0] * tilt, topOffset[1] * tilt];
    for (const x of [0, 0.01, 0.1, 0.28, 0.3, 0.5, 0.8, 1, 1.2, 2, 3, 4.99, 5.01, 8, 20]) ring(axis, x * rm, up);
    for (const vortex of vortices.slice(1)) {
      const center: Vec2 = [vortex.east - state.pos[0] + axis[0], vortex.north - state.pos[1] + axis[1]];
      for (const x of [0, 0.3, 1, 2.5]) ring(center, x * vortex.rm, up);
    }
    for (const r of [500, 1500, mesocyclone.radius[0], 2500, 5000, 9000, 15_000, 30_000, 60_000, 100_000]) {
      for (let i = 0; i < 6; i++) ring([0, 0], r, up);
    }
  }
  // All over the rain map and a little beyond it.
  for (let i = 0; i < 1500; i++) points.push([-26_000 + 82_000 * random(), -31_000 + 82_000 * random(), 13_000 * random()]);
  return points;
}

async function createRenderer(forceWebGL: boolean, reversedDepthBuffer = false) {
  const renderer = new WebGPURenderer({ forceWebGL, reversedDepthBuffer });
  await renderer.init();
  return { renderer, backend: 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl' };
}

/** Calculates `value` on the GPU, one pixel for each point. Points are [x, y, z, 0] in the axes of the scene. */
function createProbe(renderer: WebGPURenderer, value: (position: Node<'vec3'>) => Node<'vec4'>) {
  const points = new DataTexture(new Float32Array(4 * width * width), width, width, RGBAFormat, FloatType);
  const target = new RenderTarget(width, width, {
    type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false,
  });
  const material = new NodeMaterial();
  material.fragmentNode = value(vec4(textureLoad(points, ivec2(screenCoordinate.floor()))).xyz);
  const quad = new QuadMesh(material);
  return {
    async read(values: Float32Array<ArrayBuffer>): Promise<Float32Array> {
      points.image.data = values;
      points.needsUpdate = true;
      renderer.setRenderTarget(target);
      quad.render(renderer);
      renderer.setRenderTarget(null);
      const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, width) as Float32Array;
      if ('isWebGPUBackend' in renderer.backend) return pixels;
      // WebGL reads the rows from the bottom up, while `screenCoordinate` counts them from the top.
      const rows = Array.from({ length: width }, (_, row) => [...pixels.subarray(4 * width * row, 4 * width * (row + 1))]);
      return Float32Array.from(rows.toReversed().flat());
    },
  };
}

/** Compares the CPU and the GPU at the same points. */
export async function compare(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const nodes = createStormNodes();
  const wind = createProbe(renderer, (position) => vec4(nodes.windAt(position), nodes.pressureDeficitAt(position)));
  const rain = createProbe(renderer, (position) => vec4(nodes.precipAt(position), float(0), float(1)));
  const results: CaseResult[] = [];

  let maps: CaseMaps | null = null;
  const mapShare = 0.3;
  for (const test of cases()) {
    const { name, run, state, origin } = test;
    // The same storm with another tornado has the same rain.
    if (!maps || maps.run !== run || maps.mesoV !== state.mesoV || maps.rfd !== state.rfd) {
      const sounding = generateSounding({ qv0: 0.014, hodograph: hodographs[name.split(',')[0] as keyof typeof hodographs] });
      const field = createPrecipitationField(sounding, run.indices, run.wind, run.seed, run.wrapped);
      const bands = bandsAt(run.wrapped, state);
      // Two maps of different strength, as between two minutes.
      const before = finishMap(startMap(field, state));
      const after = finishMap(startMap(field, { ...state, mesoV: state.mesoV * 0.8, rfd: 1 - state.rfd }));
      const read = (kind: 'rain' | 'hail', p: Vec3) => (readMap(before[kind], p) * (1 - mapShare) + readMap(after[kind], p) * mapShare)
        * (kind === 'rain' ? bandFactor(bands, p[0], p[1]) : 1);
      maps = { run, mesoV: state.mesoV, rfd: state.rfd, pair: { minute: 0, data: packMaps(before, after) }, read };
    }
    nodes.update({ run, state, maps: maps.pair, mapShare }, origin);

    const frame = windFrame(run.wind, state);
    const offsets = pointsFor(test);
    if (offsets.length > width * width) throw new Error(`${offsets.length} points are too many.`);
    const input = new Float32Array(4 * width * width);
    for (const [i, [x, y, up]] of offsets.entries()) {
      input.set([state.pos[0] - origin[0] + x, up, -(state.pos[1] - origin[1] + y)], 4 * i);
    }
    const [windPixels, rainPixels] = [await wind.read(input), await rain.read(input)];

    const none: Worst = { used: -1, difference: NaN, cpu: [], gpu: [], place: [NaN, NaN, NaN] };
    const worst: Record<Quantity, Worst> = { wind: none, pressure: none, rain: none, hail: none };
    const highest: Record<Quantity, number> = { wind: 0, pressure: 0, rain: 0, hail: 0 };
    const out = new Float64Array(3);
    for (const i of offsets.keys()) {
      // The place as the GPU got it, rounded to 32 bits, so that both calculate at the same point.
      const [x = NaN, up = NaN, z = NaN] = input.subarray(4 * i);
      const p: Vec3 = [x + origin[0], origin[1] - z, up];
      const place: Vec3 = [p[0] - state.pos[0], p[1] - state.pos[1], up];
      windAt(frame, p, out);
      const [u = NaN, w = NaN, minusV = NaN, deficit = NaN] = windPixels.subarray(4 * i);
      const [mm = NaN, size = NaN] = rainPixels.subarray(4 * i);
      const note = (quantity: Quantity, cpu: number[], gpu: number[]) => {
        const { fixed, share }: Tolerance = tolerances[quantity];
        const difference = Math.hypot(...cpu.map((value, j) => value - (gpu[j] ?? NaN)));
        const share01 = difference / (fixed + share * Math.hypot(...cpu));
        const used = Number.isNaN(share01) ? Infinity : share01;
        highest[quantity] = Math.max(highest[quantity], Math.hypot(...cpu));
        if (used > worst[quantity].used) worst[quantity] = { used, difference, cpu, gpu, place };
      };
      note('wind', [...out], [u, -minusV, w]);
      note('pressure', [pressureDeficitAt(frame, p)], [deficit]);
      note('rain', [maps.read('rain', place)], [mm]);
      note('hail', [maps.read('hail', place)], [size]);
    }
    results.push({ name, points: offsets.length, worst, highest });
  }
  return { backend, adapter: describeAdapter(renderer), results };
}

/** Places relative to the ground: all over the cloud, around the mesocyclone, and in the thin edge, where an error shows most. */
function cloudPlaces(frame: CloudFrame): Vec3[] {
  const random = createRandom(8, streams.cloud);
  const { from, to } = cloudBox(frame);
  const [east, north] = frame.pos;
  const anywhere = (): Vec3 => [0, 1, 2].map((i) => {
    const [low = NaN, high = NaN] = [from[i], to[i]];
    return low - 1000 + (high - low + 2000) * random();
  }) as unknown as Vec3;
  const near = (): Vec3 => [east - 7000 + 14_000 * random(), north - 7000 + 14_000 * random(), 4000 * random()];
  const isEdge = (place: Vec3) => {
    const density = cloudAt(frame, place);
    return density > 0.02 && density < 0.98;
  };
  const places = [...Array.from({ length: 1200 }, anywhere), ...Array.from({ length: 800 }, near)];
  for (let i = 0; i < 40_000 && places.length < width * width; i++) {
    const place = i % 2 ? near() : anywhere();
    if (isEdge(place)) places.push(place);
  }
  return places;
}

/** The difference as a share of what is allowed. */
function shareOfAllowed({ fixed, share }: Tolerance, cpu: number, gpu: number): number {
  const result = Math.abs(cpu - gpu) / (fixed + share * Math.abs(cpu));
  return Number.isNaN(result) ? Infinity : result;
}

/** Compares the cloud on the CPU and on the GPU at the same points. */
export async function compareCloud(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const nodes = createCloudNodes();
  const probe = createProbe(renderer, Fn(([position]: [Node<'vec3'>]) => {
    const shape = nodes.shapeAt(nodes.placeOf(position).toVar());
    return vec4(nodes.densityAt(position), shape.distance, shape.clear, shape.lumps);
  }));
  const results = [];
  const shape = new Float64Array(7);
  for (const { name, run, state, origin } of cases()) {
    if (['narrow', 'wide', 'wrapped in rain'].some((end) => name.endsWith(end))) continue; // the same cloud
    nodes.update(run.cloud, state, origin);
    const frame = cloudFrame(run.cloud, state);
    const places = cloudPlaces(frame);
    const input = new Float32Array(4 * width * width);
    for (const [i, [east, north, up]] of places.entries()) input.set([east - origin[0], up, origin[1] - north], 4 * i);
    const pixels = await probe.read(input);
    const worst = { density: 0, distance: 0 };   // shares of what is allowed
    let largest = 0;
    let inEdge = 0;
    let sum = 0;
    for (const i of places.keys()) {
      const [x = NaN, up = NaN, z = NaN] = input.subarray(4 * i);
      const p: Vec3 = [x + origin[0], origin[1] - z, up];
      const [density = NaN, distance = NaN, clear = NaN, lumps = NaN] = pixels.subarray(4 * i);
      const expected = cloudAt(frame, p);
      cloudShapeAt(frame, ...p, shape);
      const difference = Math.abs(density - expected);
      largest = Math.max(largest, difference);
      sum += difference;
      if (expected > 0.02 && expected < 0.98) inEdge++;
      worst.density = Math.max(worst.density, shareOfAllowed(tolerances.cloud, expected, density));
      worst.distance = Math.max(worst.distance,
        shareOfAllowed(tolerances.cloudDistance, shape[cloudShape.distance] ?? NaN, distance),
        shareOfAllowed(tolerances.cloudDistance, cloudDistanceAt(frame, ...p), clear),
        shareOfAllowed(tolerances.cloudDistance, shape[cloudShape.lumps] ?? NaN, lumps));
    }
    results.push({ name, points: places.length, inEdge, worst, largest, mean: sum / places.length });
  }
  return { backend, adapter: describeAdapter(renderer), results };
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Compares what the rain lets through along rays with a sum over the map of the radar in short steps, without the shafts and
 * with them. The rays start at places from 1 to 40 km away from the storm and in the middle of the rain.
 */
export async function compareRain(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const { sky } = createCloudScene(renderer);
  const storm = createStormNodes();
  const cloud = new Cloud(sky, { storm, lightning: new LightningLight() });
  const { rain } = cloud;
  if (!rain) throw new Error('There is no rain.');
  rain.snowShare.value = 0; // it is only drawn, the map does not have it
  const eye = uniform(new Vector3());
  const probe = createProbe(renderer, Fn(([direction]: [Node<'vec3'>]) => {
    const last = direction.z.lessThan(-1e-5).select(eye.z.negate().div(direction.z.min(-1e-5)), 2e5).min(2e5);
    const random = screenCoordinate.x.mul(0.618034).add(screenCoordinate.y.mul(0.754878)).fract();
    return vec4(rain.throughAlong({ eye: vec3(eye), direction: direction.toVar(), last: last.toVar(), random }), 0, 0, 1);
  }));

  const run = createStormRun(moderateSounding, dayIndices(moderateSounding), 1);
  const field = createPrecipitationField(moderateSounding, run.indices, run.wind, 1);
  const random = createRandom(10, streams.cloud);
  const eyes: Vec3[] = [[10_600, -10_600, 2], [-9000, -9000, 2], [28_000, -28_000, 2], [-1000, 11_000, 2], [-3000, -7000, 2], [5000, 5000, 1500]];
  const mapShare = 0.3;
  const results = [];
  for (const time of [300, 1230]) {
    const { state } = momentAt(run, time);
    const before = finishMap(startMap(field, state));
    const after = finishMap(startMap(field, { ...state, mesoV: state.mesoV * 0.9 }));
    const moment: StormMoment = { run, state, maps: { minute: 0, data: packMaps(before, after) }, mapShare } as StormMoment;
    const read = (kind: 'rain' | 'hail', p: Vec3) => readMap(before[kind], p) * (1 - mapShare) + readMap(after[kind], p) * mapShare;
    storm.update(moment, state.pos);
    cloud.show(moment, state.pos);
    rain.veil.value = 1; // the picture shows less rain than the map, on purpose
    for (const from of eyes) {
      const directions = Array.from({ length: 400 }, (): Vec3 => {
        // Half of the rays go to a place in the storm, so that there are enough that meet rain.
        const azimuth = 2 * Math.PI * random();
        const elevation = random() < 0.5 ? 0.3 * random() : -0.02 + 1.2 * random() ** 2;
        return [Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)];
      });
      const input = new Float32Array(4 * width * width);
      for (const [i, direction] of directions.entries()) input.set(direction, 4 * i);
      eye.value.set(...from);
      rain.shaftShare.value = 0;
      const smooth = await probe.read(input);
      rain.shaftShare.value = 1;
      const withShafts = await probe.read(input);
      for (const [i, [x, y, z]] of directions.entries()) {
        const last = z < 0 ? -from[2] / z : 80_000;
        const step = 25; // m
        let thickness = 0;
        for (let t = step / 2; t < last && from[2] + z * t < 13_000; t += step) {
          const place: Vec3 = [from[0] + x * t, from[1] + y * t, from[2] + z * t];
          thickness += rainExtinction(read('rain', place), read('hail', place)) * step;
        }
        results.push({ time, from, thickness, gpu: smooth[4 * i] ?? NaN, shafts: withShafts[4 * i] ?? NaN });
      }
    }
  }
  const differences = results.map(({ thickness, gpu }) => Math.abs(Math.exp(-thickness) - gpu));
  const between = results.filter(({ thickness }) => thickness > 0.2 && thickness < 4);
  const dry = results.filter(({ thickness }) => thickness < rainAlongRays.dry);
  return {
    backend, rays: results.length, between: between.length, dry: dry.length,
    opaque: results.filter(({ thickness }) => thickness > 6).length,
    mean: mean(differences),
    p95: differences.toSorted((a, b) => a - b)[Math.floor(differences.length * 0.95)] ?? NaN,
    largest: Math.max(...differences),
    thickness: mean(between.map(({ thickness, gpu }) => Math.abs(-Math.log(gpu) - thickness) / thickness)),
    hiddenDry: Math.max(...dry.flatMap(({ gpu, shafts }) => [1 - gpu, 1 - shafts])),
    leastOpaque: Math.max(...results.filter(({ thickness }) => thickness > 8).map(({ gpu }) => gpu)),
    withShafts: Math.abs(mean(between.map(({ shafts, thickness }) => shafts - Math.exp(-thickness)))),
    // The shafts have changed something.
    byShafts: mean(between.map(({ shafts, gpu }) => Math.abs(shafts - gpu))),
  };
}

const halfHidden = (at: Node<'float'>) => ({ gathered: vec3(0).toVar(), through: float(0.5).toVar(), seenAt: at.mul(0.5).toVar() });

/**
 * Compares the rain in front of the tornado and of the cloud with a sum over the map of the radar, for a tornado before the
 * cloud and behind it. Both let half of the light pass, at two distances that no step of the rain knows.
 */
export async function compareRainBetween(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const { sky } = createCloudScene(renderer);
  const storm = createStormNodes();
  const cloud = new Cloud(sky, { storm, lightning: new LightningLight() });
  const { rain } = cloud;
  if (!rain) throw new Error('There is no rain.');
  rain.snowShare.value = 0; // it is only drawn, the map does not have it
  const [near, far] = [3300, 7100]; // m
  const [eye, isFirst] = [uniform(new Vector3()), uniform(1)];
  const probe = createProbe(renderer, Fn(([direction]: [Node<'vec3'>]) => {
    const last = direction.z.lessThan(-1e-5).select(eye.z.negate().div(direction.z.min(-1e-5)), 2e5).min(2e5);
    const random = screenCoordinate.x.mul(0.618034).add(screenCoordinate.y.mul(0.754878)).fract();
    const vortexFirst = isFirst.greaterThan(0).toVar();
    const between = rain.between(
      halfHidden(vortexFirst.select(float(far), near)), halfHidden(vortexFirst.select(float(near), far)), vortexFirst,
      { eye: vec3(eye), direction: direction.toVar(), last: last.toVar(), random }, vec2(0.1),
    );
    return vec4(between.beforeVortex, between.beforeCloud, between.passed, 1);
  }));
  const run = createStormRun(moderateSounding, dayIndices(moderateSounding), 1);
  const field = createPrecipitationField(moderateSounding, run.indices, run.wind, 1);
  const { state } = momentAt(run, 1230);
  const map = finishMap(startMap(field, state));
  const moment = { run, state, maps: { minute: 0, data: packMaps(map, map) }, mapShare: 0 } as StormMoment;
  storm.update(moment, state.pos);
  cloud.show(moment, state.pos);
  rain.shaftShare.value = 0;
  rain.veil.value = 1; // the picture shows less rain than the map, on purpose
  const random = createRandom(11, streams.cloud);
  const results = [];
  for (const first of [1, 0]) {
    isFirst.value = first;
    const errors: number[] = [];
    let between = 0; // rays with rain between the two
    for (const from of [[-1000, 11_000, 2], [-3000, -7000, 2], [3000, 3000, 2], [-5000, 4000, 2]] satisfies Vec3[]) {
      const directions = Array.from({ length: 400 }, (): Vec3 => {
        const [azimuth, elevation] = [2 * Math.PI * random(), 0.25 * random() ** 2];
        return [Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)];
      });
      const input = new Float32Array(4 * width * width);
      for (const [i, direction] of directions.entries()) input.set(direction, 4 * i);
      eye.value.set(...from);
      const pixels = await probe.read(input);
      for (const [i, [x, y, z]] of directions.entries()) {
        const step = 25; // m
        const thickness = [0, 0];
        for (let t = step / 2; t < far; t += step) {
          const place: Vec3 = [from[0] + x * t, from[1] + y * t, from[2] + z * t];
          const more = rainExtinction(readMap(map.rain, place), readMap(map.hail, place)) * step;
          if (t < near) thickness[0] = (thickness[0] ?? NaN) + more;
          thickness[1] = (thickness[1] ?? NaN) + more;
        }
        const [toNear = NaN, toFar = NaN] = thickness.map((sum) => Math.exp(-sum));
        const [beforeVortex = NaN, beforeCloud = NaN] = pixels.subarray(4 * i);
        const [atNear, atFar] = first ? [beforeVortex, beforeCloud] : [beforeCloud, beforeVortex];
        errors.push(Math.abs(atNear - toNear), Math.abs(atFar - toFar));
        if (toNear - toFar > 0.1) between++;
      }
    }
    results.push({ first, between, mean: mean(errors), p95: errors.toSorted((a, b) => a - b)[Math.floor(errors.length * 0.95)] ?? NaN });
  }
  return { backend, results };
}

/** Places relative to the ground: around the axis of the tornado, near the surface of the funnel, and in the dust. */
function funnelPlaces(frame: FunnelFrame): Vec3[] {
  const random = createRandom(10, streams.cloud);
  const { foot, top, bend, base, ceiling, dust, reach } = frame;
  const near = (r: number, z: number): Vec3 => {
    const angle = 2 * Math.PI * random();
    return [
      foot[0] + axisAt(z, base, top[0], bend[0]) + r * Math.cos(angle), foot[1] + axisAt(z, base, top[1], bend[1]) + r * Math.sin(angle), z,
    ];
  };
  const places: Vec3[] = [];
  for (let i = 0; i < 1500; i++) places.push(near(reach * random() ** 2, ceiling * random()));
  for (let i = 0; i < 1000; i++) places.push(near(dust.reach * random(), dust.top * random() ** 2));
  for (let i = 0; i < 40_000 && places.length < width * width; i++) {
    const place = near(reach * random() ** 2, ceiling * random());
    if (Math.abs(funnelDepthAt(frame, place)) < 20) places.push(place);
  }
  return places;
}

/** Every moment with a funnel: those of `cases`, and the middle of the rope stage, when the vortex leans and bends most. */
function* funnelCases(): Generator<Case, void> {
  for (const test of cases()) {
    if (!test.state.tornado || test.run.wrapped) continue; // rain does not change the shape
    yield test;
    const { tornado } = test.state;
    if (test.name.endsWith('narrow')) {
      yield { ...test, name: `${test.name}, rope`, state: { ...test.state, tornado: { ...tornado, vm: 45, rm: 30, topOffset: ropeTop } } };
    }
  }
}
const ropeTop: Vec2 = [700, 500]; // m

/** Compares the funnel and the dust on the CPU and on the GPU at the same points. */
export async function compareFunnel(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const nodes = createCloudNodes();
  const funnel = createFunnelNodes(nodes);
  const probe = createProbe(renderer, Fn(([position]: [Node<'vec3'>]) => funnel.probe(nodes.placeOf(position).toVar())));
  const swirls = createProbe(renderer, Fn(([position]: [Node<'vec3'>]) => funnel.probeSwirl(nodes.placeOf(position).toVar())));
  const results = [];
  for (const { name, run, state, origin } of funnelCases()) {
    const cloud = nodes.update(run.cloud, state, origin);
    const frame = funnelFrame(cloud, windFrame(run.wind, state), state);
    if (!frame) continue;
    funnel.update({ run, state, maps: { minute: 0, data: new Uint16Array() }, mapShare: 0 }, cloud);
    const input = new Float32Array(4 * width * width);
    const places = funnelPlaces(frame);
    for (const [i, [x, y, up]] of places.entries()) input.set([cloud.pos[0] + x - origin[0], up, origin[1] - cloud.pos[1] - y], 4 * i);
    const pixels = await probe.read(input);
    const details = await swirls.read(input);
    const swirlErrors: number[] = [];
    const worst = { depth: 0, radius: 0, dust: 0 };  // shares of what is allowed
    const met = { inside: 0, surface: 0, dust: 0, radius: 0 };
    for (const i of places.keys()) {
      const [x = NaN, up = NaN, z = NaN] = input.subarray(4 * i);
      const p: Vec3 = [x + origin[0] - cloud.pos[0], origin[1] - z - cloud.pos[1], up];
      const [depth = NaN, dust = NaN, , radius = NaN] = pixels.subarray(4 * i);
      const [atDepth, atDust] = [funnelDepthAt(frame, p), dustAt(frame, p)];
      // The nodes end it at the wall cloud, as the funnel does.
      const atRadius = Math.min(drawnRadius(up, frame), frame.reach);
      // At the axis the smallest error of the place turns the pattern.
      const beside = [0, 1].map((axis) => (p[axis] ?? NaN) - (frame.foot[axis] ?? NaN) - axisAt(up, frame.base, frame.top[axis] ?? NaN, frame.bend[axis as 0 | 1]));
      if (Math.hypot(...beside) > 10) {
        for (const [j, strands] of [swirl, dustConfig].entries()) {
          swirlErrors.push(Math.abs(swirlAt(frame, run.cloud.noise, p, strands) - (details[4 * i + j] ?? NaN)));
        }
      }
      if (atDepth > 0) met.inside++;
      if (Math.abs(atDepth) < 20) met.surface++;
      if (atDust > 0.1) met.dust++;
      worst.depth = Math.max(worst.depth, shareOfAllowed(tolerances.funnel, atDepth, depth));
      worst.dust = Math.max(worst.dust, shareOfAllowed(tolerances.dust, atDust, dust));
      if (up < frame.base - 1 && atRadius > frame.rm / 10) {
        met.radius++;
        worst.radius = Math.max(worst.radius, shareOfAllowed(tolerances.funnelRadius, atRadius, radius));
      }
    }
    swirlErrors.sort((a, b) => a - b);
    const swirlError = { p99: swirlErrors[Math.floor(swirlErrors.length * 0.99)] ?? NaN, count: swirlErrors.length };
    results.push({ name, points: places.length, met, worst, swirlError });
  }
  return { backend, adapter: describeAdapter(renderer), results };
}

/**
 * Follows level rays through the funnel as in a picture 1080 pixels high and compares its outline with `drawnRadius`, for a
 * thick funnel and for a thin rope that leans and bends. The dust is left out. `gaps` counts rays from above and below to the
 * axis that see through the funnel below the base, where a ray along the base needs the most steps.
 */
export async function drawFunnel(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const { sky, camera, cloud } = createCloudScene(renderer);
  renderer.setDrawingBufferSize(32, 18, 1);
  const moment = momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1230);
  const { tornado } = moment.state;
  if (!tornado) throw new Error('There is no tornado.');
  const [distance, view] = [uniform(0), uniform(new Vector2())];
  const perMeter = 2 * Math.tan(Math.PI / 6) / 540; // the distance between two rays for every m of the way
  // A point is: m beside the axis as seen from the eye, height, m, and the random number of the ray.
  const probe = createProbe(renderer, Fn(([point]: [Node<'vec3'>]) => {
    const across = vec2(view.y.negate(), view.x);
    const at = cloud.funnel.axis(point.y).add(across.mul(point.x));
    const eye = vec3(at.sub(view.mul(distance)), point.y).toVar();
    const direction = vec3(view, 0).toVar();
    const toSun = vec3(sky.toSun.x, sky.toSun.z.negate(), sky.toSun.y);
    const traced = cloud.funnel.trace(sky, cloud.light, null, { eye, direction, toSun, random: point.z, phases: vec2(0.1), spacing: float(perMeter) });
    return vec4(traced.through, traced.seenAt, 0, 1);
  }));
  // A point is: height of the eye, m, height at which the ray meets the axis, m, and the random number of the ray.
  const slanted = createProbe(renderer, Fn(([point]: [Node<'vec3'>]) => {
    const eye = vec3(cloud.funnel.axis(point.y).sub(view.mul(distance)), point.x).toVar();
    const direction = vec3(view.mul(distance), point.y.sub(point.x)).normalize().toVar();
    const toSun = vec3(sky.toSun.x, sky.toSun.z.negate(), sky.toSun.y);
    const traced = cloud.funnel.trace(sky, cloud.light, null, { eye, direction, toSun, random: point.z, phases: vec2(0.1), spacing: float(perMeter) });
    return vec4(traced.through, traced.seenAt, 0, 1);
  }));
  const eyes = [2, 300, 650, 900, 1500]; // m
  const gaps: { name: string; checked: number; seen: number }[] = [];
  const results = [];
  for (const [name, change] of Object.entries({
    funnel: { vm: 61, rm: 220 }, rope: { vm: 60, rm: 25, topOffset: ropeTop }, 'thin rope': { vm: 45, rm: 12, topOffset: ropeTop },
    'wide funnel': { vm: 61, rm: 700 },
    'thinnest rope': { vm: 60, rm: 7.5, topOffset: ropeTop },   // of a tornado with an `rm` of 30 m, the least there is
  })) {
    const state: StormState = { ...moment.state, tornado: { ...tornado, ...change } };
    cloud.show({ ...moment, state });
    const [east, north] = state.pos;
    camera.position.set(east, 2, -north);
    cloud.render(renderer, camera);
    const frame = cloud.funnel.shown;
    if (!frame) throw new Error('There is no funnel.');
    cloud.funnel.showOnlyColumn();
    const heights = Array.from({ length: 300 }, (_, i) => i * (frame.base - 120) / 300)
      .map((z) => ({ z, radius: drawnRadius(z, frame) })).filter(({ radius }) => radius >= 5);
    // The surface of a wide one has waves and other detail, so there only the gaps are looked for. From 1 km the eye would be in its top.
    const isWide = name === 'wide funnel';
    for (const km of isWide ? [3, 6, 15] : [1, 3, 6, 15]) {
      distance.value = km * 1000;
      for (const angle of [0, 1, 2]) {
        view.value.set(Math.cos(angle), Math.sin(angle));
        const input = new Float32Array(4 * width * width);
        // Half of the width of the edge, m, which is wider at the ground.
        const edges = heights.map(({ z, radius }) => {
          const [low, high] = funnelConfig.edge;
          const { by, heights: [ground, clear] } = funnelConfig.blurs;
          return Math.min(Math.max(radius * funnelConfig.edgeShare, low), high) / 2 * (1 + by * (1 - ease((z - ground) / (clear - ground))));
        });
        const margins = heights.map(({ radius }, i) =>
          drawnFunnel.margin.fixed + radius * (drawnFunnel.margin.share + funnelConfig.detail) + (edges[i] ?? NaN) + perMeter * km * 1000);
        for (const [i, { z, radius }] of heights.entries()) {
          const margin = margins[i] ?? NaN;
          // Outward the edge is in places softer, and so wider, than its mean.
          const outer = radius + margin + (edges[i] ?? NaN) * (funnelConfig.softness[1] - 1);
          for (const [j, x] of [0, radius - margin, margin - radius, outer, -outer].entries()) {
            input.set([x, z, (i * 0.618) % 1, 0], 4 * (5 * i + j));
          }
        }
        const pixels = await probe.read(input);
        let [inside, outside, checked] = [0, 0, 0]; // rays that see what they should not
        const faint = [Infinity, 0];
        for (const [i, { radius }] of heights.entries()) {
          const [middle = NaN, ...others] = [0, 1, 2, 3, 4].map((j) => pixels[4 * (5 * i + j)] ?? NaN);
          const [right = NaN, left = NaN, farRight = NaN, farLeft = NaN] = others;
          // A ray belongs to a strip as wide as the distance to the next one.
          const seen = Math.max(perMeter * km * 1000 * vortexRay.thinnest, radius);
          const expected = radius / seen * (1 - Math.exp(-2 * radius * cloudOptics.extinction));
          faint[0] = Math.min(faint[0] ?? NaN, (1 - middle) / expected);
          faint[1] = Math.max(faint[1] ?? NaN, (1 - middle) / expected);
          if (radius > 2 * (margins[i] ?? NaN)) {
            checked++;
            if (!(right < 0.5)) inside++;
            if (!(left < 0.5)) inside++;
          }
          if (!(farRight > 0.5)) outside++;
          if (!(farLeft > 0.5)) outside++;
        }
        const thick = heights.filter(({ radius }, i) => radius > 2 * (margins[i] ?? NaN)).slice(-100);
        if (thick.length > 50) {
          for (const [j, eye] of eyes.entries()) for (const [i, { z }] of thick.entries()) input.set([eye, z, (i * 0.618) % 1, 0], 4 * (j * 100 + i));
          const slantedPixels = await slanted.read(input);
          const seen = eyes.flatMap((_, j) => thick.filter(({ radius }, i) => {
            const expected = 1 - Math.exp(-2 * radius * cloudOptics.extinction);
            return !(1 - (slantedPixels[4 * (j * 100 + i)] ?? NaN) > drawnFunnel.faint[0] * expected);
          })).length;
          gaps.push({ name: `${name}, ${km} km, ${angle} rad`, checked: eyes.length * thick.length, seen });
        }
        if (!isWide) results.push({ name: `${name}, ${km} km, ${angle} rad`, heights: heights.length, checked, inside, outside, faint });
      }
    }
  }
  return { backend, results, gaps };
}

/** The generated day of the page at a time of its storm, s. The maps of the rain are not needed for the cloud. */
function momentAt(run: StormRun, time: number): StormMoment {
  const phases = createPhases(run.indices, 1);
  for (let i = 0; i < time * stepsPerSecond; i++) phases.step(1 / stepsPerSecond);
  return { run, state: phases.state(), maps: { minute: 0, data: new Uint16Array() }, mapShare: 0 } as unknown as StormMoment;
}

function createCloudScene(renderer: WebGPURenderer) {
  // The day for which the limits of these tests were chosen, not the day of the game.
  const sky = new Sky({ ...startTime, year: 2016, month: 5, day: 24 });
  sky.update(renderer, 2);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 300_000);
  const cloud = new Cloud(sky);
  return { sky, camera, cloud };
}

/**
 * Compares the shadow of the cloud on the ground with a sum of `cloudAt` in short steps toward the sun. Differences of the
 * share of the sunlight that is left, 0..1.
 */
export async function compareCloudShadow(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const { sky, camera, cloud } = createCloudScene(renderer);
  cloud.cumulus.amount.value = 0; // `cloudAt` knows only the storm, and the small clouds throw shadows of their own
  renderer.setDrawingBufferSize(32, 18, 1);
  const moment = momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1230);
  const [east, north] = moment.state.pos;
  cloud.show(moment);
  camera.position.set(east, 2, -north);
  cloud.render(renderer, camera);
  const probe = createProbe(renderer, (offset) => {
    const { sun, sky: open } = cloud.shares(offset);
    return vec4(sun, open, 0, 1);
  });
  const random = createRandom(9, streams.cloud);
  const input = new Float32Array(4 * width * width);
  const offsets = Array.from({ length: 500 }, (): Vec2 => [-35_000 + 70_000 * random(), -35_000 + 70_000 * random()]);
  for (const [i, [x, y]] of offsets.entries()) input.set([x, -2, -y], 4 * i);
  const pixels = await probe.read(input);
  const frame = cloudFrame(moment.run.cloud, moment.state);
  const { azimuth, apparentElevation: elevation } = sky.sun;
  const toSun: Vec3 = [Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)];
  const step = 50; // m
  const differences = offsets.map(([x, y], i) => {
    let thickness = 0;
    for (let t = step / 2; t * toSun[2] < 16_000; t += step) {
      thickness += cloudAt(frame, [east + x + toSun[0] * t, north + y + toSun[1] * t, toSun[2] * t]) * step * cloudOptics.extinction;
    }
    const expected = 1 / (1 + thickness * (1 - cloudOptics.asymmetry) / 2);
    return { expected, difference: Math.abs(expected - (pixels[4 * i] ?? NaN)), open: pixels[4 * i + 1] ?? NaN };
  });
  const sorted = differences.map(({ difference }) => difference).toSorted((a, b) => a - b);
  return {
    backend,
    mean: sorted.reduce((sum, value) => sum + value) / sorted.length,
    p90: sorted[Math.floor(sorted.length * 0.9)] ?? NaN,
    dark: differences.filter(({ expected }) => expected < 0.1).length,
    sunny: differences.filter(({ expected }) => expected === 1).length,
    leastSky: Math.min(...differences.map(({ open }) => open)),
  };
}

const difference = (a: number[], b: number[]) => a.map((value, i) => Math.abs(value - (b[i] ?? NaN)));
const mostDifference = (a: number[], b: number[]) => difference(a, b).reduce((most, value) => Math.max(most, value), 0);

/**
 * Draws the cloud at one moment, jumps to another and compares the first picture after the jump with the first picture of a
 * cloud that has never drawn anything else. Differences are for the light in kcd/m² and for what passes, 0..1.
 */
export async function jumpWithCloud(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const [w, h] = [160, 90];
  renderer.setDrawingBufferSize(w, h, 1);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const run = createStormRun(moderateSounding, dayIndices(moderateSounding), 1);
  const [before, after] = [momentAt(run, 1230), momentAt(run, 300)];
  const first = createCloudScene(renderer);
  const second = createCloudScene(renderer);
  const draw = async ({ cloud, camera }: typeof first, moment: StormMoment) => {
    placeCamera(camera, { position: [22_000, -4000, 2], heading: -Math.PI / 4, pitch: 0.3 });
    cloud.show(moment);
    cloud.render(renderer, camera);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(cloud.object, camera);
    renderer.setRenderTarget(null);
    return [...await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array];
  };
  let old: number[] = [];
  for (let i = 0; i < 6; i++) old = await draw(first, before); // oxlint-disable-line no-await-in-loop
  const jumped = await draw(first, after);
  const fresh = await draw(second, after);
  return {
    backend,
    toOld: difference(jumped, old).reduce((sum, value) => sum + value) / jumped.length,
    toFresh: difference(jumped, fresh).reduce((most, value) => Math.max(most, value), 0),
    covered: fresh.filter((value, i) => i % 4 === 3 && value > 0.5).length / (w * h),
  };
}

const evening = (minute: number, seconds = 0) => ({ ...startTime, hour: 20 + minute / 60 + seconds / 3600 });

/**
 * Draws the cloud at sunset for 40 frames, once with the time of day standing and once with a clock that runs at its real speed and ends at the same time.
 * Mean differences to the first picture: of the running clock, and of a single frame, which is what a picture looks like that begins anew each time. And
 * the largest difference of the first frame after a jump of the clock from the first one of a new cloud.
 */
export async function runClock(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const [w, h, frames] = [160, 90, 40];
  renderer.setDrawingBufferSize(w, h, 1);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const moment = momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1410);
  const draw = async ({ sky, cloud, camera }: ReturnType<typeof createCloudScene>, times: ReturnType<typeof evening>[]) => {
    placeCamera(camera, { position: [22_000, -4000, 2], heading: -Math.PI / 4, pitch: 0.3 });
    for (const time of times) {
      sky.setTime(time);
      sky.update(renderer, 2);
      cloud.show(moment); // it reads the direction of the sun
      cloud.render(renderer, camera);
    }
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(cloud.object, camera);
    renderer.setRenderTarget(null);
    return [...await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array];
  };
  const scene = (minute: number, seconds = 0) => {
    const made = createCloudScene(renderer);
    made.sky.setTime(evening(minute, seconds));
    return made;
  };
  const clock = Array.from({ length: frames }, (_, i) => evening(32, (i + 1 - frames) / 60));
  const standing = await draw(scene(32), clock.map(() => evening(32)));
  const once = await draw(scene(32), [evening(32)]);
  const running = scene(32, (1 - frames) / 60);
  const run = await draw(running, clock);
  const jumped = await draw(running, [evening(42)]);
  const fresh = await draw(scene(42), [evening(42)]);
  const toStanding = (picture: number[]) => difference(picture, standing).reduce((sum, value) => sum + value, 0) / standing.length;
  return { backend, running: toStanding(run), once: toStanding(once), toFresh: mostDifference(jumped, fresh), jump: toStanding(jumped) };
}

/**
 * Which rays are due in two frames in a row, one value for each of 3 x 2 tiles: the share of its rays. All are 20 km long, but one ray of the second tile
 * ends after 5 km, and something busy is in the third one.
 */
export async function chooseCalmTiles(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const { tile } = cloudDrawing.calm;
  const [w, h] = [3 * tile, 2 * tile];
  const distances = new Float32Array(w * h * 4).fill(20); // km
  distances[(5 * w + tile + 7) * 4] = 5;
  const map = new DataTexture(distances, w, h, RGBAFormat, FloatType);
  map.needsUpdate = true;
  const size = new Vector2(w, h);
  const calm = new CalmTiles(map, uniform(size), (from, to) => from.x.lessThan(0.9).and(to.x.greaterThan(0.8)).and(from.y.lessThan(0.2)));
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => vec4(calm.hasRay(screenCoordinate.xy.floor()).select(float(1), 0), 0, 0, 1))();
  const quad = new QuadMesh(material);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const frames: number[][] = [];
  for (const count of [0, 1]) {
    calm.render(renderer, count, size);
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.setRenderTarget(null);
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array; // oxlint-disable-line no-await-in-loop
    const shares = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      const row = Math.floor(i / w);
      const at = Math.floor((forceWebGL ? h - 1 - row : row) / tile) * 3 /* WebGL reads the lowest row first */ + Math.floor(i % w / tile);
      shares[at] = (shares[at] ?? 0) + (pixels[i * 4] ?? NaN) / tile ** 2;
    }
    frames.push(shares);
  }
  return { backend, frames };
}

/** Draws the storm from 24 km as long as the pictures need to settle, with all rays and with fewer in calm tiles. The mean difference. */
export async function drawWithCalmTiles(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const [w, h] = [192, 108];
  renderer.setDrawingBufferSize(w, h, 1);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const moment = momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1410);
  const pictures: number[][] = [];
  let left = 0;
  for (const hasCalmTiles of [false, true]) {
    const { cloud, camera } = createCloudScene(renderer);
    cloud.hasCalmTiles = hasCalmTiles;
    placeCamera(camera, { position: [22_000, -4000, 2], heading: -Math.PI / 4, pitch: 0.7 }); // no ground, which would be near in every one of the few tiles
    cloud.show(moment);
    for (let i = 0; i < cloudDrawing.calm.rest + 18; i++) {
      cloud.render(renderer, camera);
      if (cloud.isSavingRays) left++;
    }
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(cloud.object, camera);
    renderer.setRenderTarget(null);
    pictures.push([...await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array]); // oxlint-disable-line no-await-in-loop
  }
  const [all = [], fewer = []] = pictures;
  const differences = difference(all, fewer);
  return { backend, left, mean: differences.reduce((sum, value) => sum + value, 0) / differences.length, brightest: all.reduce((most, value) => Math.max(most, value), 0) };
}

/**
 * The light of the cloud when its cells were drawn without the rays through the tornado, in the first frame, and after all of them were drawn twice more
 * with these rays in the same pass. The largest difference of its four values at places all over the storm, 0..1, and of what the tornado lets through.
 */
export async function drawLightBesideTornado(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const [w, h] = [192, 108];
  renderer.setDrawingBufferSize(w, h, 1);
  const { cloud, camera } = createCloudScene(renderer);
  const moment = momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1230);
  const { tornado } = moment.state;
  if (!tornado) throw new Error('There is no tornado.');
  const goTo = (away: number) => placeCamera(camera, { position: [tornado.pos[0] - away, tornado.pos[1], 2], heading: Math.PI / 2, pitch: 0.1 });
  goTo(3000);
  cloud.show(moment);
  const probe = createProbe(renderer, Fn(([place]: [Node<'vec3'>]) => {
    const { sunThickness, sky, ground, side } = cloud.light.sample(place);
    return vec4(passing(sunThickness), sky, ground, side);
  }));
  const random = createRandom(11, streams.cloud);
  const input = new Float32Array(4 * width * width);
  for (let i = 0; i < width * width; i++) input.set([-30_000 + 90_000 * random(), -35_000 + 70_000 * random(), 14_000 * random()], 4 * i);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const hiding = new NodeMaterial();
  hiding.fragmentNode = Fn(() => vec4(cloud.throughTornado(float(1e6))))();
  const quad = new QuadMesh(hiding);
  const look = async () => {
    const light = [...await probe.read(input)];
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.setRenderTarget(null);
    const through = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array;
    return { light, through: [...through] };
  };
  cloud.render(renderer, camera);
  const alone = await look();
  for (let i = 0; i < 2 * cloudLight.parts; i++) cloud.render(renderer, camera);
  // After a jump of the camera the order of the rays begins anew, so they are those of the first frame, but the light is not drawn anew.
  for (const away of [30_000, 3000]) {
    goTo(away);
    cloud.render(renderer, camera);
  }
  const together = await look();
  return {
    backend, hidden: alone.through.filter((value) => value < 0.5).length / alone.through.length,
    dark: alone.light.filter((value) => value < 0.3).length / alone.light.length,
    bright: alone.light.filter((value) => value > 0.7).length / alone.light.length,
    light: mostDifference(alone.light, together.light), tornado: mostDifference(alone.through, together.through),
  };
}

/**
 * Looks at the horizon over a level ground in several frames, each with other pixels for the rays. Counts the pixels where the
 * ground hides the layer of the cloud, which also has the shadow in the air before the ground.
 */
export async function hideCloudBehindGround(forceWebGL: boolean, height: number) {
  const { renderer, backend } = await createRenderer(forceWebGL, true); // as in the game
  const [w, h] = [320, 180];
  renderer.setDrawingBufferSize(w, h, 1);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const { cloud, camera } = createCloudScene(renderer);
  cloud.show(momentAt(createStormRun(moderateSounding, dayIndices(moderateSounding), 1), 1230));
  placeCamera(camera, { position: [17_500, 1500, height], heading: -Math.PI / 4, pitch: 0 });
  const material = new NodeMaterial();
  material.fragmentNode = vec4(0);
  const ground = new Mesh(createDisc(land.radius), material);
  ground.position.set(camera.position.x, 0, camera.position.z);
  const scene = new Scene();
  scene.add(ground, cloud.object);
  const draw = async (withGround: boolean) => {
    ground.visible = withGround;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    return [...await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array];
  };
  const hidden: number[] = [];
  let covered = 0;
  for (let i = 0; i < 8; i++) {
    cloud.render(renderer, camera);
    /* oxlint-disable no-await-in-loop */
    const [free, over] = [await draw(false), await draw(true)];
    /* oxlint-enable no-await-in-loop */
    hidden.push(free.filter((value, at) => Math.abs(value - (over[at] ?? NaN)) > 1e-4).length);
    covered = free.filter((value) => Math.abs(value) > 1e-3).length / free.length;
  }
  return { backend, hidden, covered };
}

/** Places to look from: east and north of the mesocyclone, height, m, heading and pitch, degrees. */
const cloudViews = {
  'field, 15 km': [10_600, -10_600, 2, 315, 16],
  'field, 6 km': [4240, -4240, 2, 315, 16],
  'edge of the base': [2000, -2800, 2, 330, 30],
  'southwest, 300 m up': [-12_000, -12_000, 300, 45, 16],
  'above': [18_000, -26_800, 14_000, 330, -15],
} as const;

/**
 * Looks for places where the picture shows the sky through a thick cloud. In the first picture after a jump a pixel comes from
 * the 3x3 rays around it, so only pixels are taken around which `cloudAt` lets nothing pass as far as these rays reach.
 *
 * The rim of the sheet over the rain dissolves in the picture on purpose, and `cloudAt` does not know that. Here it stays whole, so that every hole is a
 * ray that did not reach the end of the cloud. Each test has a page of its own, so no other one gets this rim.
 */
export async function seeThroughCloud(forceWebGL: boolean, day: keyof typeof hodographs, seed: number) {
  Object.assign(forwardFlank.sheetRim, { fades: 1e9 });
  const { renderer, backend } = await createRenderer(forceWebGL);
  const [w, h] = [160, 90];
  renderer.setDrawingBufferSize(w, h, 1);
  const target = new RenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const { cloud, camera } = createCloudScene(renderer);
  const sounding = generateSounding({ qv0: 0.014, hodograph: hodographs[day] });
  const run = createStormRun(sounding, dayIndices(sounding), seed);
  const step = 50; // m
  const reach = [-3, -2, -1, 0, 1, 2, 3]; // pixels
  const results: { name: string; thick: number; holes: number }[] = [];
  for (const time of [300, 640, 1230]) {
    const moment = momentAt(run, time);
    const { pos } = moment.state;
    const frame = cloudFrame(run.cloud, moment.state);
    cloud.show(moment);
    for (const [name, [x, y, height, heading, pitch]] of Object.entries(cloudViews)) {
      const eye: Vec3 = [pos[0] + x, pos[1] + y, height];
      placeCamera(camera, { position: eye, heading: heading * Math.PI / 180, pitch: pitch * Math.PI / 180 });
      cloud.render(renderer, camera);
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.render(cloud.object, camera);
      renderer.setRenderTarget(null);
      const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h) as Float32Array; // oxlint-disable-line no-await-in-loop

      const isThick = Array.from({ length: w * h }, (_, i) => {
        const point = new Vector3((i % w + 0.5) / w * 2 - 1, 1 - (Math.floor(i / w) + 0.5) / h * 2, 0.5);
        const [east, north, up] = fromScene(point.unproject(camera).sub(camera.position).normalize());
        let thickness = 0;
        for (let t = 0; t < 60_000 && thickness < 7;) {
          const p: Vec3 = [eye[0] + t * east, eye[1] + t * north, eye[2] + t * up];
          thickness += cloudAt(frame, p) * cloudOptics.extinction * step;
          t += Math.max(cloudDistanceAt(frame, ...p), step);
        }
        return thickness >= 7;
      });
      let [thick, holes] = [0, 0];
      for (let row = 3; row < h - 3; row++) {
        for (let column = 3; column < w - 3; column++) {
          const isInside = reach.every((down) => reach.every((right) => isThick[(row + down) * w + column + right]));
          if (!isInside) continue;
          thick++;
          const line = backend === 'webgl' ? h - 1 - row : row; // WebGL reads from below
          if ((pixels[4 * (line * w + column) + 3] ?? 0) < 0.9) holes++;
        }
      }
      results.push({ name: `${time} s, ${name}`, thick, holes });
    }
  }
  return { backend, results };
}

/** The wind and the rain at one point, calculated in a vertex shader and in a compute shader, next to those of the CPU. */
export async function compareStages(forceWebGL: boolean) {
  const { renderer } = await createRenderer(forceWebGL);
  const nodes = createStormNodes();
  const storm = createStorm(moderateSounding, 1);
  while (!storm.state().tornado || storm.state().phaseProgress < 0.5) storm.step(1 / stepsPerSecond);
  const state = storm.state();
  const run = createStormRun(moderateSounding, storm.indices, 1);
  const { minute, share, before, after } = storm.precipitation();
  nodes.update({ run, state, maps: { minute, data: packMaps(before, after) }, mapShare: share }, state.pos);
  const [x, y, up] = [-2000, 8800, 40];
  const place = new DataTexture(new Float32Array([x, up, -y, 0]), 1, 1, RGBAFormat, FloatType);
  place.needsUpdate = true;
  const value = (position: Node<'vec3'>) => vec4(nodes.windAt(position), nodes.precipAt(position).x);

  // The position comes from a texture, so that no compiler can calculate the result in advance.
  const probe = createProbe(renderer, () => varying(value(vec4(textureLoad(place, ivec2(0, 0))).xyz)));
  const inVertex = (await probe.read(new Float32Array(4 * width * width))).slice(0, 4);

  const results = instancedArray(1, 'vec4');
  const inCompute = Fn(() => { results.element(instanceIndex).assign(value(vec4(textureLoad(place, ivec2(0, 0))).xyz)); })().compute(1);
  await renderer.computeAsync(inCompute);
  const computed = new Float32Array(await renderer.getArrayBufferAsync(results.value)).slice(0, 4);

  const out = new Float64Array(3);
  const p: Vec3 = [state.pos[0] + x, state.pos[1] + y, up];
  storm.windAt(p, out);
  const [u = NaN, v = NaN, w = NaN] = out;
  return { cpu: [u, w, -v, storm.precipAt(p).rain], vertex: [...inVertex], compute: [...computed] };
}

/** Whether two states differ by no more than rounding. */
function isNear(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b;
  const others = Object.values(b);
  return Object.values(a).every((value, i) => isNear(value, others[i]));
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 300); });
const nextTask = () => new Promise<void>((resolve) => { setTimeout(resolve); });

function createClient(): StormClient {
  return new StormClient((message) => { throw new Error(message); });
}

async function arrive(client: StormClient) {
  while (client.seeking) await nextTask();
  const moment = client.update(0);
  if (!moment) throw new Error('There is no moment.');
  return moment;
}

/** Plays and jumps in the worker and compares every moment with `createStorm` in this thread. Returns what differs. */
export async function checkWorker(seed: number): Promise<{ moments: number; maps: number; problems: string[] }> {
  const problems: string[] = [];
  const pairs = new Set<MapPair>();
  let moments = 0;
  let replay = new Replay(createStorm, moderateSounding, seed);
  const stormAt = (step: number) => {
    if (step < replay.step) replay = new Replay(createStorm, moderateSounding, seed);
    replay.target = step;
    replay.run(() => false);
    return replay.storm;
  };
  const known = new Map<number, StormState>();
  const stateAt = (step: number) => {
    const state = known.get(step) ?? stormAt(step).state();
    known.set(step, state);
    return state;
  };
  const check = (moment: StormMoment, clock: number, exact: boolean) => {
    moments++;
    const step = Math.floor(clock);
    const before = stateAt(step);
    const minute = Math.floor(step / stepsPerPair);
    if (!pairs.has(moment.maps)) {
      pairs.add(moment.maps);
      const expected = stormAt(minute * stepsPerPair).precipitation();
      const data = packMaps(expected.before, expected.after);
      if (data.some((value, i) => value !== moment.maps.data[i])) problems.push(`maps at step ${step}`);
    }
    // In between two steps the time of the client is known only up to the rounding of `time`.
    const same = exact
      ? JSON.stringify(before) === JSON.stringify(moment.state)
      : isNear(moment.state, stateBetween(before, stateAt(step + 1), clock - step));
    if (!same) problems.push(`state at step ${clock}`);
    if (Math.abs(moment.mapShare - (clock / stepsPerPair - minute)) > 1e-12) problems.push(`share at step ${clock}`);
  };

  const client = createClient();
  client.start({ seed, day: moderate });
  for (const time of [0, 1200, 3600.05, 59.9, 2400, 2399.9]) {
    client.seek(time);
    check(await arrive(client), client.time * stepsPerSecond, time !== 3600.05);
  }
  // Past several pairs of maps at a speed that needs many requests: first from step to step, then in between.
  client.playing = true;
  client.speed = 8;
  for (const [dt, length] of [[1 / 16, 150], [Math.SQRT2 / 100, 20]] as const) {
    client.seek(2399);
    for (const end = client.time + length; client.time < end; await nextTask()) {
      const moment = client.update(dt);
      if (moment && !client.seeking) check(moment, client.time * stepsPerSecond, dt === 1 / 16);
    }
  }
  client.dispose();
  return { moments, maps: pairs.size, problems };
}

/** Jumps again before the first jump is done. Returns the times that were seen, s. */
export async function replaceJump(): Promise<number[]> {
  const client = createClient();
  client.start({ seed: 1, day: moderate });
  await arrive(client);
  const seen = new Set<number>();
  for (const time of [3600, 1800, 5400, 700]) {
    client.seek(time);
    for (let i = 0; i < 5; i++) {
      seen.add(client.update(0)?.state.time ?? NaN);
      await nextTask();
    }
  }
  while (client.seeking) {
    seen.add(client.update(0)?.state.time ?? NaN);
    await nextTask();
  }
  for (let i = 0; i < 100; i++) {
    seen.add(client.update(0)?.state.time ?? NaN);
    await nextTask();
  }
  client.dispose();
  return [...seen];
}

/**
 * Jumps an hour forward and back while the page draws with the nodes, and measures how long this thread was not free.
 * The longest gap between two short tasks is at least as long as the longest task in between.
 */
export async function measureJumps(forceWebGL: boolean) {
  const { renderer, backend } = await createRenderer(forceWebGL);
  const nodes = createStormNodes();
  const probe = new QuadMesh(new NodeMaterial());
  (probe.material as NodeMaterial).fragmentNode = vec4(nodes.windAt(positionWorld), nodes.precipAt(positionWorld).x);
  renderer.setSize(64, 64);
  const client = createClient();
  client.start({ seed: 1, day: moderate });
  await arrive(client);

  let longest = 0;
  let frames = 0;
  let measuring = true;
  const draw = () => {
    const moment = client.update(1 / 60);
    if (moment) nodes.update(moment);
    probe.render(renderer);
    frames++;
    if (measuring) requestAnimationFrame(draw);
  };
  draw(); // builds the shaders, which is not a part of a jump
  const { port1, port2 } = new MessageChannel();
  let last = performance.now();
  port1.addEventListener('message', () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (measuring) port2.postMessage(null, []);
  });
  port1.start();
  port2.postMessage(null, []);

  await settle();
  const jumps = [];
  for (const time of [3600, 0]) {
    longest = 0;
    frames = 0;
    const start = performance.now();
    client.seek(time);
    await arrive(client);
    const took = performance.now() - start;
    await settle(); // the maps go to the GPU with the next picture
    jumps.push({ to: time, took, longest, frames });
  }
  measuring = false;
  client.dispose();

  // The same jump in this thread, for comparison.
  const start = performance.now();
  const storm = createStorm(moderateSounding, 1);
  for (let i = 0; i < 36_000; i++) storm.step(1 / stepsPerSecond);
  storm.precipitation();
  return { backend, jumps, inThisThread: performance.now() - start };
}

Object.assign(window, { stormPage: { compare, compareCloud, compareRain, compareRainBetween, compareCloudShadow, compareFunnel, drawFunnel, jumpWithCloud, runClock, chooseCalmTiles, drawWithCalmTiles, drawLightBesideTornado, hideCloudBehindGround, seeThroughCloud, compareStages, checkWorker, replaceJump, measureJumps } });
