import { ease } from '../atmosphere/numeric';
import type { DayIndices, Vec2, Vec3 } from '../atmosphere/types';
import { channelShape, flashKinds, flashLight, flashPlaces, flashRate, flashTiming, strokes as strokeConfig } from '../config/lightning';
import { precipitationAmount } from '../config/precipitation';
import { cloudAt, cloudFrame } from './cloud';
import type { CloudField, CloudFrame } from './cloud';
import { createPhases, stepsPerSecond } from './phases';
import { randomAt, streams } from './random';
import type { StormState } from './types';

// Lightning, docs/SPEC.md section 10, task 2.7. Time is divided into slots, and the seed decides for each slot on its own
// whether there is a flash and what it looks like. So a moment has the same lightning however the storm got there. Only the
// state of the storm at that slot is needed, which `createPhases` gives without the wind and the rain.

export type FlashKind = 'inCloud' | 'cloudToCloud' | 'toGround';

/** A return stroke, or a pulse of a flash in the cloud. */
export interface Stroke {
  readonly delay: number;       // s after the start of the flash
  readonly strength: number;    // 0..1, 1 for the first
}

/** One flash of lightning. Places are relative to the ground, m, and do not move with the storm. */
export interface Flash {
  readonly slot: number;        // no other flash of the run has the same
  readonly time: number;        // s from the start of the run
  readonly kind: FlashKind;
  readonly start: Vec3;         // in the cloud
  readonly end: Vec3;           // on the ground for `toGround`
  readonly strokes: readonly Stroke[];  // in the order of time
  readonly strength: number;    // of the whole flash, about 1
}

/** A line of the channel: the main one or a branch. */
export interface ChannelPath {
  readonly points: readonly Vec3[];
  readonly strengths: readonly number[];  // brightness at every point, about 1 in the main channel
  /** The line that it leaves and the number of the point there. The main channel is the first line and has -1. */
  readonly parent: number;
  readonly at: number;
}

/** A straight piece of a channel. */
export interface ChannelPiece {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly strength: number;    // about 1 in the main channel
  readonly isBranch: boolean;   // branches shine only in the first stroke
}

export interface Lightning {
  /** Flashes that begin from `from` up to but not at `to`, s, in the order of time. */
  flashesBetween(from: number, to: number): Flash[];
  /** Flashes per minute at a time, s. */
  rateAt(time: number): number;
}

/** No flash gives light longer than this after its start, s. */
export const longestFlash = strokeConfig.longest + flashLight.after;

const stepsPerSlot = flashTiming.slot * stepsPerSecond;
const keptSlots = 1000;

/** What is drawn for each flash. Adding a line does not change the others. */
const draws = {
  chance: 0, moment: 1, kind: 2, strength: 3, startHeight: 4, startAngle: 5, startAway: 6, rainward: 7, endHeight: 8, endAngle: 9,
  endAway: 10, outside: 11, count: 12, tornado: 13, strokes: 100, channel: 1000,
} as const;

type Random = () => number;

function between([lowest, highest]: readonly [number, number], share: number): number {
  return lowest + (highest - lowest) * share;
}

/** Numbers of one flash in a fixed order, from `first` on. */
function sequence(seed: number, slot: number, first: number): Random {
  let drawn = first;
  return () => randomAt(seed, streams.lightning, slot, drawn++, 0, 0);
}

/** Flashes per minute of a storm with this state. */
export function rateFor({ cape, lfc }: DayIndices, { mesoV }: StormState): number {
  if (lfc === null) return 0;
  const { factor, power, updraftShare, most } = flashRate;
  // The updraft grows and dies with the precipitation, which follows `mesoV` in the same way.
  const updraft = updraftShare * Math.sqrt(2 * Math.max(cape, 0)) * ease(mesoV / precipitationAmount.fullMesoSpeed);
  return Math.min(factor * updraft ** power, most);
}

/** The lightning of a run. It needs what the page knows about the run, so the page, the sound and the tests can all make it. */
export function createLightning({ indices, seed, cloud }: { indices: DayIndices; seed: number; cloud: CloudField }): Lightning {
  let phases = createPhases(indices, seed);
  let step = 0;
  const known = new Map<number, Flash | null>();

  function stateAt(wanted: number): StormState {
    if (wanted < step) {
      phases = createPhases(indices, seed);
      step = 0;
    }
    for (; step < wanted; step++) phases.step(1 / stepsPerSecond);
    return phases.state();
  }

  function flashIn(slot: number): Flash | null {
    let flash = known.get(slot);
    if (flash === undefined) {
      flash = drawFlash(indices, seed, cloud, slot, () => stateAt(slot * stepsPerSlot));
      known.set(slot, flash);
      if (known.size > keptSlots) for (const old of [...known.keys()].slice(0, keptSlots / 2)) known.delete(old);
    }
    return flash;
  }

  return {
    flashesBetween(from, to) {
      const flashes: Flash[] = [];
      const { slot: length } = flashTiming;
      for (let slot = Math.max(Math.floor(from / length), 0); slot * length < to; slot++) {
        const flash = flashIn(slot);
        if (flash && flash.time >= from && flash.time < to) flashes.push(flash);
      }
      return flashes;
    },
    rateAt: (time) => rateFor(indices, stateAt(Math.floor(Math.max(time, 0) * stepsPerSecond))),
  };
}

