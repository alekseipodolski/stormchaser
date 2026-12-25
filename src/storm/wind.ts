import { at, ease, interpolate } from '../atmosphere/numeric';
import type { Sounding, Vec2, Vec3 } from '../atmosphere/types';
import { tornadoLife } from '../config/storm';
import { friction, gusts, inflow, mesocycloneDepth, mostSubvortices, rearFlank, subvortices, tornadoWind } from '../config/wind';
import { createGustLattice, gustShare } from './gusts';
import type { GustLattice } from './gusts';
import { randomAt, streams } from './random';
import type { StormState, TornadoState } from './types';
import { angularShare, pressureDeficit } from './vortex';

// The wind relative to the ground, docs/SPEC.md section 5. All positions are [east, north, up] in m, in the frame of
// `StormState.pos`. src/render/wind-nodes.ts has the same formulas for the GPU, which needs a `WindField` once and a
// `WindFrame` for every picture. Change both together: tests/browser/storm-nodes.spec.ts compares them.
//
// Horizontal flow around, toward or away from a point is written as a rate, 1/s, times the vector from that point. So it
// needs no unit vector, which does not exist at the point itself.

/** Distance between the values of the background, m. Real soundings have levels a few meters apart. */
export const spacing = 10;

/** What does not change during a run. */
export interface WindField {
  readonly seed: number;
  readonly backgroundU: Float64Array;   // wind of the sounding every `spacing` m from the ground, m/s
  readonly backgroundV: Float64Array;
  readonly gusts: GustLattice;
}

interface Vortex {
  readonly east: number; readonly north: number;    // at the ground, m
  readonly vm: number; readonly rm: number;         // m/s, m
}

/** One of the small vortices in a wide tornado. */
export interface Subvortex extends Vortex {
  readonly number: number;      // tells those of one run apart
  readonly angle: number;       // radians counterclockwise from east, as seen from the axis of the tornado
  readonly orbit: number;       // distance from this axis, in the `rm` of the tornado
  readonly age: number;         // 0 at its birth to 1 at its death
  readonly lasts: number;       // s, between the two
  readonly strength: number;    // 0 to 1, share of its own highest speed
}

/** Parts of a bend in one direction, m: of one bow between the ground and the base, of two and of three. */
export type Bows = readonly [one: number, two: number, three: number];
export type Bend = readonly [east: Bows, north: Bows];

/** The storm at one moment. */
export interface WindFrame {
  readonly field: WindField;
  readonly pos: Vec2;           // center of the mesocyclone, m
  readonly motion: Vec2;        // m/s
  readonly mesoV: number;       // m/s, less than that of the state around a wide tornado, see `mesoSpeedAround`
  readonly mesoR: number;       // m
  readonly inflowSpeed: number; // highest speed of the inflow, m/s
  readonly rfdPos: Vec2;        // point from which the RFD spreads, m
  readonly rfdSpeed: number;    // its highest speed, m/s
  readonly gustOffset: Vec3;    // how far the pattern of the gusts has moved, m
  readonly tornado: TornadoState | null;
  readonly bend: Bend;          // how far the axis of the tornado bends to the side, m; see `axisAt`
  /** The tornado, slower by what its subvortices have of its rotation, and these. Empty without a tornado. */
  readonly vortices: readonly Vortex[];
  readonly subvortices: readonly Subvortex[];
  /** Where these pull the axis, 1/s times m: their places relative to it, each times the rate at which its air turns there. See `windAt`. */
  readonly pull: Vec2;
}

/** Prepares the wind of a run. It takes a few milliseconds, most of them for the gusts. */
export function createWindField({ z, u, v }: Sounding, seed: number): WindField {
  const levels = Math.ceil(at(z, z.length - 1) / spacing) + 1;
  const resample = (values: Float64Array) => Float64Array.from({ length: levels }, (_, i) => interpolate(i * spacing, z, values));
  return { seed, backgroundU: resample(u), backgroundV: resample(v), gusts: createGustLattice(seed) };
}

/** Linear between the values, constant above the last one. `z` is not negative. */
export function background(values: Float64Array, z: number): number {
  const position = z / spacing;
  const i = Math.floor(position);
  if (i >= values.length - 1) return at(values, values.length - 1);
  const value = at(values, i);
  return value + (at(values, i + 1) - value) * (position - i);
}

/** What is drawn for each cycle. Adding a line does not change the others. */
const draws = { rfdSpeed: 0, bendAngles: [3, 4, 5] } as const; // 1 and 2 were used once

