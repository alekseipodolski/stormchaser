import { at, ease, interpolate } from '../atmosphere/numeric';
import type { DayIndices, Sounding, Vec2, Vec3 } from '../atmosphere/types';
import {
  anvil, clearSlot, cloudDensity, cloudDetail, cumulus, flankingLine, forwardFlank, mammatus, plates, rearFolds, tailCloud, tiers, tower, unevenStorm, wallCloud,
} from '../config/cloud';
import { precipitationAmount, precipitationMap } from '../config/precipitation';
import { tornadoStrength } from '../config/storm';
import { createCloudNoise, noiseChannels, noiseSize, readCloudNoise } from './cloud-noise';
import type { CloudNoise } from './cloud-noise';
import { finishMap, readMap, startMap } from './precipitation';
import type { PrecipitationField } from './precipitation';
import { randomAt, streams } from './random';
import type { StormState } from './types';

// The shape of the cloud, docs/SPEC.md section 10. All positions are [east, north, up] in m, in the frame of
// `StormState.pos`. The same formulas will run on the GPU: `CloudField` is what it needs once, `CloudFrame` once per step.
//
// The large shape is a distance to the surface of the cloud, m, negative inside. It is put together from simple bodies whose
// distance is known, with the minimum for a union and the maximum for an intersection, both rounded:
// I. Quilez, https://iquilezles.org/articles/distfunctions/ and https://iquilezles.org/articles/smin/ (cited from memory).
// Noise then moves the surface in and out by at most `cloudDetail.towerLumps`, so farther away there is no need to read it.

/** Where it rains with one speed of the mesocyclone, m from it: a capsule from [x, y] to [endX, endY]. */
interface RainArea {
  readonly x: number; readonly y: number;
  readonly endX: number; readonly endY: number;
  readonly radius: number;          // that covers all of the rain
  readonly heavyRadius: number;     // that covers the heavy rain
  readonly heavyX: number; readonly heavyY: number; // the middle of the heaviest rain
  readonly reach: number;           // from there to the farthest rain
  readonly behind: number;          // how far the rain reaches from [x, y] against the direction of the capsule
  readonly heavyBehind: number;     // the same for the heavy rain
}

/** What does not change during a run. */
export interface CloudField {
  readonly seed: number;
  readonly develops: boolean;       // false without an LFC: only a small cumulus
  readonly base: number;            // LCL, m
  readonly top: number;             // EL, m
  readonly overshoot: number;       // height of the dome over the anvil, m
  readonly lean: Vec2;              // of the tower, m sideways for every m up
  readonly rear: Vec2;              // unit vector against the motion of the storm
  readonly inflow: Vec2;            // unit vector to the side from which the warm air comes, where it does not rain
  readonly line: Vec2;              // unit vector from the tower along the flanking line
  readonly plates: number;          // how strong the plates are on this day, 0 to 1
  readonly scale: number;           // a low storm has smaller lumps and roundings, 0 to 1
  readonly anvilWind: Vec2;         // unit vector, relative to the storm at the EL
  readonly anvilSpeed: number;      // m/s
  readonly anvilThickness: number;  // m
  readonly groundWind: Vec2;        // at the EL relative to the ground, m/s: carries the detail of the anvil
  readonly rain: readonly RainArea[];   // for each of `forwardFlank.mesoSpeeds`; empty without an LFC
  readonly neck: number;            // how much the storm narrows to a neck under its anvil on this day, 0 to 1
  readonly steepness: number;       // the lowerings of the base change by at most this many m for every m of the way
  readonly slope: number;           // the same for the storm without them
  readonly noise: CloudNoise;
}

/** A lowering of the base: a cone cut off at its bottom. */
export interface Lowering {
  readonly east: number; readonly north: number;    // of its middle, relative to the ground, m
  readonly radius: number;          // at the bottom, m
  readonly bottom: number;          // m
}

/** The cloud at one moment. Lengths in m; what is not said to be relative to the ground is relative to the mesocyclone. */
export interface CloudFrame {
  readonly field: CloudField;
  readonly pos: Vec2;               // center of the mesocyclone, relative to the ground
  readonly bottom: number;          // of everything but the anvil and the lowerings; the LCL until the storm ends
  readonly ragged: number;          // how far the noise moves that bottom: little until the storm ends
  readonly edge: number;            // way inward to the full density of the tower: it gets softer when the storm ends
  readonly tower: { readonly x: number; readonly y: number; readonly radius: number; readonly top: number };    // the place is that at the LCL
  readonly line: Float64Array;      // x, y, radius and top for each tower of the flanking line
  /** The cloud over the rain: a cone that opens upward, drawn out along the forward flank. */
  readonly flank: {
    readonly x: number; readonly y: number; readonly length: number;    // its upwind end
    readonly along: Vec2;           // unit vector to the other end
    readonly radius: number;        // at the LCL
    readonly widening: number;      // outward for every m up
    readonly roof: number;          // how much wider than at the LCL its roof would be there: it goes in by `forwardFlank.roof.slope` for every m up
    readonly lid: number; readonly beyond: number; readonly steep: number; readonly columnX: number; readonly columnY: number; readonly columnRadius: number; readonly rounded: number;
    readonly bay: number;           // height of its roof at the side of the tower over the LCL: from there it goes up by `forwardFlank.bay.slope`
    readonly neck: number;          // how much narrower than at the LCL it is above the roof
    readonly behind: number;        // how far it reaches from its upwind end against `along`: behind the heavy rain there is only the anvil
    readonly heavyX: number; readonly heavyY: number;   // the heaviest rain, over which the underside is lowest
    readonly reach: number;         // from there to the farthest rain
    readonly rise: number;          // of the underside on this way
    readonly top: number;
    readonly shoulder: number;      // over which its side bends into its top
    readonly edge: number;          // way inward to its full density
  };
  readonly anvil: {
    readonly x: number; readonly y: number; readonly radius: number; readonly length: number;   // its upwind end
    readonly overRain: number;      // how far it reaches beyond the narrowest cloud over the rain
    readonly behind: number;        // the same as `flank.behind`
    readonly neck: number;          // over which it merges with the tower and the cloud over the rain
    readonly thickness: number; readonly density: number;
    readonly pouches: number;       // how strong its mammatus are, 0 to 1
    readonly merge: number;         // over which the tower and the cloud over the rain merge
    readonly folds: number;         // how much of the side of the cloud over the rain has `rearFolds` and mammatus, 0 to 1: with a neck it has heads
  };
  /** The waves of `unevenStorm`: how many radians each turns for every m east and north, and where it begins. How deep they cut into rim and roof, m. */
  readonly waves: { readonly each: readonly [Vec3, Vec3, Vec3]; readonly rim: number };
  /** The funnel belongs inside `radius` of this one, or of the collar once it has left it. */
  readonly wall: Lowering;
  readonly wallLumps: number;       // how far the noise moves the rim of `wall`
  readonly tierLumps: number;       // the same for the tiers of the base around it
  readonly wallTilt: number;        // how much lower the bottom of `wall` is at one side of its rim
  readonly wallSide: Vec2;          // unit vector to that side, which is also the wide one
  readonly collar: Lowering;        // around the top of the tornado. Without one it is hidden in the cloud
  /** From `wall` toward the heaviest rain. */
  readonly tail: {
    readonly along: Vec2;           // unit vector to the tip
    readonly length: number;
    readonly radius: number;        // half of its height at the wall cloud
    readonly full: number;          // the same once it is complete
    readonly height: number;        // of its middle there
    readonly depth: number;         // on which its sizes depend
    readonly bend: number;          // how far its tip is to the right, m
    readonly sway: number;          // the same for its middle, on top of that
    readonly rise: number;          // how much higher its tip is, m
    readonly arch: number;          // the same for its middle, on top of that
    readonly root: number;          // how many times farther it reaches up than down at the wall cloud
    readonly lumps: number;         // how far the noise moves its surface at most, m
  };
  readonly wallTop: number;         // height up to which both reach into the cloud
  readonly slot: {
    readonly radius: number; readonly halfWidth: number; readonly top: number;
    readonly middle: Vec2;          // unit vector to the middle of the arc
    readonly end: Vec2;             // cosine and sine of half its angle
  };
  readonly plates: number;          // how much of the lumps of the lower tower and the base is changed into plates, 0 to 1
  readonly towerTurn: Vec2;         // cosine and sine of how far the detail has turned
  readonly wallTurn: Vec2;
  readonly rise: number;            // how far the detail of the tower has climbed
  readonly drift: Vec2;             // how far the detail of the anvil has moved, relative to the ground
}

function unit(x: number, y: number, otherwise: Vec2): Vec2 {
  const length = Math.hypot(x, y);
  return length > 0.1 ? [x / length, y / length] : otherwise;
}

