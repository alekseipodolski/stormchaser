import { at, ease, interpolate } from '../atmosphere/numeric';
import type { DayIndices, Sounding, Vec2, Vec3 } from '../atmosphere/types';
import { particles, precipitationAmount, precipitationMap, sources, tracing, weakEcho, wrappedHook, wrappedWeakEcho } from '../config/precipitation';
import { createRandom, streams } from './random';
import type { StormState } from './types';
import { stormWindAt, windFrame } from './wind';
import type { WindField, WindFrame } from './wind';

// Rain and hail as a map in coordinates of the storm, docs/SPEC.md section 5. Particles start aloft, fall and drift with
// the wind of a storm that does not change, and leave their water at every level they fall through. A map depends only on
// the day, the seed and one state of the storm. It is computed in parts, so that no single step takes long.

const { cells, levels, spacing, levelSpacing, west, south } = precipitationMap;
const layer = cells * cells;

interface Particle {
  readonly x: number; readonly y: number; readonly z: number;   // where it starts, m from the mesocyclone
  readonly diameter: number;                                    // mm
  readonly speed: number; readonly iceSpeed: number;            // of its fall in dense air, below and above the melting height, m/s
  readonly amount: number;                                      // kg/s
  readonly kind: 'rain' | 'hail' | 'hook';
}

/** What does not change during a run. */
export interface PrecipitationField {
  readonly wind: WindField;
  readonly motion: Vec2;        // of the storm without the shift to a new cycle, m/s
  readonly inflow: Vec2;        // toward the side the low-level air comes from; length 1, less if there is hardly any wind
  readonly particles: readonly Particle[];
  readonly wrapped: boolean;    // the tornado is wrapped in rain
}

export interface PrecipitationMap {
  readonly rain: Float32Array;  // mm/h
  readonly hail: Float32Array;  // diameter, mm
}

/** A map that is being computed. */
export interface MapJob {
  readonly field: PrecipitationField;
  readonly frame: WindFrame;
  readonly strength: number;    // share of the full precipitation
  readonly hook: number;        // the same for the hook
  readonly rain: Float32Array;
  readonly hail: Float32Array;
  readonly hailSize: Float32Array;  // ice times diameter while the particles fall
  part: number;                 // the next one
}

/**
 * Speed of fall in dense air, m/s. Raindrops: Atlas et al. (1973), https://doi.org/10.1029/RG011i001p00001. Ice and hail
 * are from docs/SPEC.md.
 */
function fallSpeeds(kind: Particle['kind'], diameter: number): Pick<Particle, 'speed' | 'iceSpeed'> {
  if (kind === 'hail') return { speed: 4.5 * Math.sqrt(diameter), iceSpeed: 4.5 * Math.sqrt(diameter) };
  return { speed: 9.65 - 10.3 * Math.exp(-0.6 * diameter), iceSpeed: 1 + 1.1 * diameter };
}

function between([lowest, highest]: readonly [number, number], share: number): number {
  return lowest + (highest - lowest) * share;
}

type Source = (typeof sources)[keyof typeof sources] | typeof wrappedHook;

/**
 * Evenly spread particles of a source. The points are the additive recurrence R4 of M. Roberts,
 * https://extremelearning.com.au/unreasonable-effectiveness-of-quasirandom-sequences/, moved by the seed. They leave less
 * noise than independent random numbers. The same particles serve every map, so the noise does not flicker.
 */