function draw({ seed }: Pick<WindField, 'seed'>, { cycle }: StormState, what: number): number {
  return randomAt(seed, streams.wind, cycle, what, 0, 0);
}

/** What is drawn for each subvortex, and the angle of the first one for each cycle. */
const subvortexDraws = { late: 0, life: 1, speed: 2, radius: 3, orbit: 4, inward: 5, turn: 6, first: 7 } as const;

/**
 * The subvortices of this moment. One is born in every interval of `every` seconds since the start of the storm, and each has its own numbers. Everything
 * follows from the time and the seed, so it needs no memory: the way around the axis is counted from the middle of the life with the speed of now,
 * which changes little while one lives.
 */
export function subvorticesOf({ seed }: Pick<WindField, 'seed'>, { time, cycle }: StormState, { pos: [east, north], vm, rm }: TornadoState): Subvortex[] {
  const { minRadius, fullRadius, every, late, life, grows, fades, speedShare, radiusShare, orbit: orbits, inward, orbitShare, turn } = subvortices;
  if (rm <= minRadius) return [];
  const wide = ease((rm - minRadius) / (fullRadius - minRadius));
  const newest = Math.floor(time / every);
  const all: Subvortex[] = [];
  for (let number = newest - mostSubvortices + 1; number <= newest; number++) {
    const drawn = (what: keyof typeof subvortexDraws, [least, most]: readonly [number, number]) =>
      least + (most - least) * randomAt(seed, streams.subvortices, cycle, number, subvortexDraws[what], 0);
    const lasts = drawn('life', life);
    const age = (time - number * every - drawn('late', [0, late])) / lasts;
    if (age <= 0 || age >= 1) continue;
    const [start, closer] = [drawn('orbit', orbits), drawn('inward', inward)];
    const rate = orbitShare * vm / rm * angularShare((start - closer / 2) ** 2);
    // On average the next one is born three eighths of a turn farther on, where the others are not.
    const [near, far] = turn;
    const born = randomAt(seed, streams.subvortices, cycle, 0, subvortexDraws.first, 0) + number * (near + far) / 2 + drawn('turn', [(near - far) / 2, (far - near) / 2]);
    const angle = 2 * Math.PI * (born - Math.floor(born)) + rate * (age - 0.5) * lasts;
    const orbit = start - closer * age;
    const strength = wide * ease(age / grows) * ease((1 - age) / fades);
    all.push({
      number, angle, orbit, age, lasts, strength,
      east: east + orbit * rm * Math.cos(angle), north: north + orbit * rm * Math.sin(angle),
      vm: vm * drawn('speed', speedShare) * strength, rm: rm * drawn('radius', radiusShare),
    });
  }
  return all;
}

function pullOf({ pos: [east, north] }: TornadoState, small: readonly Subvortex[]): Vec2 {
  const sum: [number, number] = [0, 0];
  for (const one of small) {
    const [dx, dy] = [one.east - east, one.north - north];
    const spin = one.vm / one.rm * angularShare((dx * dx + dy * dy) / one.rm ** 2);
    sum[0] += spin * dx;
    sum[1] += spin * dy;
  }
  return sum;
}

/**
 * The rotation of the subvortices is taken from the tornado, so that far away all together turn as fast as it did alone: there the wind of each is
 * `scale * vm * rm` over the distance. On its ring, at about `rm`, the mean speed stays near `vm`, and inside of it the air is slower.
 */
function calmed({ pos: [east, north], vm, rm }: TornadoState, small: readonly Subvortex[]): Vortex {
  return { east, north, vm: vm - small.reduce((sum, one) => sum + one.vm * one.rm, 0) / rm, rm };
}

const straight: Bows = [0, 0, 0];

/** The more the tornado leans beyond its usual tilt, the more it bends. Every rope has bows in other directions. */
export function bendOf(field: Pick<WindField, 'seed'>, state: StormState, { topOffset: [x, y], base }: TornadoState): Bend {
  const { tilt, ropeTilt } = tornadoLife;
  const share = Math.min((Math.hypot(x, y) / Math.max(base, 1) - tilt) / (ropeTilt - tilt), 1);
  if (share < 1e-9) return [straight, straight]; // the usual tilt, rounded
  const bow = (i: 0 | 1 | 2) => {
    const angle = 2 * Math.PI * draw(field, state, draws.bendAngles[i]) + tornadoWind.bendTurn * state.time;
    const size = share * tornadoWind.bend[i] * base;
    return [size * Math.cos(angle), size * Math.sin(angle)] as const;
  };
  const [one, two, three] = [bow(0), bow(1), bow(2)];
  return [[one[0], two[0], three[0]], [one[1], two[1], three[1]]];
}