/** Fits a capsule to the rain at the ground, so that the cloud can be put over it. */
function rainArea(precipitation: PrecipitationField, mesoV: number): RainArea {
  const { rain: least, heavyRain, mesoRadius, margin } = forwardFlank;
  const { rain } = finishMap(startMap(precipitation, {
    time: 0, phase: 'organizing', phaseProgress: 0, cycle: 0, pos: [0, 0], motion: precipitation.motion, mesoV, mesoR: mesoRadius, rfd: 0,
    tornado: null,
  }));
  const { cells, spacing, west, south } = precipitationMap;
  const wet: { x: number; y: number; amount: number }[] = [];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const [x, y] = [west + column * spacing, south + row * spacing];
      const amount = readMap(rain, [x, y, 0]);
      if (amount >= least) wet.push({ x, y, amount });
    }
  }
  type Place = (typeof wet)[number];
  const mean = (value: (place: Place) => number) => wet.reduce((sum, place) => sum + value(place), 0) / wet.length;
  const total = mean(({ amount }) => amount ** 2);
  const heavyX = mean(({ x, amount }) => x * amount ** 2) / total;
  const heavyY = mean(({ y, amount }) => y * amount ** 2) / total;

  // The longest axis of the wet area, from its second moments.
  const [meanX, meanY] = [mean(({ x }) => x), mean(({ y }) => y)];
  const xx = mean(({ x }) => (x - meanX) ** 2);
  const yy = mean(({ y }) => (y - meanY) ** 2);
  const xy = mean(({ x, y }) => (x - meanX) * (y - meanY));
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const sign = Math.cos(angle) * meanX + Math.sin(angle) * meanY < 0 ? -1 : 1; // away from the mesocyclone
  const [ax, ay] = [sign * Math.cos(angle), sign * Math.sin(angle)];
  const along = ({ x, y }: Place) => x * ax + y * ay;
  const across = ({ x, y }: Place) => y * ax - x * ay;
  const highest = (value: (place: Place) => number) => Math.max(...wet.map(value));
  const [left, right] = [highest(across), -highest((place) => -across(place))];
  const [first, last] = [-highest((place) => -along(place)), highest(along)];
  const [half, middle] = [(left - right) / 2, (left + right) / 2];
  const start = Math.min(first + half, (first + last) / 2);
  const end = Math.max(last - half, (first + last) / 2);
  /** Radius that covers all places with at least this much rain. */
  const radiusFor = (limit: number) => margin + wet.filter(({ amount }) => amount >= limit)
    .reduce((most, place) => Math.max(most, capsule(along(place) - start, across(place) - middle, 0, end - start, 0)), 0);
  const behind = (limit: number) => margin + start - Math.min(...wet.filter(({ amount }) => amount >= limit).map(along), start);
  return {
    x: start * ax - middle * ay, y: start * ay + middle * ax,
    endX: end * ax - middle * ay, endY: end * ay + middle * ax,
    radius: radiusFor(least), heavyRadius: radiusFor(heavyRain), heavyX, heavyY,
    reach: margin + highest(({ x, y }) => Math.hypot(x - heavyX, y - heavyY)),
    behind: behind(least), heavyBehind: behind(heavyRain),
  };
}

/** Where it rains with the speed `mesoV`: linear between the known speeds. Below the lowest the area shrinks to nothing. */
function rainAt(rain: readonly RainArea[], mesoV: number): RainArea {
  const speeds = forwardFlank.mesoSpeeds;
  const found = speeds.findIndex((speed) => speed >= mesoV);
  const next = found < 0 ? speeds.length - 1 : found;
  const from = rain[Math.max(next - 1, 0)];
  const to = rain[next];
  const [low = 0, high = 1] = [speeds[next - 1] ?? 0, speeds[next]];
  if (!from || !to) {
    return { x: 0, y: 0, endX: 0, endY: 0, radius: hidden, heavyRadius: hidden, heavyX: 0, heavyY: 0, reach: 1, behind: hidden, heavyBehind: hidden };
  }
  const share = Math.min(mesoV / high, 1);
  const mix = (a: number, b: number) => a + (b - a) * Math.min((mesoV - low) / (high - low), 1);
  if (next === 0) {
    const shrunk = (value: number, limit: number) => limit + (value - limit) * share;
    return {
      ...to, x: shrunk(to.x, to.heavyX), y: shrunk(to.y, to.heavyY), endX: shrunk(to.endX, to.heavyX), endY: shrunk(to.endY, to.heavyY),
      radius: shrunk(to.radius, hidden), heavyRadius: shrunk(to.heavyRadius, hidden),
      behind: shrunk(to.behind, hidden), heavyBehind: shrunk(to.heavyBehind, hidden),
    };
  }
  return {
    x: mix(from.x, to.x), y: mix(from.y, to.y), endX: mix(from.endX, to.endX), endY: mix(from.endY, to.endY),
    radius: mix(from.radius, to.radius), heavyRadius: mix(from.heavyRadius, to.heavyRadius),
    heavyX: mix(from.heavyX, to.heavyX), heavyY: mix(from.heavyY, to.heavyY), reach: mix(from.reach, to.reach),
    behind: mix(from.behind, to.behind), heavyBehind: mix(from.heavyBehind, to.heavyBehind),
  };
}

/** Prepares the cloud of a run. It takes about 0.3 s, most of them for the maps of the rain. */
export function createCloudField(sounding: Sounding, indices: DayIndices, precipitation: PrecipitationField, seed: number): CloudField {
  const { lcl, el, lfc, cape, motion, srh3 } = indices;
  const develops = lfc !== null && el !== null;
  const top = develops ? el : lcl + cumulus.depth;
  const windAt = (z: number): Vec2 => [interpolate(z, sounding.z, sounding.u), interpolate(z, sounding.z, sounding.v)];
  /** Mean wind of a layer relative to the storm. */
  const layerWind = (from: number, to: number): Vec2 => {
    let [x, y] = [0, 0];
    const heights = 41;
    for (let i = 0; i < heights; i++) {
      const [u, v] = windAt(from + (to - from) * i / (heights - 1));
      x += (u - motion[0]) / heights;
      y += (v - motion[1]) / heights;
    }
    return [x, y];
  };

  // The greatest speed that buoyancy alone can give the parcel. A weak updraft leans with the wind, a strong one is nearly
  // upright: L. R. Lemon (1977), NOAA Technical Memorandum NWS NSSFC-1, section 3,
  // https://repository.library.noaa.gov/view/noaa/6443/noaa_6443_DS1.pdf.
  const updraft = Math.max(Math.sqrt(2 * cape), 1);
  const [towerU, towerV] = layerWind(lcl, top);
  const lean = Math.min(tower.leanShare / updraft, tower.maxLean / Math.max(Math.hypot(towerU, towerV), 0.1));

  const [ax, ay] = precipitation.inflow;
  const rear = unit(-motion[0], -motion[1], [-ax, -ay]);
  const [topU, topV] = windAt(top);
  const anvilU = topU - motion[0];
  const anvilV = topV - motion[1];
  const thickness = Math.min(anvil.thickness, anvil.thicknessShare * (top - lcl));
  const leaning = Math.hypot(lean * towerU, lean * towerV);
  const rain = develops ? forwardFlank.mesoSpeeds.map((mesoV) => rainArea(precipitation, mesoV)) : [];
  const stretched = (leaning + Math.sqrt(leaning ** 2 + 4)) / 2; // by a shear
  const undersides = rain.map(({ reach }) => Math.hypot(1, 2 * forwardFlank.rise * (top - lcl) / reach));
  return {
    seed, develops,
    base: lcl,
    top,
    overshoot: Math.min(tower.overshootShare * updraft / tower.stability, tower.maxOvershoot),
    lean: [lean * towerU, lean * towerV],
    plates: plates.least + (1 - plates.least) * clamp((srh3 - plates.helicity[0]) / (plates.helicity[1] - plates.helicity[0]), 0, 1),
    scale: Math.min((top - lcl) / cloudDetail.fullDepth, 1),
    rear,
    inflow: unit(ax, ay, [-rear[0], -rear[1]]),
    line: unit(rear[0] + ay, rear[1] - ax, rear), // between the rear and the right of the inflow, away from the rain
    anvilWind: unit(anvilU, anvilV, [1, 0]),
    anvilSpeed: Math.hypot(anvilU, anvilV),
    anvilThickness: thickness,
    groundWind: [topU, topV],
    rain,
    neck: neckOf(top - lcl, rain.at(-1), unit(anvilU, anvilV, [1, 0])),
    steepness: Math.max(leastSteepness, stretched),
    // The way to the rim is level and that to the underside upright, so their slopes add up like the sides of a right triangle.
    slope: Math.max(stretched, Math.hypot(1, 2 * thickness / anvil.edge + thickness / anvil.thinning), ...undersides),
    noise: createCloudNoise(seed),
  };
}

/** `CloudField.neck`, from the height of the storm, the rain of its strongest time and the wind that carries the anvil. */
function neckOf(depth: number, rain: RainArea | undefined, [wx, wy]: Vec2): number {
  if (!rain) return 0;
  const { neckDepths: [low, high], neckAlong: [across, along] } = forwardFlank;
  const [rx, ry] = unit(rain.endX - rain.x, rain.endY - rain.y, [wx, wy]);
  return ease((depth - low) / (high - low)) * ease((rx * wx + ry * wy - across) / (along - across));
}