function drawFlash(indices: DayIndices, seed: number, cloud: CloudField, slot: number, getState: () => StormState): Flash | null {
  const draw = (what: number) => randomAt(seed, streams.lightning, slot, what, 0, 0);
  const chance = draw(draws.chance) * 60 / flashTiming.slot;    // the rate from which on there is a flash, 1/min
  if (chance >= flashRate.most) return null;                    // most empty slots need no state
  const state = getState();
  if (chance >= rateFor(indices, state)) return null;

  const frame = cloudFrame(cloud, state);
  const drawn = draw(draws.kind);
  const hasAnvil = frame.anvil.radius + frame.anvil.length > flashPlaces.anvilLength[1];
  let kind: FlashKind = 'inCloud';
  if (drawn < flashKinds.toGround) kind = 'toGround';
  else if (drawn < flashKinds.toGround + flashKinds.cloudToCloud && hasAnvil) kind = 'cloudToCloud';
  return {
    slot, kind,
    time: (slot + draw(draws.moment) * flashTiming.jitter) * flashTiming.slot,
    ...intoCloud(frame, kind, drawPlaces(frame, kind, state.tornado !== null, draw)),
    strokes: drawStrokes(draw(draws.count), sequence(seed, slot, draws.strokes)),
    strength: 0.6 + 0.9 * draw(draws.strength),
  };
}

/** A place in a circle. Shares from 0 to 1 spread evenly over it. */
function around([x, y]: Vec2, radius: number, away: number, angle: number): Vec2 {
  return [x + radius * Math.sqrt(away) * Math.cos(2 * Math.PI * angle), y + radius * Math.sqrt(away) * Math.sin(2 * Math.PI * angle)];
}

/**
 * Between the low cloud over the rain and the anvil there is open air. A flash that would begin there begins nearer to the tower at the same height, a bit
 * inside the cloud. Its strike to the ground stays where it is, a flash in the cloud moves as a whole.
 */
function intoCloud(frame: CloudFrame, kind: FlashKind, places: { start: Vec3; end: Vec3 }): { start: Vec3; end: Vec3 } {
  const { start, end } = places;
  if (cloudAt(frame, start) > 0) return places;
  const { pos, tower, field } = frame;
  const up = start[2] - field.base;
  const [dx, dy] = [pos[0] + tower.x + field.lean[0] * up - start[0], pos[1] + tower.y + field.lean[1] * up - start[1]];
  const far = Math.hypot(dx, dy);
  const after = ([x, y, z]: Vec3, way: number): Vec3 => [x + dx * way / far, y + dy * way / far, z];
  let way = 0;
  while (way < far && cloudAt(frame, after(start, way)) === 0) way += 100;
  way = Math.min(way + 300, far);
  return { start: after(start, way), end: kind === 'toGround' ? end : after(end, way) };
}