/** The axis is nowhere farther than this from a straight line, m. */
export function bendReach([east, north]: Bend): number {
  return Math.hypot(east[0], north[0]) + Math.hypot(east[1], north[1]) + Math.hypot(east[2], north[2]);
}

/**
 * Speed of the mesocyclone without the circulation that a wide tornado has taken over, m/s. Far away each of the two turns with a wind of `scale * v * r`
 * over the distance, so together they have there what the mesocyclone alone has without a tornado. Thin tornadoes have little of it and leave it as it is.
 */
export function mesoSpeedAround({ vm, rm }: Pick<TornadoState, 'vm' | 'rm'>, mesoV: number, mesoR: number): number {
  const [begins, complete] = tornadoWind.sharesMeso;
  return Math.max(mesoV - ease((rm - begins) / (complete - begins)) * vm * rm / mesoR, 0);
}

/** Everything about the wind that depends on the time but not on the place. Needed once per step of the storm. */
export function windFrame(field: WindField, state: StormState): WindFrame {
  const { time, pos, motion, mesoV, mesoR, rfd, tornado } = state;
  const [slowest, fastest] = rearFlank.speed;
  const small = tornado ? subvorticesOf(field, state, tornado) : [];
  const back = rearFlank.distance / Math.max(Math.hypot(motion[0], motion[1]), rearFlank.minMotion);
  return {
    field, pos, motion, mesoV: tornado ? mesoSpeedAround(tornado, mesoV, mesoR) : mesoV, mesoR, tornado,
    inflowSpeed: inflow.speed * Math.min(mesoV / inflow.fullMesoSpeed, 1),
    rfdPos: [pos[0] - motion[0] * back, pos[1] - motion[1] * back],
    rfdSpeed: rfd * (slowest + (fastest - slowest) * draw(field, state, draws.rfdSpeed)),
    gustOffset: [
      background(field.backgroundU, friction.height) * time, background(field.backgroundV, friction.height) * time,
      -gusts.sinkSpeed * time,
    ],
    bend: tornado ? bendOf(field, state, tornado) : [straight, straight],
    vortices: tornado ? [calmed(tornado, small), ...small] : [],
    subvortices: small, pull: tornado ? pullOf(tornado, small) : [0, 0],
  };
}

/** Logarithmic wind profile near the ground: 0 at the ground, 1 from 50 m up. */
function frictionShare(z: number): number {
  const { height, roughness } = friction;
  return z >= height ? 1 : Math.log((z + roughness) / roughness) / Math.log((height + roughness) / roughness);
}

/** Speed over distance for a flow that has its highest speed, 1, at x = 1 and falls slowly, as 2 / x. */
function wideShare(xSquared: number): number {
  return 2 / (1 + xSquared);
}

/** Speed over distance for a flow that has its highest speed, 1, at x = 1 and almost none from x = 4. */
function compactShare(xSquared: number): number {
  return Math.exp((1 - xSquared) / 2);
}

/** Strength of the tornado at the height `z`: 1 up to the base, 0 from `fadeAbove` over it. */
function tornadoShare(z: number, base: number): number {
  return 1 - ease((z - base) / tornadoWind.fadeAbove);
}

/**
 * How far the axis of the tornado is at the height `z` from its foot, m, in one direction: `top` and `bend` are the parts of
 * `topOffset` and `bend` in it. The bows do not move the foot and the top. Above the base the axis is vertical.
 */
export function axisAt(z: number, base: number, top: number, bend: Bows): number {
  if (z >= base) return top;
  const share = z / base;
  if (bend === straight) return top * share;
  const angle = Math.PI * share;
  return top * share + bend[0] * Math.sin(angle) + bend[1] * Math.sin(2 * angle) + bend[2] * Math.sin(3 * angle);
}

/**
 * Writes the wind of the storm without the tornado and the gusts to `out`, m/s east and north. This is what carries the
 * precipitation. The place is relative to the ground, m, and `z` is not negative.
 */