/** The same for the lopsided rim of the wall cloud: the slope inward where it is widest. */
const leastSteepness = 1 + wallCloud.lopsided[0] + 2 * wallCloud.lopsided[1];

/**
 * The flanking line. New towers appear at its far end, grow, and move into the main tower, where they are lost to sight. So
 * they pass from one place of the array to the next without a jump.
 */
function flankingTowers({ seed, base, top, line }: CloudField, middle: Vec2, mesoR: number, presence: number, time: number): Float64Array {
  const { towers, length, period, height, heightSpread, radius: [least, most], growth } = flankingLine;
  const values = new Float64Array(towers * 4);
  const passed = Math.floor(time / period);
  const share = time / period - passed;
  for (let i = 0; i < towers; i++) {
    const way = (i + 1 - share) / towers; // 1 at the far end, 0 in the main tower
    const grown = presence * ease((1 - way) / growth);
    const smaller = heightSpread * randomAt(seed, streams.cloud, passed + i, 0, 0, 1);
    values.set([
      middle[0] + line[0] * way * length, middle[1] + line[1] * way * length,
      hidden + ((least + (most - least) * (1 - way)) * mesoR - hidden) * grown,
      base + (top - base) * height * (1 - smaller) * (1 - way) * presence,
    ], i * 4);
  }
  return values;
}

/** Radius of a body that is not there, m, so small that the noise does not make a cloud of it. */
const hidden = -cloudDetail.towerLumps - 500; // the roundings make a body up to a few hundred meters larger

function turned(angle: number): Vec2 {
  return [Math.cos(angle), Math.sin(angle)];
}

/** Everything about the cloud that depends on the time but not on the place. Needed once per step of the storm. */
export function cloudFrame(field: CloudField, state: StormState): CloudFrame {
  const { base, develops, rear, lean } = field;
  const { time, phase, phaseProgress, pos, mesoV, mesoR, rfd, tornado } = state;
  const depth = field.top - base;

  // How far the tower has grown, and how much of the storm is left at its end. `mesoV` tells whether a new cycle follows.
  const growing = phase === 'tower';
  const progress = growing ? phaseProgress : 1;
  const grown = progress * (2 - progress);
  const rain = ease(mesoV / precipitationAmount.fullMesoSpeed); // the same share that the precipitation has
  let life = growing ? 1 : rain;
  if (!develops) life = phase === 'decay' ? 1 - ease(phaseProgress) : 1;

  const fullTop = develops ? field.top + field.overshoot * life - (1 - life) * field.anvilThickness : field.top;
  const start = tower.startDepth;
  const towerRadius = develops ? tower.radius * mesoR : cumulus.radius;
  const ahead = develops ? tower.ahead * mesoR : 0;
  const middle: Vec2 = [-rear[0] * ahead, -rear[1] * ahead];
  const towerTop = base + start + (fullTop - base - start) * grown * (develops ? 1 : life);

  // The anvil opens when the tower comes near the EL and then grows with time.
  const opened = develops ? ease((grown - anvil.opening) / (1 - anvil.opening)) : 0;
  const age = Math.max(time - anvil.start, 0);
  const way = field.anvilSpeed * age / anvil.maxLength;
  const kept = anvil.remnant + (1 - anvil.remnant) * life;
  const reach = tower.radius * mesoR + anvil.spread + anvil.ageSpread * (1 - Math.exp(-age / anvil.ageTime));
  const drift = field.anvilSpeed * anvil.drift * opened;

  const left = develops ? Math.sqrt(Math.sqrt(rain)) : 0;
  // At the end of the storm the cloud dissolves from below, and only the anvil stays.
  const bottom = base + (develops && !growing ? 1 - left : 0) * (depth - field.anvilThickness / 2);

  // The rain depends only on `mesoV`, and so does the cloud over it.
  const wet = rainAt(field.rain, mesoV);
  const flankTop = Math.min(field.top - field.anvilThickness / 2, towerTop);
  const flankDepth = Math.max(flankTop - base, 1);
  const { heavyHeight, fullHeight } = forwardFlank;
  const towerEdge = cloudDensity.towerEdge * Math.max(field.scale, cloudDensity.leastScale);
  const flankEdge = Math.max(cloudDensity.flankEdge * field.scale, towerEdge);
  const widening = (wet.radius - wet.heavyRadius) / ((fullHeight - heavyHeight) * flankDepth);

  const narrowest = wet.heavyRadius - (wet.radius - wet.heavyRadius) * heavyHeight / (fullHeight - heavyHeight);

  const [begins, complete] = forwardFlank.neckSpeeds;
  const necked = field.neck * opened * ease(age / forwardFlank.neckTime) * ease((mesoV - begins) / (complete - begins));

  const { column } = forwardFlank;
  const toHeavy = unit(wet.heavyX - middle[0], wet.heavyY - middle[1], [1, 0]);
  const mixed = (cone: number, own: number) => cone + (own - cone) * necked;
  const rounded = necked ** 3; // the column gets short last, when the anvil already covers the rain
  const columnWidening = mixed(widening, column.widening);
  const besideRain = anvil.overRain * (wet.radius - wet.heavyRadius);
  const anvilOverRain = besideRain + (wet.radius - narrowest + anvil.overhang - besideRain) * necked;

  let lowered = 0;
  if (phase === 'organizing') lowered = ease(phaseProgress);
  else if (phase === 'decay') lowered = 1 - ease(phaseProgress);
  else if (phase !== 'tower') lowered = 1;
  if (!develops) lowered = 0;
  const drop = (1 - tornadoStrength.baseShare) * base;
  const wallRadius = Math.max(wallCloud.radius * mesoR, wallCloud.aroundTornado * (tornado?.rm ?? 0));
  // Hidden in the cloud until it is lowered: there it has to be deeper than the rounding of the union.
  const lowering = (share: number) => bottom + wallCloud.merge * (1 - share) - drop * share;
  const ragged = cloudDetail.baseLumps + (cloudDetail.endLumps * field.scale - cloudDetail.baseLumps) * (bottom - base) / depth;
  const uneven = unevenWall(tornado?.rm ?? 0);
  const rimLumps = Math.min(wallCloud.lumps, wallCloud.lumpsShare * drop);
  const wallLumps = Math.max(rimLumps * uneven, cloudDetail.baseLumps);
  const top = tornado ? tornado.topOffset : ([0, 0] as const);

  const tailDepth = Math.min(drop, tailCloud.depth);
  const own = tailOfStorm(field.seed, time);
  const tailLength = tailCloud.length * (1 + own.length) * mesoR;
  const tailFull = tailCloud.halfHeight * (1 + own.thickness) * tailDepth;
  const tailHeight = lowering(lowered) + (tailCloud.height + own.height) * tailDepth;

  const { from, to } = clearSlot;
  const degree = Math.PI / 180;
  const half = (to - from) * rfd * degree / 2;
  const middleAngle = Math.atan2(rear[1], rear[0]) + from * degree + half;
  // Around a wide tornado its inner edge stays beside the wall cloud, or it would lay bare the flat top of that one. The outer edge stays.
  const besideWall = (wallRadius - wallCloud.radius * mesoR) / 2;
  const slotDepth = Math.min(clearSlot.depth, clearSlot.depthShare * depth) + clearSlot.edge;

  return {
    field, pos, bottom,
    edge: towerEdge + (flankEdge - towerEdge) * (bottom - base) / depth,
    ragged,
    tower: {
      x: middle[0], y: middle[1], top: towerTop,
      radius: towerRadius * (tower.startRadius + (1 - tower.startRadius) * ease(progress)),
    },
    line: flankingTowers(field, middle, mesoR, develops ? ease(mesoV / flankingLine.fullMesoSpeed) : 0, time),
    flank: {
      x: wet.x, y: wet.y, length: Math.hypot(wet.endX - wet.x, wet.endY - wet.y), along: unit(wet.endX - wet.x, wet.endY - wet.y, [1, 0]),
      radius: narrowest, widening: columnWidening, steep: Math.hypot(1, columnWidening),
      columnX: middle[0] + column.toRain * toHeavy[0], columnY: middle[1] + column.toRain * toHeavy[1],
      columnRadius: column.radius * field.scale, rounded,
      lid: forwardFlank.sheet.height * field.scale, beyond: forwardFlank.sheet.wide * necked, behind: wet.heavyBehind + forwardFlank.youngBehind * (1 - necked),
      roof: (widening + forwardFlank.roof.slope) * (1 - (1 - forwardFlank.roof.from) * necked) * flankDepth,
      bay: forwardFlank.bay.height * field.scale * necked + flankDepth * (1 - necked), neck: (1 - forwardFlank.neck) * Math.max(narrowest, 0),
      heavyX: wet.heavyX, heavyY: wet.heavyY, reach: wet.reach,
      rise: (1 - (1 - forwardFlank.sheet.even) * necked) * forwardFlank.rise * flankDepth ** 2 / Math.max(field.top - field.anvilThickness / 2 - base, 1),
      top: flankTop,
      shoulder: forwardFlank.shoulder * flankDepth,
      edge: clamp(cloudDensity.thinEdge * flankDepth, towerEdge, flankEdge),
    },
    anvil: {
      x: middle[0] + lean[0] * depth + field.anvilWind[0] * drift,
      y: middle[1] + lean[1] * depth + field.anvilWind[1] * drift,
      radius: hidden + (reach - hidden) * opened,
      length: anvil.maxLength * (1 - Math.exp(-way)) * opened,
      overRain: hidden - anvil.edge + (anvilOverRain + anvil.edge - hidden) * opened,
      behind: wet.behind + anvil.overhang + forwardFlank.youngBehind * (1 - necked),
      neck: anvil.flare * field.scale * (1 - necked) + anvil.neck * (depth - field.anvilThickness) * necked,
      thickness: field.anvilThickness * kept * (anvil.newThickness + (1 - anvil.newThickness) * opened),
      density: cloudDensity.anvil * kept,
      folds: 1 - necked,
      merge: flankingLine.merge + (forwardFlank.toTower - flankingLine.merge) * necked,
      pouches: opened * ease((age - mammatus.from[0]) / (mammatus.from[1] - mammatus.from[0])),
    },
    waves: {
      each: [waveOf(field.seed, 0, time), waveOf(field.seed, 1, time), waveOf(field.seed, 2, time)],
      rim: unevenStorm.rim.depth * necked,
    },
    wall: { east: pos[0], north: pos[1], radius: wallRadius, bottom: lowering(lowered) },
    wallLumps,
    tierLumps: ragged + Math.max(wallLumps - ragged, 0) * tiers.lumps * lowered,
    wallTilt: Math.min(wallCloud.tilt * drop, wallCloud.mostTilt) * uneven,
    wallSide: turned(cloudDetail.wallTurn * time + 2 * Math.PI * randomAt(field.seed, streams.cloud, 0, 0, 0, 2)),
    collar: {
      east: pos[0] + top[0], north: pos[1] + top[1],
      radius: Math.min(Math.max(wallCloud.collarRadius * (tornado?.rm ?? 0), wallCloud.minCollar), wallRadius),
      bottom: lowering(ease((tornado?.vm ?? 0) / wallCloud.collarSpeed)),
    },
    tail: {
      along: unit(wet.heavyX, wet.heavyY, [-rear[0], -rear[1]]),
      length: tailLength,
      // While it is hidden in the cloud it has to be smaller than nothing, or it would show where the slot opens.
      radius: develops ? tailFull * lowered - tailCloud.hidden * (1 - lowered) : hidden,
      full: tailFull,
      height: tailHeight,
      bend: (tailCloud.bend + own.bend) * tailLength,
      sway: own.sway * tailLength,
      rise: (tailCloud.rise + own.rise) * tailDepth,
      arch: own.arch * tailDepth,
      root: Math.max((bottom + tailCloud.root.above - tailHeight) / tailFull, 1),
      depth: tailDepth,
      // Of the rim as it is without a wide tornado: that one calms the wall cloud around it, and the tail is beside it.
      lumps: ragged + Math.max(rimLumps - ragged, 0) * tailCloud.lumps,
    },
    plates: develops ? field.plates * ease((mesoV - plates.mesoSpeeds[0]) / (plates.mesoSpeeds[1] - plates.mesoSpeeds[0])) : 0,
    wallTop: develops ? Math.min(bottom + wallCloud.above, towerTop) : base - tower.radius * mesoR, // far below: none
    slot: {
      radius: clearSlot.distance * mesoR + besideWall,
      halfWidth: clearSlot.halfWidth * mesoR * (clearSlot.startWidth + (1 - clearSlot.startWidth) * rfd) - besideWall,
      top: bottom - clearSlot.edge + slotDepth * rfd * (clearSlot.deepening + (1 - clearSlot.deepening) * rfd),
      middle: turned(middleAngle),
      end: turned(half),
    },
    towerTurn: turned(cloudDetail.towerTurn * time),
    wallTurn: turned(cloudDetail.wallTurn * time),
    rise: cloudDetail.rise * time,
    drift: [field.groundWind[0] * time, field.groundWind[1] * time],
  };
}