function spread(kind: Particle['kind'], source: Source, count: number, inflow: Vec2, random: () => number): Particle[] {
  const root = 1.1673039782614187; // of x⁵ = x + 1
  const start = [random(), random(), random(), random()] as const;
  const share = (i: number, axis: 0 | 1 | 2 | 3) => (start[axis] + (i + 1) * root ** -(axis + 1)) % 1;
  const [ax, ay] = inflow;
  const drops = Array.from({ length: count }, (_, i) => {
    const r = source.radius * Math.sqrt(share(i, 0));
    const angle = 2 * Math.PI * share(i, 1);
    const diameter = between(source.diameter, share(i, 3));
    return {
      kind,
      ...fallSpeeds(kind, diameter),
      x: source.ahead * ax - source.left * ay + r * Math.cos(angle),
      y: source.ahead * ay + source.left * ax + r * Math.sin(angle),
      z: between(source.height, share(i, 2)),
      diameter,
      // Number of drops times their mass. The number follows the gamma distribution of the reference.
      amount: kind === 'rain' ? diameter ** 4 * Math.exp(-diameter / sources.rain.meanDiameter) : 1,
    };
  });
  const total = drops.reduce((sum, { amount }) => sum + amount, 0);
  return drops.map((drop) => ({ ...drop, amount: drop.amount / total * source.amount }));
}

/** Prepares the precipitation of a run. */
export function createPrecipitationField(sounding: Sounding, { motion }: DayIndices, wind: WindField, seed: number, wrapped = false): PrecipitationField {
  let east = 0;
  let north = 0;
  const heights = 21;
  for (let i = 0; i < heights; i++) {
    const z = precipitationAmount.inflowDepth * i / (heights - 1);
    east -= (interpolate(z, sounding.z, sounding.u) - motion[0]) / heights;
    north -= (interpolate(z, sounding.z, sounding.v) - motion[1]) / heights;
  }
  const speed = Math.max(Math.hypot(east, north), precipitationAmount.minInflow);
  const inflow: Vec2 = [east / speed, north / speed];
  const random = createRandom(seed, streams.precipitation);
  return {
    wind,
    motion,
    inflow,
    particles: [
      ...spread('rain', sources.rain, tracing.rainParticles, inflow, random),
      ...spread('hail', sources.hail, tracing.hailParticles, inflow, random),
      ...spread('hook', wrapped ? wrappedHook : sources.hook, tracing.hookParticles, inflow, random),
    ],
    wrapped,
  };
}

const tracingParts = Math.ceil((tracing.rainParticles + tracing.hailParticles + tracing.hookParticles) / tracing.particlesPerPart);
/** Number of parts of a map: first the particles, then the levels. */
export const mapParts = tracingParts + levels;

export function startMap(field: PrecipitationField, state: StormState): MapJob {
  const strength = ease(state.mesoV / precipitationAmount.fullMesoSpeed);
  return {
    field,
    frame: windFrame(field.wind, { ...state, time: 0, pos: [0, 0], tornado: null }),
    strength,
    hook: strength * state.rfd,
    rain: new Float32Array(layer * levels),
    hail: new Float32Array(layer * levels),
    hailSize: new Float32Array(layer * levels),
    part: strength > 0 ? 0 : mapParts, // without a storm the map stays empty
  };
}

/** Computes the next part and tells whether the map is complete. */
export function advanceMap(job: MapJob): boolean {
  if (job.part < tracingParts) {
    const first = job.part * tracing.particlesPerPart;
    for (const particle of job.field.particles.slice(first, first + tracing.particlesPerPart)) trace(job, particle);
  } else if (job.part < mapParts) finishLevel(job, job.part - tracingParts);
  job.part = Math.min(job.part + 1, mapParts);
  return job.part === mapParts;
}

/** Computes whatever is still missing. */
export function finishMap(job: MapJob): PrecipitationMap {
  while (job.part < mapParts) advanceMap(job);
  return { rain: job.rain, hail: job.hail };
}

const velocity = new Float64Array(3);
const away = 10_000; // m, a particle this far outside the map does not come back