export function stormWindAt(frame: WindFrame, east: number, north: number, z: number, out: Float64Array): void {
  const { field, pos, mesoR, rfdPos } = frame;
  const x = east - pos[0];
  const y = north - pos[1];
  const distanceSquared = x * x + y * y;
  const { full, top } = mesocycloneDepth;
  const turn = frame.mesoV / mesoR * angularShare(distanceSquared / mesoR ** 2)
    * Math.min(Math.max((top - z) / (top - full), 0), 1);
  const pull = frame.inflowSpeed / inflow.radius * wideShare(distanceSquared / inflow.radius ** 2) * (1 - ease(z / inflow.top));
  const rfdX = east - rfdPos[0];
  const rfdY = north - rfdPos[1];
  const push = frame.rfdSpeed / rearFlank.radius * compactShare((rfdX * rfdX + rfdY * rfdY) / rearFlank.radius ** 2)
    * (1 - ease(z / rearFlank.top));
  const slowed = frictionShare(z);
  const above = Math.max(z, friction.height); // the logarithm describes the wind below the height where it is 1
  out[0] = slowed * (background(field.backgroundU, above) - turn * y - pull * x + push * rfdX);
  out[1] = slowed * (background(field.backgroundV, above) + turn * x - pull * y + push * rfdY);
}

/** Writes the wind relative to the ground at `p`, m/s east, north and up, to `out`. Below the ground it is that at z = 0. */
export function windAt(frame: WindFrame, p: Vec3, out: Float64Array): void {
  const { field, pos, motion, gustOffset, tornado, bend, vortices, pull } = frame;
  const z = Math.max(p[2], 0);
  stormWindAt(frame, p[0], p[1], z, out);
  let u = at(out, 0);
  let v = at(out, 1);
  let w = 0;

  // Around the axis of the tornado the air moves along with it instead.
  let free = 1; // share of the storm in the wind
  if (tornado) {
    const { topOffset, rm, base } = tornado;
    const strength = tornadoShare(z, base);
    const leanX = axisAt(z, base, topOffset[0], bend[0]);
    const leanY = axisAt(z, base, topOffset[1], bend[1]);
    const inward = tornadoWind.inflowShare * Math.exp(-z / tornadoWind.inflowDepth);
    const rise = tornadoWind.updraftShare * Math.min(z / tornadoWind.updraftDepth, 1);
    const axisX = p[0] - pos[0] - leanX;
    const axisY = p[1] - pos[1] - leanY;
    const carried = Math.min(strength * tornado.vm / tornadoWind.carriedSpeed, 1)
      * Math.exp(-(axisX * axisX + axisY * axisY) / (tornadoWind.carriedRadius * rm) ** 2);
    free = 1 - carried;
    u = free * u + carried * motion[0];
    v = free * v + carried * motion[1];
    for (const vortex of vortices) {
      const dx = p[0] - vortex.east - leanX;
      const dy = p[1] - vortex.north - leanY;
      const speed = strength * vortex.vm;
      const rSquared = (dx * dx + dy * dy) / vortex.rm ** 2;
      const spin = speed / vortex.rm * angularShare(rSquared);
      u -= spin * (dy + inward * dx);
      v += spin * (dx - inward * dy);
      w += speed * rise * Math.exp(-rSquared);
    }
    // The axis is where the air moves along with the tornado, so the wind that the subvortices make there is left out, less and less toward their ring.
    const still = strength * Math.exp(-(axisX * axisX + axisY * axisY) / (subvortices.still * rm) ** 2);
    u -= still * (pull[1] + inward * pull[0]);
    v -= still * (inward * pull[1] - pull[0]);
  }

  const gust = free * Math.sqrt(u * u + v * v);
  const gustX = p[0] - gustOffset[0];
  const gustY = p[1] - gustOffset[1];
  const gustZ = z - gustOffset[2];
  out[0] = u + gust * gustShare(field.gusts.east, gustX, gustY, gustZ);
  out[1] = v + gust * gustShare(field.gusts.north, gustX, gustY, gustZ);
  out[2] = w;
}

/**
 * How far the tornado and its subvortices lower the pressure at `p`, Pa. The mesocyclone is not included. The tornado counts with its whole speed: the mean
 * wind on its ring, which makes most of the deficit, does not depend on the subvortices.
 */
export function pressureDeficitAt({ tornado, bend, subvortices: small }: WindFrame, p: Vec3): number {
  if (!tornado) return 0;
  const { topOffset, base } = tornado;
  const z = Math.max(p[2], 0);
  const strength = tornadoShare(z, base);
  const leanX = axisAt(z, base, topOffset[0], bend[0]);
  const leanY = axisAt(z, base, topOffset[1], bend[1]);
  let deficit = pressureDeficit(Math.hypot(p[0] - tornado.pos[0] - leanX, p[1] - tornado.pos[1] - leanY), strength * tornado.vm, tornado.rm);
  for (const { east, north, vm, rm } of small) {
    const dx = p[0] - east - leanX;
    const dy = p[1] - north - leanY;
    deficit += pressureDeficit(Math.sqrt(dx * dx + dy * dy), strength * vm, rm);
  }
  return deficit;
}