/** One of the waves of `unevenStorm` in this storm now. */
function waveOf(seed: number, i: 0 | 1 | 2, time: number): Vec3 {
  const { lengths, directions, period } = unevenStorm;
  const [cosine, sine] = turned(directions[i] * Math.PI / 180);
  const turn = 2 * Math.PI / lengths[i];
  const start = randomAt(seed, streams.cloud, i, 0, 0, 4) + (i + 1) * time / period;
  return [turn * cosine, turn * sine, 2 * Math.PI * (start - Math.floor(start))];
}

type TailOfStorm = Readonly<Record<keyof typeof tailCloud.varies, number>>;

/** How the tail cloud of this storm differs from that of `tailCloud` now, at most by `varies` in both directions. */
function tailOfStorm(seed: number, time: number): TailOfStorm {
  const { varies, moves, periods: [shortest, longest] } = tailCloud;
  const drawn = (i: number, which: number) => randomAt(seed, streams.cloud, i, which, 0, 3);
  return Object.fromEntries(Object.entries(varies).map(([name, most], i) => {
    const period = shortest + (longest - shortest) * drawn(i, 1);
    return [name, most * ((1 - moves) * (2 * drawn(i, 0) - 1) + moves * Math.sin(2 * Math.PI * (time / period + drawn(i, 2))))];
  })) as TailOfStorm;
}

/** How tilted and torn the wall cloud is around a tornado with this `rm`, m, as a share of what it is around a thin one. */
export function unevenWall(rm: number): number {
  const [begins, ends] = wallCloud.calmed;
  return 1 - ease((rm - begins) / (ends - begins));
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(Math.max(value, lowest), highest);
}

/** The smaller value, rounded where the two are closer than `width`: there up to width / 4 less. */
function join(a: number, b: number, width: number): number {
  const near = Math.max(width - Math.abs(a - b), 0);
  return Math.min(a, b) - near * near / (4 * width);
}

/** The waves of `unevenStorm` at a place relative to the mesocyclone, -1 to 1. */
function wavesAt({ each: [a, b, c] }: CloudFrame['waves'], x: number, y: number): [number, number, number] {
  return [Math.sin(a[0] * x + a[1] * y + a[2]), Math.sin(b[0] * x + b[1] * y + b[2]), Math.sin(c[0] * x + c[1] * y + c[2])];
}

/** How much of a cut of `unevenStorm` there is where its waves have these values, 0 to 1. */
function cutBy(shares: readonly [number, number, number], first: number, second: number, third: number): number {
  return 0.5 + 0.5 * (shares[0] * first + shares[1] * second + shares[2] * third);
}

/** The larger value, rounded in the same way. */
function cut(a: number, b: number, width: number): number {
  return -join(-a, -b, width);
}

/**
 * Horizontal distance to a circle that has been drawn out along x to `length` and has grown by `widening` for every meter of
 * that way. Uneven capsule, https://iquilezles.org/articles/distfunctions2d/.
 */
function capsule(x: number, y: number, radius: number, length: number, widening: number): number {
  const across = Math.abs(y);
  const cosine = Math.sqrt(1 - widening * widening);
  const along = x * cosine + across * widening;
  if (along <= 0) return Math.hypot(x, y) - radius;
  if (along >= cosine * length) return Math.hypot(x - length, y) - radius - widening * length;
  return across * cosine - x * widening - radius;
}

/** Distance to the rim of the anvil seen from above, m, negative inside, at a place east and north of the mesocyclone. */
export function anvilRimAt({ field: { anvilWind: [wx, wy] }, anvil: top, flank, waves }: CloudFrame, x: number, y: number): number {
  const [anvilX, anvilY, flankX, flankY] = [x - top.x, y - top.y, x - flank.x, y - flank.y];
  const [fx, fy] = flank.along;
  const along = flankX * fx + flankY * fy;
  const core = capsule(along, flankY * fx - flankX * fy, flank.radius, flank.length, 0);
  const overRain = cut(core - top.overRain, -along - top.behind, anvil.corner);
  const downwind = anvilX * wx + anvilY * wy;
  return Math.min(capsule(downwind, anvilY * wx - anvilX * wy, top.radius, top.length, anvil.widening), overRain)
    + waves.rim * (1 - ease(downwind / anvil.farDown)) * cutBy(unevenStorm.rim.shares, ...wavesAt(waves, x, y));
}

/** Distance to a lowering, which reaches up into the cloud. `away` is the distance from its axis. */
function loweringDistance({ radius, bottom }: Lowering, top: number, away: number, z: number): number {
  const { slope, widest } = wallCloud;
  const side = (away - radius - Math.min(slope * Math.max(z - bottom, 0), widest)) / Math.sqrt(1 + slope * slope);
  return Math.max(cut(side, bottom - z, 100), z - top);
}

/** Distance to the wall cloud, which is lopsided. */
function wallDistance({ wall, wallTilt, wallSide: [sx, sy], wallTop }: CloudFrame, east: number, north: number, z: number): number {
  const [once, twice] = wallCloud.lopsided;
  const x = east - wall.east;
  const y = north - wall.north;
  const away = Math.hypot(x, y);
  const within = Math.max(away, wall.radius);
  const along = (x * sx + y * sy) / within;
  const across = (y * sx - x * sy) / within;
  const wider = wall.radius * (once * along + twice * (along * along - across * across));
  return loweringDistance(wall, wallTop, away - wider, z + wallTilt * along * Math.min(away / wall.radius, 1));
}