/** Writes the velocity of a particle relative to the storm to `velocity`. */
function move({ field: { motion }, frame }: MapJob, particle: Particle, x: number, y: number, z: number): void {
  stormWindAt(frame, x, y, Math.max(z, 0), velocity);
  const { outflow, outflowRadius, outflowHeight, outflowDepth, updraft, updraftRadius, top, meltingHeight, meltingDepth } = particles;
  const rSquared = x * x + y * y;
  const spreading = outflow * Math.exp(-(((z - outflowHeight) / outflowDepth) ** 2)) / Math.max(outflowRadius, rSquared / outflowRadius);
  const ice = Math.min(Math.max((z - meltingHeight) / meltingDepth, 0), 1);
  const fall = (particle.speed + (particle.iceSpeed - particle.speed) * ice) * Math.exp(0.4 * z / 9500); // faster in thin air, as in the reference
  velocity[0] = at(velocity, 0) - motion[0] + spreading * x;
  velocity[1] = at(velocity, 1) - motion[1] + spreading * y;
  velocity[2] = updraft * Math.exp(-rSquared / updraftRadius ** 2) * Math.sin(Math.PI * Math.min(Math.max(z / top, 0), 1)) - fall;
}

/** Follows a particle to the ground or out of the map, with the midpoint method. */
function trace(job: MapJob, particle: Particle): void {
  const strength = particle.kind === 'hook' ? job.hook : job.strength;
  if (strength === 0) return;
  const amount = particle.amount * strength * 3600 / spacing ** 2; // mm/h if all of it falls into one cell
  let { x, y, z } = particle;
  for (let step = 0; step < tracing.mostSteps && z > 0; step++) {
    move(job, particle, x, y, z);
    const dt = Math.min(tracing.stepLength / Math.hypot(at(velocity, 0), at(velocity, 1), at(velocity, 2)), tracing.longestStep);
    const half = dt / 2;
    move(job, particle, x + at(velocity, 0) * half, y + at(velocity, 1) * half, Math.min(z + at(velocity, 2) * half, particles.top));
    const nextX = x + at(velocity, 0) * dt;
    const nextY = y + at(velocity, 1) * dt;
    const nextZ = Math.min(z + at(velocity, 2) * dt, particles.top);
    for (let level = Math.min(Math.ceil(z / levelSpacing) - 1, levels - 1); level >= 0 && level * levelSpacing >= nextZ; level--) {
      const share = (z - level * levelSpacing) / (z - nextZ);
      const column = (x + (nextX - x) * share - west) / spacing;
      const row = (y + (nextY - y) * share - south) / spacing;
      if (particle.kind === 'hail') {
        deposit(job.hail, level, column, row, amount);
        deposit(job.hailSize, level, column, row, amount * particle.diameter);
      } else deposit(job.rain, level, column, row, amount);
    }
    x = nextX;
    y = nextY;
    z = nextZ;
    if (x < west - away || y < south - away || x > west + cells * spacing + away || y > south + cells * spacing + away) return;
  }
}

/** Divides an amount between the four nearest cells. */
function deposit(values: Float32Array, level: number, column: number, row: number, amount: number): void {
  const i = Math.floor(column);
  const j = Math.floor(row);
  if (i < 0 || j < 0 || i >= cells - 1 || j >= cells - 1) return;
  const a = column - i;
  const b = row - j;
  const index = level * layer + j * cells + i;
  values[index] = (values[index] ?? NaN) + amount * (1 - a) * (1 - b);
  values[index + 1] = (values[index + 1] ?? NaN) + amount * a * (1 - b);
  values[index + cells] = (values[index + cells] ?? NaN) + amount * (1 - a) * b;
  values[index + cells + 1] = (values[index + cells + 1] ?? NaN) + amount * a * b;
}

const reach = Math.ceil(3 * tracing.smoothing);
const bell = Float64Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / tracing.smoothing) ** 2));
const kernel = bell.map((value) => value / bell.reduce((sum, other) => sum + other, 0));
const spreadOut = new Float64Array(layer);