function drawPlaces(frame: CloudFrame, kind: FlashKind, hasTornado: boolean, draw: (what: number) => number): { start: Vec3; end: Vec3 } {
  const { field, pos, bottom, tower, flank, anvil } = frame;
  const depth = Math.max(tower.top - bottom, 1);
  const place = (x: number, y: number, z: number): Vec3 => [pos[0] + x, pos[1] + y, z];

  // Somewhere between the tower and the heaviest rain, where there is cloud at these heights.
  const startZ = bottom + depth * between(flashPlaces.start, draw(draws.startHeight));
  const share = kind === 'cloudToCloud' ? 0 : flashPlaces.rainward * draw(draws.rainward);
  const axis: Vec2 = [tower.x + field.lean[0] * (startZ - field.base), tower.y + field.lean[1] * (startZ - field.base)];
  const middle: Vec2 = [axis[0] + (flank.heavyX - axis[0]) * share, axis[1] + (flank.heavyY - axis[1]) * share];
  const from = around(middle, flashPlaces.spread * tower.radius, draw(draws.startAway), draw(draws.startAngle));
  const start = place(...from, startZ);

  if (kind === 'toGround') {
    const { behindTornado } = flashPlaces;
    if (hasTornado && draw(draws.tornado) < behindTornado.share) {
      const angle = Math.atan2(flank.heavyY, flank.heavyX) + between(behindTornado.angle, draw(draws.endAngle)) * Math.PI / 180;
      const away = between(behindTornado.away, draw(draws.endAway));
      const [x, y] = [away * Math.cos(angle), away * Math.sin(angle)];
      return { start: place(x, y, startZ), end: place(x, y, 0) }; // the channel itself is crooked
    }
    if (draw(draws.outside) < flashPlaces.outsideShare) {
      return { start, end: place(...around(middle, flashPlaces.outsideSpread, 0.4 + 0.6 * draw(draws.endAway), draw(draws.endAngle)), 0) };
    }
    const strike = around(middle, flashPlaces.strikeSpread, draw(draws.endAway), draw(draws.endAngle));
    // The upper end of the channel is never far beside the lower one.
    const [dx, dy] = [from[0] - strike[0], from[1] - strike[1]];
    const nearer = Math.min(flashPlaces.slant / Math.max(Math.hypot(dx, dy), 1), 1);
    return { start: place(strike[0] + dx * nearer, strike[1] + dy * nearer, startZ), end: place(...strike, 0) };
  }
  if (kind === 'cloudToCloud') {
    const length = between(flashPlaces.anvilLength, draw(draws.endAway));
    const angle = -between(flashPlaces.anvilAngle, draw(draws.endAngle)) * Math.PI / 180;
    const [wx, wy] = field.anvilWind;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [x, y] = [from[0] + length * (wx * cos - wy * sin), from[1] + length * (wx * sin + wy * cos)];
    // Through the open air to just below the anvil, wherever that is there.
    let underside = bottom;
    while (underside < field.top - anvil.thickness && cloudAt(frame, place(x, y, underside)) === 0) underside += 100;
    const end = Math.max(underside - between(flashPlaces.belowAnvil, draw(draws.endHeight)), bottom);
    return { start, end: place(x, y, end) };
  }
  const angle = 2 * Math.PI * draw(draws.endAngle);
  const length = between(flashPlaces.length, draw(draws.endAway));
  const endZ = Math.min(startZ + depth * between(flashPlaces.rise, draw(draws.endHeight)), bottom + 0.9 * depth);
  // Back over the middle, so that the flash stays in the cloud.
  const inward = Math.atan2(middle[1] - from[1], middle[0] - from[0]) + (angle - Math.PI) / 3;
  return { start, end: place(from[0] + length * Math.cos(inward), from[1] + length * Math.sin(inward), endZ) };
}

function drawStrokes(drawn: number, random: Random): Stroke[] {
  const { meanCount, mostCount, interval, intervalSpread, longest, strength } = strokeConfig;
  // After every stroke another one follows with the same chance.
  const count = Math.min(1 + Math.floor(Math.log(1 - drawn) / Math.log(1 - 1 / meanCount)), mostCount);
  const result: Stroke[] = [{ delay: 0, strength: 1 }];
  let delay = 0;
  while (result.length < count) {
    const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()); // Box and Muller, see phases.ts
    delay += interval * Math.exp(intervalSpread * normal);
    if (delay > longest) break;
    result.push({ delay, strength: between(strength, random()) });
  }
  return result;
}

/**
 * The light of a flash `age` s after its start, as shares of its highest value. `channel` is the bright line itself, which
 * flickers with every stroke, `first` only the first stroke, for the branches. `glow` is the light on the cloud, the rain and
 * the ground. It rises once and falls once, and in between it sinks by at most `ripple`.
 */
export function lightOf({ strokes }: Flash, age: number): { channel: number; first: number; glow: number } {
  const { strokeFade, rise, fade, ripple, after } = flashLight;
  const last = strokes.at(-1)?.delay ?? 0;
  if (age < 0 || age >= last + after) return { channel: 0, first: 0, glow: 0 };
  let channel = 0;
  for (const { delay, strength } of strokes) if (age >= delay) channel = Math.max(channel, strength * Math.exp((delay - age) / strokeFade));
  const held = ease(age / rise) * Math.exp(-Math.max(age - last, 0) / fade) * (1 - ease((age - last) / after));
  return { channel, first: Math.exp(-age / strokeFade), glow: held * (1 - ripple * (1 - channel)) };
}