function collarDistance({ collar, wallTop }: CloudFrame, east: number, north: number, z: number): number {
  return loweringDistance(collar, wallTop, Math.hypot(east - collar.east, north - collar.north), z);
}

/** Where a place is along the tail cloud: m from the rim of the wall cloud, and m to the left of its bent middle line. */
function alongTail({ wall, tail }: CloudFrame, east: number, north: number): Vec2 {
  const x = east - wall.east;
  const y = north - wall.north;
  const [ax, ay] = tail.along;
  const way = x * ax + y * ay - wall.radius;
  const share = clamp(way / tail.length, 0, 1);
  return [way, y * ax - x * ay + tail.bend * share * share + 4 * tail.sway * share * (1 - share)];
}

/** Height of the middle of the tail cloud at a share of its way, m. */
const tailMiddle = ({ height, rise, arch }: CloudFrame['tail'], share: number) => height + rise * share + 4 * arch * share * (1 - share);

/** Half the height of the tail cloud at a share of its way, m. Less than 0 at its end, where only its lumps are left, and while it is hidden. */
function tailSize({ radius, full }: CloudFrame['tail'], share: number): number {
  const { evenly, from, torn } = tailCloud.thinner;
  return radius - full * (evenly * share + torn * ease((share - from) / (1 - from)));
}

/** How far the lumps move the surface of the tail cloud at a share of its way, m. */
function lumpsOnTail({ tail }: CloudFrame, share: number): number {
  const { lumpsOfSize, scraps: [fewest, most] } = tailCloud;
  return Math.min(tail.lumps, Math.max(tailSize(tail, share), 0) * lumpsOfSize + fewest + (most - fewest) * share);
}

/** Distance to the tail cloud. It is flat: sideways the distance counts less, so there it is shorter than it could be. */
function tailDistance(frame: CloudFrame, east: number, north: number, z: number): number {
  const { halfWidth, halfHeight, into, climb, root } = tailCloud;
  const { wall, tail } = frame;
  const flatness = halfHeight / halfWidth;
  const [way, across] = alongTail(frame, east, north);
  const within = clamp(way, -into * wall.radius, tail.length);
  const share = Math.max(within, 0) / tail.length;
  const up = z - tailMiddle(tail, share) + climb * Math.min(within, 0);
  const atRoot = Math.max(1 - share / root.reach, 0);
  return Math.hypot(
    across * flatness / (1 + root.wider * atRoot), (way - within) * flatness, up > 0 ? up / (1 + (tail.root - 1) * atRoot) : up,
  ) - tailSize(tail, share);
}

/** Positions in the output of `cloudShapeAt`. */
export const cloudShape = { distance: 0, lumps: 1, edge: 2, density: 3, spread: 4, tail: 5, pouches: 6 } as const;

/**
 * Writes the large shape at a place relative to the ground to `out`, which needs 7 places. No noise is read.
 *
 * - `distance`: to the smooth surface, m, negative inside. Not exact, but not too large by more than `steepness`.
 * - `lumps`: how far the noise moves the surface here, m. If the distance is larger, there is no cloud.
 * - `edge`: way from the surface inward to the full density, m.
 * - `density`: that density, 0 to 1.
 * - `spread`: 0 where the detail is that of the tower, 1 where it is that of the anvil and the rain cloud.
 * - `tail`: 1 where the detail under the base is that of the tail cloud.
 * - `pouches`: 1 where the detail of the anvil is that of its mammatus, -1 where it is that of `rearFolds`.
 *
 * Returns how much nearer than `distance` a cloud without the cuts of `unevenStorm` and without `anvil.rainFlare` could be, m. `slope` holds for that one.
 */