/** Smooths one level with a Gaussian, first along the rows, then along the columns. What leaves the map is lost. */
function smooth(plane: Float32Array): void {
  for (const stride of [1, cells]) {
    spreadOut.fill(0);
    for (let index = 0; index < layer; index++) {
      const value = plane[index] ?? NaN;
      if (value === 0) continue; // most of the map is empty
      const i = stride === 1 ? index % cells : Math.floor(index / cells);
      const last = Math.min(reach, cells - 1 - i);
      for (let k = Math.max(-reach, -i); k <= last; k++) {
        const to = index + k * stride;
        spreadOut[to] = at(spreadOut, to) + value * at(kernel, k + reach);
      }
    }
    plane.set(spreadOut);
  }
}

/** Share of the precipitation that the updraft lets fall. */
function fallout({ inflow: [ax, ay], wrapped }: PrecipitationField, x: number, y: number, z: number): number {
  const { top, fade } = weakEcho;
  const { radius, ahead, edge } = wrapped ? wrappedWeakEcho : weakEcho;
  const inside = 1 - ease((Math.hypot(x - ahead * ax, y - ahead * ay) - radius) / edge);
  return 1 - inside * (1 - ease((z - top) / fade));
}

function finishLevel({ field, strength, rain, hail, hailSize }: MapJob, level: number): void {
  for (const values of [rain, hail, hailSize]) smooth(values.subarray(level * layer, (level + 1) * layer));
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const index = level * layer + row * cells + column;
      const edge = Math.min(row, column, cells - 1 - row, cells - 1 - column) * spacing;
      const share = ease(edge / precipitationMap.margin)
        * fallout(field, west + column * spacing, south + row * spacing, level * levelSpacing);
      const ice = hail[index] ?? NaN;
      rain[index] = (rain[index] ?? NaN) * share;
      // The mean diameter by mass where there is much ice, less where there is little, so that the hail has no hard edge.
      // A growing or dying storm has smaller stones.
      const size = ice > 0 ? (hailSize[index] ?? NaN) / ice * (1 - Math.exp(-ice / precipitationAmount.hailFlux)) : 0;
      hail[index] = size * strength * share;
    }
  }
}

/** Levels of a packed pair of maps. The top one is empty, because `readMap` falls to 0 over a level above the map. */
export const packedLevels = levels + 1;

/**
 * Two maps for one texture: rain and hail of the first, then of the second, as half floats. Each cell needs to be read only
 * once, and the edges are 0, so a texture that repeats its edge gives 0 outside the map as `readMap` does.
 */
export function packMaps(before: PrecipitationMap, after: PrecipitationMap): Uint16Array<ArrayBuffer> {
  const packed = new Float16Array(layer * packedLevels * 4);
  [before.rain, before.hail, after.rain, after.hail].forEach((values, channel) => {
    for (let i = 0; i < values.length; i++) packed[4 * i + channel] = values[i] ?? NaN;
  });
  return new Uint16Array(packed.buffer);
}

/** Linear between the cells and levels, 0 outside the map. The position is relative to the mesocyclone, m. */
export function readMap(values: Float32Array, [x, y, up]: Vec3): number {
  const column = (x - west) / spacing;
  const row = (y - south) / spacing;
  const height = Math.max(up, 0) / levelSpacing;
  const i = Math.floor(column);
  const j = Math.floor(row);
  const k = Math.floor(height);
  if (!(i >= 0 && j >= 0 && i < cells - 1 && j < cells - 1 && k < levels)) return 0;
  const a = column - i;
  const b = row - j;
  const c = height - k;
  const plane = (level: number) => {
    if (level === levels) return 0;
    const index = level * layer + j * cells + i;
    return ((values[index] ?? NaN) * (1 - a) + (values[index + 1] ?? NaN) * a) * (1 - b)
      + ((values[index + cells] ?? NaN) * (1 - a) + (values[index + cells + 1] ?? NaN) * a) * b;
  };
  return plane(k) * (1 - c) + plane(k + 1) * c;
}