/** The lines of the channel of a flash. A line comes after the one that it leaves. The same flash always gets the same ones. */
export function channelPaths(seed: number, { slot, kind, start, end }: Flash): ChannelPath[] {
  const random = sequence(seed, slot, draws.channel);
  const { branches, twigs, lowest, mostRounds } = channelShape;
  const isStrike = kind === 'toGround';
  const paths: ChannelPath[] = [];
  const add = (points: Vec3[], strength: number, parent: number, at: number, isLoose: boolean) =>
    paths.push({ points, strengths: brightness(points.length, strength, isLoose, random), parent, at });

  add(crooked(start, end, mostRounds, random), 1, -1, 0, !isStrike);
  const branchFrom = (parent: number, size: number, shape: typeof branches | typeof twigs) => {
    const { points = [], strengths = [] } = paths[parent] ?? {};
    const drawn = random();
    const share = isStrike && parent === 0 ? 0.97 - 0.87 * drawn : 0.1 + 0.8 * drawn;
    const i = Math.floor(share * (points.length - 1));
    const [at, ahead] = [points[i] ?? start, points[Math.min(i + Math.ceil(points.length / 12), points.length - 1)] ?? end];
    const way = size * between(shape.length, random());
    let tip = tilted(at, ahead, way, between(shape.angle, random()) * Math.PI / 180, 2 * Math.PI * random());
    const bottom = isStrike ? at[2] * between(lowest, random()) : 0;
    if (tip[2] < bottom) {
      const less = (at[2] - bottom) / Math.max(at[2] - tip[2], 1);
      tip = [at[0] + (tip[0] - at[0]) * less, at[1] + (tip[1] - at[1]) * less, bottom];
    }
    add(crooked(at, tip, shape.mostRounds, random), (strengths[i] ?? 1) * between(shape.strength, random()), parent, i, true);
  };
  const length = distance(start, end);
  for (let i = 0; i < branches.count[kind]; i++) branchFrom(0, length, branches);
  for (let i = 1; i <= branches.count[kind]; i++) {
    const { points = [] } = paths[i] ?? {};
    const size = distance(points[0] ?? start, points.at(-1) ?? end);
    for (let j = 0; j < twigs.count; j++) branchFrom(i, size, twigs);
  }
  return paths;
}

/** The same as straight pieces, first those of the main channel in their order. */
export function channelOf(seed: number, flash: Flash): ChannelPiece[] {
  return channelPaths(seed, flash).flatMap(({ points, strengths, parent }) => points.slice(1).map((to, i) => ({
    from: points[i] ?? to, to, strength: ((strengths[i] ?? 0) + (strengths[i + 1] ?? 0)) / 2, isBranch: parent >= 0,
  })));
}

/** Uneven along a line, and fading toward its end if it hangs in the air. */
function brightness(count: number, strength: number, isLoose: boolean, random: Random): number[] {
  const { uneven, unevenLength, fading } = channelShape;
  const values = Array.from({ length: Math.ceil(count / unevenLength) + 1 }, () => between(uneven, random()));
  return Array.from({ length: count }, (_, i) => {
    const [cell, rest] = [Math.floor(i / unevenLength), i % unevenLength / unevenLength];
    const value = between([values[cell] ?? 1, values[cell + 1] ?? 1], ease(rest));
    // A branch gets weaker on its whole way.
    const left = 1 - i / (count - 1);
    return strength * value * (isLoose ? ease(left / fading) * (0.3 + 0.7 * left) : 1);
  });
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/** Two unit vectors across a way and across each other. */
function acrossOf(a: Vec3, b: Vec3): { along: Vec3; first: Vec3; second: Vec3 } {
  const length = Math.max(distance(a, b), 1e-6);
  const [x, y, z]: Vec3 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length];
  const flat = Math.hypot(x, y);
  const first: Vec3 = flat > 1e-3 ? [-y / flat, x / flat, 0] : [1, 0, 0];
  return { along: [x, y, z], first, second: [-z * first[1], z * first[0], x * first[1] - y * first[0]] };
}

/** The end of a way from `at` that leaves the direction toward `ahead` by `angle`. */
function tilted(at: Vec3, ahead: Vec3, length: number, angle: number, turn: number): Vec3 {
  const { along, first, second } = acrossOf(at, ahead);
  const [c, s] = [Math.cos(angle) * length, Math.sin(angle) * length];
  const to = (i: 0 | 1 | 2) => at[i] + along[i] * c + (first[i] * Math.cos(turn) + second[i] * Math.sin(turn)) * s;
  return [to(0), to(1), to(2)];
}

/** A crooked way between two points, in shorter pieces near the ground. */
function crooked(start: Vec3, end: Vec3, mostRounds: number, random: Random): Vec3[] {
  const { roughness, longest, low } = channelShape;
  let path: Vec3[] = [start, end];
  for (let round = 0; round < mostRounds; round++) {
    const finer: Vec3[] = [start];
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1] ?? start, path[i] ?? end];
      const size = distance(a, b);
      if (round < 2 || size > (Math.min(a[2], b[2]) < low ? longest.low : longest.high)) {
        const { first, second } = acrossOf(a, b);
        const [p, q] = [(2 * random() - 1) * roughness * size, (2 * random() - 1) * roughness * size];
        const middle = (k: 0 | 1 | 2) => (a[k] + b[k]) / 2 + first[k] * p + second[k] * q;
        finer.push([middle(0), middle(1), Math.max(middle(2), 0)]);
      }
      finer.push(b);
    }
    path = finer;
  }
  return path;
}