export function cloudShapeAt(frame: CloudFrame, east: number, north: number, z: number, out: Float64Array): number {
  const { field, pos, bottom, ragged, tower: main, line, flank, anvil: top, slot, waves } = frame;
  const x = east - pos[0];
  const y = north - pos[1];

  // The tower and the flanking line.
  const up = z - field.base;
  const side = Math.hypot(x - main.x - field.lean[0] * up, y - main.y - field.lean[1] * up) - main.radius;
  let upright = cut(side, z - main.top, tower.shoulder * main.radius);
  const mainTower = upright;
  for (let i = 0; i < line.length; i += 4) {
    const radius = at(line, i + 2);
    const dz = z - clamp(z, bottom, Math.max(at(line, i + 3) - radius, bottom));
    const dx = x - at(line, i);
    const dy = y - at(line, i + 1);
    upright = join(upright, cut(Math.sqrt(dx * dx + dy * dy + dz * dz) - radius, bottom - z, flankingLine.foot), flankingLine.merge);
  }

  // The cloud over the rain, a cone that opens upward. Its underside is lowest over the heaviest rain.
  const { along: [fx, fy], heavyX, heavyY, reach } = flank;
  const flankX = x - flank.x;
  const flankY = y - flank.y;
  const alongFlank = flankX * fx + flankY * fy;
  const core = capsule(alongFlank, flankY * fx - flankX * fy, flank.radius, flank.length, 0);
  const away = Math.min(((x - heavyX) ** 2 + (y - heavyY) ** 2) / reach ** 2, 1);
  const underside = flank.rise * away + cloudDetail.flankLumps * field.scale - up;
  const { bumps, ragged: rugged } = forwardFlank.sheet;
  const round = Math.hypot(x - flank.columnX, y - flank.columnY) - flank.columnRadius;
  const column = (core + (round - core) * flank.rounded - flank.widening * up) / flank.steep;
  const long = Math.sin(x / 2300 + y / 3100);
  const uneven = 0.6 * long + 0.4 * Math.sin(y / 900 - x / 1300);
  const sheetOnly = cut((core - flank.beyond - rugged * long) / 1.5, up - flank.lid - bumps * uneven, 700);
  const sides = cut(cut(join(column, sheetOnly, forwardFlank.toTower), -alongFlank - flank.behind, forwardFlank.corner), underside,
    Math.max(700 * (1 - top.folds), 1));
  const rainy = cut(sides, z - flank.top, flank.shoulder);

  // The anvil. It is flat above and gets thinner from below toward the rim and downwind.
  const [wx, wy] = field.anvilWind;
  const anvilX = x - top.x;
  const anvilY = y - top.y;
  const downwind = anvilX * wx + anvilY * wy;
  // It also covers the cloud over the rain, which it comes from, and all of the rain.
  const overRain = cut(core - top.overRain, -alongFlank - top.behind, anvil.corner);
  const smoothRim = join(capsule(downwind, anvilY * wx - anvilX * wy, top.radius, top.length, anvil.widening), overRain, anvil.edge);
  const farDown = ease(downwind / anvil.farDown);
  const most = top.thickness / (1 + Math.max(downwind, 0) / anvil.thinning);
  const flatAt = (toRim: number) => {
    const within = clamp(-toRim / anvil.edge, 0, 1);
    return Math.max(toRim, z - field.top, field.top - most * within * (2 - within) - z);
  };
  // Far from the anvil its rounding toward the body does not reach the surface, and deep inside the rim the anvil is as thick as it gets: there the waves
  // would change nothing.
  const smoothFlat = flatAt(smoothRim);
  const isAtRim = waves.rim > 0 && smoothFlat < top.neck + cloudDetail.towerLumps && smoothRim > -anvil.edge - waves.rim;
  const rim = isAtRim ? smoothRim + waves.rim * (1 - farDown) * cutBy(unevenStorm.rim.shares, ...wavesAt(waves, x, y)) : smoothRim;
  const inward = clamp(-rim / anvil.edge, 0, 1);
  const flat = isAtRim ? flatAt(rim) : smoothFlat;
  const slack = flat - smoothFlat;

  // The clear slot is cut out of everything but the anvil and the lowerings. Arc: iquilezles.org/articles/distfunctions2d/.
  const [mx, my] = slot.middle;
  const [cosine, sine] = slot.end;
  const forward = x * mx + y * my;
  const sideways = Math.abs(y * mx - x * my);
  const gap = Math.max((cosine * sideways > sine * forward
    ? Math.hypot(forward - cosine * slot.radius, sideways - sine * slot.radius)
    : Math.abs(Math.hypot(x, y) - slot.radius)) - slot.halfWidth, z - slot.top);

  // With a neck they grow together: with the short rounding the sky was seen through small holes between them.
  let body = join(upright, rainy, top.merge);
  body = cut(body, bottom - z, 100);
  body = cut(body, -gap, clearSlot.edge);
  const toWall = wallDistance(frame, east, north, z);
  // How far this place belongs to the rim of the wall cloud: not where the base is as near as that.
  const [middle, outer] = wallCloud.lumpsFrom;
  const toTail = tailDistance(frame, east, north, z);
  const torn = ease((body - toWall) / wallCloud.merge) * ease((Math.hypot(x, y) / frame.wall.radius - middle) / (outer - middle));
  const inTail = ease((Math.min(body, toWall) - toTail) / tailCloud.blend);
  body = join(body, join(toWall, collarDistance(frame, east, north, z), wallCloud.merge), wallCloud.merge);
  body = join(body, toTail, tailCloud.merge);

  // The heads of the tower go on until it is inside the cloud over the rain, and fade out along the surface of that one.
  const flare = anvil.flare * field.scale;
  const rounding = flare + (top.neck - flare) * ease((field.top - z) / anvil.neckFrom);
  const joined = join(body, flat, rounding);
  const soft = ease((Math.min(body, flat) - joined) / anvil.neckSoft) * (1 - top.folds);
  const spread = Math.max(clamp(0.5 + (upright - Math.min(rainy + cloudDetail.mix, flat)) / (2 * cloudDetail.mix), 0, 1), soft);
  const icy = clamp(0.5 + (rainy - flat) / (2 * cloudDetail.mix), 0, 1);
  const sheet = cloudDensity.flank + (top.density - cloudDensity.flank) * icy;
  const { towerLumps, lowLumps, flankLumps, anvilLumps, billows, billowLumps, billowReach, billowDepth, baseDepth } = cloudDetail;
  // Next to the tower the anvil still billows. Farther out it is smooth and drawn out to streaks.
  const [rough, calmed] = cloudDetail.flankCalm;
  const smooth = Math.max(icy, ease((up / Math.max(flank.top - field.base, 1) - rough) / (calmed - rough)));
  // The anvil has mammatus where it is thick enough, and the side of the cloud over the rain, which reaches farther to the rear, has lower ones below its rim.
  const { height: [begin, full, less, end], share: ofThem } = mammatus.overRain;
  const upSide = up / Math.max(flank.top - field.base, 1);
  const onSide = ofThem * top.folds * ease((upSide - begin) / (full - begin)) * (1 - ease((upSide - less) / (end - less)));
  const [lowest, whole] = mammatus.underAnvil;
  const onAnvil = ease((inward - mammatus.rim[0]) / (mammatus.rim[1] - mammatus.rim[0])) * Math.max(icy, ease((upSide - lowest) / (whole - lowest)));
  const hanging = Math.max(onSide, onAnvil) * ease((field.top - z - mammatus.under[0]) / (mammatus.under[1] - mammatus.under[0]));
  // Not on the rim of the anvil itself: it is so thin that the folds would split it.
  const toRear = top.folds * (1 - icy) * (1 - ease((downwind / Math.max(top.radius, 1) - rearFolds.from[0]) / (rearFolds.from[1] - rearFolds.from[0])));
  const folded = toRear * ease((upSide - rearFolds.height[0]) / (rearFolds.height[1] - rearFolds.height[0]));
  const pouches = top.pouches * (hanging * (1 - toRear) - folded) * ease((upright - mammatus.besides[0]) / (mammatus.besides[1] - mammatus.besides[0]));
  const [mammatusShare, foldsShare] = [Math.max(pouches, 0), Math.max(-pouches, 0)];
  const [none, many] = cloudDetail.lowHeads;
  const onLow = (1 - top.folds) * (1 - icy) * ease((upSide - none) / (many - none));
  const nearTower = billows * (1 - ease((upright - billowReach[0]) / (billowReach[1] - billowReach[0])));
  const heads = (nearTower + (1 - nearTower) * onLow) * (1 - soft) * (1 - Math.abs(pouches))
    * ease((field.top - z - billowDepth[0]) / (billowDepth[1] - billowDepth[0]));
  const streaky = spread * (1 - heads);
  // The downwind rim of the anvil is frayed: from far away its small lumps cannot be seen, and it was as if cut with a knife. Its
  // upper face stays level.
  const frayed = anvil.frays * icy * (1 - ease(inward / anvil.frayed)) * ease((field.top - z) / anvil.fraysBelow + 0.5) * farDown;
  const calmLumps = flankLumps + (anvilLumps - flankLumps) * smooth + frayed;
  const billowed = calmLumps + (Math.max(billowLumps + (lowLumps - billowLumps) * onLow, calmLumps) - calmLumps) * heads;
  const sheetLumps = billowed + (mammatus.lumps - billowed) * mammatusShare + (rearFolds.lumps - billowed) * foldsShare;
  const calmEdge = flank.edge + (Math.max(cloudDensity.anvilEdge * field.scale, frame.edge) - flank.edge) * icy;
  const fromLid = up / Math.max(flank.lid, 1);
  const fraying = forwardFlank.sheet.soft * onLow * Math.max(ease((fromLid - 0.3) / 0.6) * (1 - ease((fromLid - 1.1) / 0.6)), ease(core / forwardFlank.sheet.wide));
  const sheetEdge = calmEdge + (mammatus.edge - calmEdge) * mammatusShare + (rearFolds.edge - calmEdge) * foldsShare + fraying;
  // The towers of the flanking line are hardly wider than the lumps of the main one are high, so with all of those they would be one round head.
  const besideTower = ease((mainTower - upright) / flankingLine.merge - 0.25);
  const heaps = towerLumps * (1 + (flankingLine.lumps - 1) * besideTower);
  const lumps = (heaps + (sheetLumps - heaps) * spread) * field.scale;
  // Far downwind the side of the cloud over the rain goes over into the underside of the anvil in a wide curve, but not at its top, which is flat. With the
  // short one of the tower its far end was a blunt block with a corner below the thin rim.
  const wide = anvil.rainFlare * field.scale;
  const close = Math.max(wide - Math.abs(sides - flat), 0);
  const filled = close * close / (4 * wide) * ease((field.top - z) / anvil.rainFlareFrom) * ease((upright - sides) / anvil.rainFlareFrom)
    * (1 - ease((inward - anvil.rainFlareTo[0]) / (anvil.rainFlareTo[1] - anvil.rainFlareTo[0]))) * farDown;
  out[cloudShape.distance] = joined - filled;
  const rimLumps = Math.max(frame.wallLumps, ragged) - ragged;
  const beside = Math.max(
    ragged + rimLumps * torn, ragged + (frame.tierLumps - ragged) * nearAt(Math.hypot(x, y) / frame.wall.radius),
  );
  const alongIt = clamp(alongTail(frame, east, north)[0] / frame.tail.length, 0, 1);
  const onTail = lumpsOnTail(frame, alongIt);
  const least = beside + (onTail - beside) * inTail;
  const uprightDepth = baseDepth + (flankingLine.lumpsFrom - baseDepth) * besideTower;
  const above = ease((z - bottom) / (uprightDepth + (cloudDetail.flankDepth - uprightDepth) * spread));
  const uprightEdge = frame.edge * (cloudDensity.baseEdge + (1 - cloudDensity.baseEdge) * above) * (1 + (tailCloud.edge.share - 1) * inTail * ease((alongIt - tailCloud.edge.from) / (1 - tailCloud.edge.from)));
  // While the slot opens, its sides become calm.
  const opened = clamp((slot.top - bottom + clearSlot.edge) / (2 * clearSlot.edge), 0, 1);
  const calm = clearSlot.calm * opened * ease(1 - gap / clearSlot.calmWithin) * ease(1 - (z - bottom) / clearSlot.calmDepth);
  out[cloudShape.lumps] = least + (Math.max(lumps, least) - least) * above * (1 - calm);
  out[cloudShape.edge] = uprightEdge + (sheetEdge - uprightEdge) * streaky;
  out[cloudShape.density] = 1 + (sheet - 1) * streaky;
  out[cloudShape.spread] = streaky;
  out[cloudShape.tail] = inTail;
  out[cloudShape.pouches] = pouches;
  // The cuts count as much as the anvil does in the rounding toward the body.
  return slack * clamp(0.5 + (body - smoothFlat) / (2 * rounding), 0, 1) - filled;
}

/** Large and small lumps together, -1 to 1. The place is in m in the coordinates of the pattern. */
function lumpsAt({ noise }: CloudField, channel: 0 | 1, fineShare: number, x: number, y: number, z: number): number {
  const { coarseTile, fineTile } = cloudDetail;
  const coarse = noiseSize / coarseTile;
  const fine = noiseSize / fineTile;
  return (1 - fineShare) * readCloudNoise(noise, channel, x * coarse, y * coarse, z * coarse)
    + fineShare * readCloudNoise(noise, channel, x * fine, y * fine, z * fine);
}

/** How wild the cloud is where the last detail was read, 0 to 1: `detailAt` writes it beside its result. */
let wildness = 0;

/** From the smooth noise that is read with the large lumps. */
const wildAt = (smooth: number) => ease((smooth - cloudDetail.wild[0]) / (cloudDetail.wild[1] - cloudDetail.wild[0]));

/** 0 in the middle between two bands to 1 on the rim of one, for a way in bands, of which `rising` is the share up to the rim. */
function bandAt(way: number, rising: number): number {
  const share = way - Math.floor(way);
  return share < rising ? ease(share / rising) : 1 - ease((share - rising) / (1 - rising));
}

/** 1 at the towers of the flanking line that stand beside the main one, 0 at that and high up. The place is relative to the middle, without the lean. */
function aloneAt({ field: { line: [lx, ly] }, tower: main, bottom }: CloudFrame, x: number, y: number, z: number): number {
  const [none, all] = flankingLine.alone;
  const [full, ends] = flankingLine.aloneBelow;
  return ease(((x - main.x) * lx + (y - main.y) * ly - main.radius - none) / (all - none)) * (1 - ease((z - bottom - full) / (ends - full)));
}

/** The heads of the tower, and lower down its plates, which the flanking line has not, `alone`. The place is in the coordinates of the pattern, without its climbing. */
function headsAt(frame: CloudFrame, spread: number, share: number, alone: number, onColumn: number, x: number, y: number, z: number): number {
  const { field: { noise, base }, bottom, rise, tower: main } = frame;
  const { coarseTile, fineTile, fineShares: [least, most], warp } = cloudDetail;
  const [coarse, fine] = [noiseSize / coarseTile, noiseSize / fineTile];
  const large = readCloudNoise(noise, noiseChannels.lumps, x * coarse, y * coarse, (z - rise) * coarse);
  const smooth = readCloudNoise(noise, noiseChannels.wisps, x * coarse, y * coarse, (z - rise) * coarse);
  const wild = wildAt(smooth);
  const small = readCloudNoise(
    noise, noiseChannels.lumps, (x + warp * smooth) * fine, (y + warp * large) * fine, (z - rise + warp * smooth) * fine,
  );
  const byWildness = least + (most - least) * wild;
  const [fewer, gone] = plates.within;
  const inRadii = Math.hypot(x, y) / main.radius;
  const beyond = ease((inRadii - fewer) / (gone - fewer));
  // The older the cloud, the larger its heads.
  const { height: [quiet, lively], round } = cloudDetail.lowCalm;
  const low = beyond * (1 - alone) * (1 - frame.anvil.folds);
  const calm = low * (1 - ease((z - bottom - quiet) / (lively - quiet)));
  const fineShare = (byWildness + (flankingLine.fineShare - byWildness) * alone) * (1 - spread) * (1 - (1 - cloudDetail.smallHeads * wild) * beyond * (1 - alone)) * (1 - calm) * (1 - onColumn);
  const mixed = large + (smooth - large) * (low * round + calm * (1 - round));
  const swelling = mixed / (1 + cloudDetail.lowEven * Math.max(low, onColumn) * Math.abs(mixed));
  const heads = swelling + (small - swelling) * fineShare;
  wildness += share * wild;
  const [full, none] = plates.height;
  const [inner, outer] = plates.outside;
  const outside = ease((inRadii - inner) / (outer - inner)) * (1 - beyond);
  const layered = outside * (1 - alone) * frame.plates * (1 - ease((z - bottom - full) / (none - full))) * (plates.share + (plates.wild - plates.share) * wild);
  if (layered <= 0) return heads;
  const turns = Math.atan2(y, x) / (2 * Math.PI);
  const plate = bandAt((z - base - rise) / plates.spacing - plates.threads * turns + plates.uneven * smooth, plates.underside);
  return heads + (plates.size * (2 * plate - 1) - heads) * layered;
}

/**
 * The lumps of the underside, in three sizes, of which two are drawn out to bands around the middle, and near it the tiers. The
 * place is relative to the middle.
 */
function baseLumps({ field: { noise }, rise, plates: layered, wall, bottom }: CloudFrame, [cosine, sine]: Vec2, share: number, x: number, y: number, z: number): number {
  const {
    coarseTile, fineTile, baseTile, baseShares: [large, small, smallest], baseRise, spiral, spiralFrom, around, bandsFrom, inward,
    bent, scraps,
  } = cloudDetail;
  const px = x * cosine + y * sine;
  const py = y * cosine - x * sine;
  const square = x * x + y * y;
  const r = Math.sqrt(square);
  const twist = spiral * square / (square + spiralFrom ** 2);
  const [c, s] = turned(twist);
  const coarse = noiseSize / coarseTile;
  const place = [(px * c - py * s) * coarse, (py * c + px * s) * coarse, (z - rise) * coarse] as const;
  const wide = readCloudNoise(noise, noiseChannels.lumps, ...place);
  const smooth = readCloudNoise(noise, noiseChannels.wisps, ...place);
  const wild = wildAt(smooth);
  wildness += share * wild * cloudDensity.baseWild;
  let lumps = large * wide;
  const bands = ease((r - bandsFrom[0]) / (bandsFrom[1] - bandsFrom[0]));
  if (bands > 0) {
    // The noise is wound around the middle. It also goes up by one tile on the way around, or its tiles would look the same.
    const turns = (Math.atan2(py, px) + twist) / (2 * Math.PI) + bent[0] * smooth;
    const time = rise / cloudDetail.rise;
    const out = r + inward * time + bent[1] * wide;
    const band = (tile: number, tiles: number, up: number) => readCloudNoise(
      noise, noiseChannels.lumps, turns * tiles * noiseSize, out * noiseSize / tile, ((z - up) / tile + turns) * noiseSize,
    );
    const { inBase } = plates;
    const near = nearAt(r / wall.radius);
    const torn = Math.max(near, ease((bottom - z - tiers.below[0]) / (tiers.below[1] - tiers.below[0])));
    const finest = smallest * (scraps[0] + (scraps[1] - scraps[0]) * wild);
    const middle = band(fineTile, around[0], rise);
    const way = (out + tiers.slant * (z - bottom)) / tiers.spacing + tiers.threads * turns + tiers.crooked * middle;
    const tier = bandAt(way, 1 - tiers.hollow);
    const groove = bandAt(out / (tiers.spacing * inBase.tiers) + inBase.threads * turns, 1 - inBase.hollow);
    // The creases between the heads are thin webs. Turned inside out they are the scraps of the torn part.
    const left = torn * (tiers.hollows + (1 - tiers.hollows) * Math.max(tier, 1 - near));
    const calm = tiers.calm * (1 - torn);
    lumps += bands * ((calm * small - left * tiers.scraps[0]) * middle
      + (calm * finest - left * tiers.scraps[1]) * band(baseTile, around[1], baseRise * time))
      + ease((r - tiers.from[0]) / (tiers.from[1] - tiers.from[0])) * tiers.size * (2 * tier - 1) * near * (tiers.even + (1 - tiers.even) * wild)
      + ease((r - inBase.from[0]) / (inBase.from[1] - inBase.from[0])) * layered * inBase.size * (2 * groove - 1) * (1 - torn);
  }
  const waves = 2 * Math.PI * plates.baseSteps;
  return lumps + plates.baseShare * layered * Math.sin(waves * lumps) / waves;
}

/** How much of the tiers there is at a distance from the middle in radii of the wall cloud, 0 to 1. */
const nearAt = (away: number) => 1 - ease((away - tiers.reach[0]) / (tiers.reach[1] - tiers.reach[0]));

/** The lumps of the tail cloud, in two sizes, drawn out along it. They move toward the wall cloud. */
function tailLumps(frame: CloudFrame, share: number, east: number, north: number, z: number): number {
  const { field: { noise }, rise, tail } = frame;
  const { longer, finer, large, small: [first, last], speed } = tailCloud.detail;
  const texels = noiseSize / cloudDetail.baseTile;
  const time = rise / cloudDetail.rise;
  const [way, across] = alongTail(frame, east, north);
  const small = first + (last - first) * clamp(way / tail.length, 0, 1);
  const place = [(way + speed * time) / longer * texels, across * texels, (z - cloudDetail.baseRise * time) * texels] as const;
  wildness += share * wildAt(readCloudNoise(noise, noiseChannels.wisps, ...place)) * cloudDensity.baseWild;
  // Turned inside out like those of the torn part of the base.
  return -large * readCloudNoise(noise, noiseChannels.lumps, ...place)
    - small * readCloudNoise(noise, noiseChannels.lumps, place[0] * finer[0], place[1] * finer[1], place[2] * finer[1]);
}

/** The lumps of the wall cloud, the tower, the flanking line and the upwind side of the anvil. All of them climb. */
function uprightLumps(frame: CloudFrame, spread: number, tail: number, east: number, north: number, z: number): number {
  const { field, pos, bottom, tower: main, wall, towerTurn, wallTurn, flank } = frame;
  const up = z - field.base;
  const x = east - pos[0] - field.lean[0] * up;
  const y = north - pos[1] - field.lean[1] * up;
  const alone = aloneAt(frame, x, y, z);
  const toColumn = Math.hypot(east - pos[0] - flank.columnX, north - pos[1] - flank.columnY) - flank.columnRadius - flank.widening * up;
  const [calmTo, freeFrom] = cloudDetail.calmColumn;
  const onColumn = (1 - ease((toColumn - calmTo) / (freeFrom - calmTo))) * flank.rounded * (1 - alone);
  const turning = ([cosine, sine]: Vec2, share: number) =>
    share * headsAt(frame, spread, share, alone, onColumn, x * cosine + y * sine, y * cosine - x * sine, z);
  // The wall cloud turns counterclockwise, the tower and its base do so more slowly, and the flanking line does not turn. One
  // pattern gives way to the next where the first is hidden in the cloud, and in rings around the wall cloud and the tower.
  const high = ease((z - bottom) / wallCloud.above);
  const r = Math.hypot(x, y);
  const outside = ease((r - main.radius) / cloudDetail.turningEdge);
  let lumps = 0;
  if (high < 1) {
    const [from, to] = cloudDetail.wallRing;
    const low = (1 - high) * (1 - tail);
    const beside = low * ease((r / wall.radius - from) / (to - from));
    const within = low - beside;
    if (within > 0) lumps += within * baseLumps(frame, wallTurn, within, x, y, z);
    if (beside > 0) lumps += beside * baseLumps(frame, towerTurn, beside, x, y, z);
    if (tail > 0) lumps += (1 - high) * tail * tailLumps(frame, (1 - high) * tail, east, north, z);
  }
  if (high > 0 && outside < 1) lumps += turning(towerTurn, high * (1 - outside));
  if (high > 0 && outside > 0) lumps += turning(still, high * outside);
  return lumps;
}

const still: Vec2 = [1, 0];

/** The noise that moves the surface at this place, -1 to 1, and `wildness`. `spread`, `tail` and `pouches` as in `cloudShape`. */
export function detailAt(frame: CloudFrame, spread: number, tail: number, pouches: number, east: number, north: number, z: number): number {
  const { field, drift } = frame;
  let detail = 0;
  wildness = 0;
  if (spread < 1) detail += (1 - spread) * uprightLumps(frame, spread, tail, east, north, z);
  if (spread > 0) {
    const [wx, wy] = field.anvilWind;
    const x = east - drift[0];
    const y = north - drift[1];
    const [along, across] = [(x * wx + y * wy) / cloudDetail.streaks, y * wx - x * wy];
    const { areas } = cloudDetail;
    const area = readCloudNoise(field.noise, noiseChannels.wisps, along * cloudDetail.streaks * noiseSize / areas.tile, across * noiseSize / areas.tile, 0);
    const strength = areas.streaks[0] + (areas.streaks[1] - areas.streaks[0]) * ease((area - areas.from[0]) / (areas.from[1] - areas.from[0]));
    const wisps = lumpsAt(field, noiseChannels.wisps, cloudDetail.fineWisps, along + area * areas.bend[0], across + area * areas.bend[1], z);
    let sheet = wisps * strength;
    if (pouches > 0) {
      const texels = noiseSize / cloudDetail.coarseTile;
      const patch = ease((wisps - mammatus.patches[0]) / (mammatus.patches[1] - mammatus.patches[0]))
        * (1 - ease((area - mammatus.areas[0]) / (mammatus.areas[1] - mammatus.areas[0])));
      sheet += (patch * readCloudNoise(field.noise, noiseChannels.lumps, along * cloudDetail.streaks * texels, across * texels, z * mammatus.flat * texels) - sheet) * pouches;
    }
    if (pouches < 0) {
      const { finer, shares, below, soft, flat } = rearFolds;
      const smoothAt = ([longer, wider]: readonly [number, number]) => {
        const texels = noiseSize / areas.tile;
        return readCloudNoise(field.noise, noiseChannels.wisps, along * cloudDetail.streaks * texels * longer, across * texels * wider, z * flat * texels * wider);
      };
      const patch = (1 - ease((area - mammatus.areas[0]) / (mammatus.areas[1] - mammatus.areas[0]))) * ease((field.top - z - below[0]) / (below[1] - below[0]));
      const round = smoothAt(finer[1]);
      const folds = shares.folds * smoothAt(finer[0]) + shares.pouches * patch * round ** 2 * (1 + soft) / (Math.abs(round) + soft) + shares.streaks * wisps;
      sheet += (folds - sheet) * -pouches;
    }
    detail += spread * sheet;
  }
  return detail;
}

const shape = new Float64Array(7);

/** How much cloud there is at a place relative to the ground: 0 outside, 1 in the middle of the tower, less in the anvil. */
export function cloudAt(frame: CloudFrame, [east, north, z]: Vec3): number {
  cloudShapeAt(frame, east, north, z, shape);
  const distance = at(shape, cloudShape.distance);
  const lumps = at(shape, cloudShape.lumps);
  const edge = at(shape, cloudShape.edge);
  const density = at(shape, cloudShape.density);
  if (distance >= lumps) return 0;
  const [soft, crisp] = cloudDensity.softness;
  if (distance <= -lumps - soft * edge) return density;
  const spread = at(shape, cloudShape.spread);
  const surface = distance - lumps * detailAt(frame, spread, at(shape, cloudShape.tail), at(shape, cloudShape.pouches), east, north, z);
  const softness = 1 + (1 - spread) * (soft + (crisp - soft) * wildness - 1);
  return density * ease(-surface / (edge * softness));
}

/**
 * A distance, m, within which there is certainly no cloud, or 0 or less where there may be some. A ray can go this far
 * without looking. No noise is read.
 *
 * `climb` is how much the ray rises for every m of its way, more than 0. Below the base there are only the lowerings, so a
 * ray that is nearly level can go far there. With 1 the distance holds in all directions.
 */
export function cloudDistanceAt(frame: CloudFrame, east: number, north: number, z: number, climb = 1): number {
  const slack = cloudShapeAt(frame, east, north, z, shape);
  const distance = at(shape, cloudShape.distance);
  const { steepness, slope, scale, anvilWind: [wx, wy] } = frame.field;
  // Under the base the lumps are small. `distance` is less than the way to the base where a rounding lowers the surface.
  const below = Math.min(frame.bottom - z, distance);
  // Those of the tiers are larger, but only near the middle.
  const toTiers = Math.max((below - frame.tierLumps) / climb, Math.hypot(east - frame.pos[0], north - frame.pos[1]) - tiers.reach[1] * frame.wall.radius);
  const toBase = Math.min((below - frame.ragged) / climb, toTiers);
  const toWall = (wallDistance(frame, east, north, z) - Math.max(frame.ragged, frame.wallLumps) - wallCloud.merge / 2) / steepness;
  const toCollar = (collarDistance(frame, east, north, z) - frame.ragged - wallCloud.merge / 2) / steepness;
  const toTail = (tailDistance(frame, east, north, z) - Math.max(frame.wallLumps, frame.tail.lumps) - tailCloud.merge / 2) / steepness;
  // The storm without its lowerings. `rainFlare` adds cloud to it, but only downwind of the middle of the anvil.
  const free = distance - slack - cloudDetail.towerLumps;
  const upwind = (frame.anvil.x - east + frame.pos[0]) * wx + (frame.anvil.y - north + frame.pos[1]) * wy;
  const toStorm = Math.max(free - anvil.rainFlare * scale / 4, Math.min(free, upwind * slope)) / slope;
  return Math.min(Math.max(toStorm, toBase), toWall, toCollar, toTail);
}

/** A box relative to the ground, m, outside of which there is no cloud. */
export function cloudBox(frame: CloudFrame): { from: Vec3; to: Vec3 } {
  const { field, pos, ragged, tower: main, line, flank, anvil: top, wall, wallLumps, wallTilt, collar, tail } = frame;
  let [west, east, south, north] = [Infinity, -Infinity, Infinity, -Infinity];
  const include = (x: number, y: number, radius: number) => {
    const reach = Math.max(radius, 0) + cloudDetail.towerLumps + anvil.edge / 4;
    west = Math.min(west, x - reach);
    east = Math.max(east, x + reach);
    south = Math.min(south, y - reach);
    north = Math.max(north, y + reach);
  };
  const height = main.top - field.base;
  // Place by place and not from the thickest and the lowest place together: the box sets the cells of the light. The noise never moves the tail by all of its lumps.
  let lowestTail = Infinity;
  for (let share = 0; share <= 1; share += 0.125) {
    lowestTail = Math.min(lowestTail, tailMiddle(tail, share) - Math.max(tailSize(tail, share), 0) - lumpsOnTail(frame, share) / 2);
  }
  include(main.x, main.y, main.radius);
  include(main.x + field.lean[0] * height, main.y + field.lean[1] * height, main.radius);
  for (let i = 0; i < line.length; i += 4) include(at(line, i), at(line, i + 1), at(line, i + 2));
  const wide = flank.radius + flank.widening * Math.max(flank.top - field.base, 0);
  include(tail.along[0] * (wall.radius + tail.length), tail.along[1] * (wall.radius + tail.length), tail.bend + Math.abs(tail.sway));
  include(flank.x, flank.y, wide + Math.max(top.overRain, 0));
  include(flank.x + flank.along[0] * flank.length, flank.y + flank.along[1] * flank.length, wide + Math.max(top.overRain, 0));
  include(top.x, top.y, top.radius);
  include(top.x + field.anvilWind[0] * top.length, top.y + field.anvilWind[1] * top.length, top.radius + anvil.widening * top.length);
  return {
    from: [pos[0] + west, pos[1] + south, Math.min(
      Math.min(field.base, collar.bottom) - ragged, wall.bottom - wallTilt - Math.max(wallLumps, ragged), lowestTail,
    ) - wallCloud.merge / 2],
    to: [pos[0] + east, pos[1] + north, Math.max(main.top, field.top) + cloudDetail.towerLumps + anvil.flare / 4],
  };
}
