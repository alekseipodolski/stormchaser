import { g } from '../atmosphere/constants';
import { ease } from '../atmosphere/numeric';
import type { Vec2, Vec3 } from '../atmosphere/types';
import { dust as dustConfig, funnel as funnelConfig, grounds, swirl, whirls as whirlConfig } from '../config/funnel';
import type { Ground } from '../config/funnel';
import { tornadoWind } from '../config/wind';
import { unevenWall } from './cloud';
import type { CloudFrame, Lowering } from './cloud';
import { noiseChannels, noiseSize, readCloudNoise } from './cloud-noise';
import type { CloudNoise, NoiseChannel } from './cloud-noise';
import { ropeSpeeds } from './phases';
import { randomAt, streams } from './random';
import type { StormState, TornadoState } from './types';
import { angularShare, deficitShare, funnelRadius, vortexProfile } from './vortex';
import { axisAt } from './wind';
import type { Bend, Subvortex, WindFrame } from './wind';

// The funnel and the dust of the tornado at one moment, docs/SPEC.md section 10, task 2.6. Everything follows from the state,
// without memory. src/render/funnel-nodes.ts has the same formulas for the GPU and puts the detail on the surface: change both together,
// tests/browser/storm-nodes.spec.ts compares them. Places are [east, north, up] in m from the mesocyclone at the ground.
//
// The vortex lowers the pressure, and with it the height at which the rising air becomes cloud, by `vm² F(r / rm) / g`. So the
// funnel is the base of the cloud, lowered by this much. Near the edge of the wall cloud, or of the collar that carries a rope,
// the lowering ends. In the picture alone the lower part of a strong enough funnel is stretched down to the ground, `stretchFor`.

interface Disc { readonly x: number; readonly y: number; readonly radius: number; readonly bottom: number }

export interface DustFrame {
  readonly strength: number;    // 0 to 1; 0 without dust
  readonly core: number;        // m, radius of the vortex that carries it
  readonly radius: number;      // m, where it ends at the ground
  readonly height: number;      // m, over which its skirt gets thin
  readonly climbs: number;      // 0 to 1, density of what climbs around the vortex
  readonly top: number;         // m, no dust above
  readonly reach: number;       // m, no dust farther from the axis at any height
  readonly ground: Ground;      // what it comes from
}

/** One of the small vortices of a wide tornado as it is drawn, `whirls`. */
export interface Whirl {
  readonly angle: number;       // radians, of its foot
  readonly winds: number;       // radians, by which its upper end is ahead of the foot
  readonly out: number;         // m, how far its foot stands outside the surface of the body
  readonly radius: number;      // m
  readonly cloud: number;       // optical thickness
  readonly dust: number;
  readonly height: number;      // m, up to which it has grown
  readonly rise: number;        // tiles, by which its detail has risen
  readonly turned: number;      // and turned
}

export interface FunnelFrame {
  readonly foot: Vec2;
  readonly top: Vec2;           // of the axis at the base, relative to the foot
  readonly bend: Bend;          // see `axisAt`
  readonly base: number;
  readonly vm: number; readonly rm: number;
  readonly wall: Disc;
  readonly collar: Disc;
  readonly depth: number;       // m, how far the tornado alone lowers the base at its axis
  /** 1/m, how much the deep part of this is drawn deeper, see `stretchFor`, and how deep the tip then hangs, m: more than `base` at the ground. */
  readonly stretch: number;
  readonly length: number;
  /** The width that is drawn, as a share of the one from the pressure: of all of it, and by how much more at the base. See `widthAt`. */
  readonly slim: number;
  readonly flare: number;
  readonly reach: number;       // m, no funnel farther from the axis
  readonly ceiling: number;     // m, the funnel is drawn up to here
  readonly dust: DustFrame;
  /** Two patterns of detail: s since the middle of the life of each, how much each is seen, where in the noise each begins. */
  readonly swirl: readonly { readonly time: number; readonly weight: number; readonly start: Vec3 }[];
  /** Angles, radians, of the slow waves of `funnel.waves` that go around the vortex. */
  readonly waves: Vec3;
  readonly whirls: readonly Whirl[];
}

/** 0 for a column, 1 for a wedge, `funnel.wedge`. */
export function wedgeShare(rm: number): number {
  const [begins, complete] = funnelConfig.wedge.radii;
  return ease((rm - begins) / (complete - begins));
}

/**
 * The surface is drawn where the pressure lowers the base by `d`, but at the depth `d / (1 - stretch d)`: near the cloud this is the same, and
 * the farther down, the more it is stretched. The result is the `stretch` with which the column has the radius `touchdown.radius`, or that of a wedge, at the
 * ground, and less for a slow vortex. 0 for one whose pressure does this alone. The wind, the pressure and the danger do not know it.
 * `strongest`: the speed that decides whether it reaches the ground. A rope that did before stays there while its wind gets weaker.
 */
export function stretchFor(base: number, vm: number, strongest = vm, rm = 0): number {
  const { speeds: [begins, complete], radius: column } = funnelConfig.touchdown;
  const radius = column + (funnelConfig.wedge.foot - column) * wedgeShare(rm);
  const share = ease((strongest - begins) / (complete - begins));
  return share === 0 ? 0 : share * Math.max(g / (vm * vm * deficitShare(radius)) - 1 / base, 0);
}

/** The depth at which a lowering is drawn, m. Far below the ground it stays finite. */
export const drawnDepth = (lowering: number, stretch: number): number => lowering / Math.max(1 - stretch * lowering, 0.05);

/** Without the last three the width is that from the pressure. */
type Width = Pick<FunnelFrame, 'base'> & Partial<Pick<FunnelFrame, 'slim' | 'flare' | 'length'>>;

/**
 * How wide the funnel is drawn at a height, as a share of the width from the pressure: a thin one slimmer, a wide one opens toward the cloud, and a tip
 * in the air is pointed.
 */
export function widthAt(z: number, { base, slim = 1, flare = 0, length = base }: Width): number {
  const { flares: { from }, point: { height, blunt, near } } = funnelConfig;
  const tip = base - length;
  const pointed = Math.min(Math.max(tip / near, 0), 1) * (1 - blunt) * (1 - ease((z - tip) / height));
  return slim * (1 + flare * ease((z / base - from) / (1 - from))) * (1 - pointed);
}

/** `funnelRadius` as it is drawn. */
export function drawnRadius(z: number, frame: Width & Pick<FunnelFrame, 'vm' | 'rm' | 'stretch'>): number {
  const { base, vm, rm, stretch } = frame;
  const below = base - z;
  return funnelRadius(base - (below > 0 ? below / (1 + stretch * below) : below), base, vm, rm) * widthAt(z, frame);
}

/** Wind of the tornado at the ground at the radius `rm`, m/s, with the air that flows in. */
const groundShare = Math.hypot(1, tornadoWind.inflowShare);

/**
 * Flux of soil that the wind moves, without its constant: B. White (1979), "Soil transport by winds on Mars", J. Geophys. Res.
 * 84, 4643-4651, known from memory. Here with the wind at the ground instead of the friction velocity, which is proportional.
 */
function soilFlux(speed: number): number {
  const share = dustConfig.threshold / speed;
  return share < 1 ? speed ** 3 * (1 + share) * (1 - share * share) : 0;
}

function dustFrame(vm: number, rm: number, base: number, ground: Ground): DustFrame {
  const { threshold, fullSpeed, fluxPower, leastStrength: { share, over }, heightPerSpeed, leastHeight, mostHeight, widest, spread, sheath } = dustConfig;
  const speed = vm * groundShare;
  // Far from the core the speed falls as `scale / x`.
  // The dust has to be around the funnel.
  const core = Math.max(rm, funnelRadius(0, base, vm, rm));
  const radius = core * Math.min(Math.max(vortexProfile.scale * speed / threshold, 1.1), widest);
  const { higher, climbs } = grounds[ground];
  const height = leastHeight + Math.max(Math.min(heightPerSpeed * (speed - threshold), mostHeight) * higher, 0);
  const top = Math.min(height * sheath.height, base * sheath.ofBase);
  const strength = share * ease((speed - threshold) / over) + (1 - share) * Math.min(soilFlux(speed) / soilFlux(fullSpeed), 1) ** fluxPower;
  return {
    strength, climbs: climbs * strength * Math.min(sheath.full / core, 1) * (1 - (1 - funnelConfig.wedge.climbs) * wedgeShare(rm)), core, radius, height, top, reach: radius * (1 + spread), ground,
  };
}

/** The body of the tornado is drawn without them: the lumps that their pressure alone would make on it would be round. */
function whirlOf({ number, angle, orbit, age, lasts, strength, rm }: Subvortex, tornado: TornadoState, { seed, cycle }: { seed: number; cycle: number }): Whirl {
  const { out, winds: [least, most], radius: share, cloud, dust, grows, frays } = whirlConfig;
  const drawn = (what: number) => randomAt(seed, streams.subvortices, cycle, number, what, 1);
  const radius = rm * share;
  const seconds = age * lasts;
  return {
    angle, winds: least + (most - least) * drawn(0), radius, cloud: cloud * strength, dust: dust.thickness * strength,
    out: Math.max((orbit - out.from) * out.by, out.least) * tornado.rm,
    height: tornado.base * ease(age / grows),
    rise: drawn(1) + frays.climb * tornado.vm * seconds / (frays.tile * radius), turned: drawn(2) + frays.spin * seconds,
  };
}

/**
 * null without a tornado, and while it is too weak for a funnel and for dust. `ground`: what the tornado stands on. There is no map with bare
 * fields yet, so it is grass everywhere.
 */
export function funnelFrame(
  cloud: CloudFrame, wind: WindFrame, { time, cycle, phase, phaseProgress, tornado }: StormState, ground: Ground = 'grass',
): FunnelFrame | null {
  if (!tornado) return null;
  const { vm, rm, base, pos, topOffset } = tornado;
  const dust = dustFrame(vm, rm, base, ground);
  const depth = vm * vm / g * vortexProfile.centralShare;
  const relief = 1 - wedgeShare(rm);
  // The rope keeps the stretch while its wind dies, so that it draws back from the ground evenly.
  const { held, before } = phase === 'rope' ? ropeSpeeds(vm, phaseProgress) : { held: vm, before: vm };
  const stretch = stretchFor(base, held, before, rm);
  const [least] = funnelConfig.leastDepth;
  if (depth <= least && dust.strength === 0) return null;
  const disc = ({ east, north, radius, bottom }: Lowering): Disc => ({ x: east - cloud.pos[0], y: north - cloud.pos[1], radius, bottom });
  const [wall, collar] = [disc(cloud.wall), disc(cloud.collar)];
  // Far from the core the lowering is vm² scale² / (2 g x²).
  const wide = vortexProfile.scale * vm * rm / Math.sqrt(2 * g * least);
  const offset = Math.hypot(topOffset[0], topOffset[1]);
  const outer = wall.radius + offset;
  const { slim: { share: slimmest, radii: [thin, full] }, flares } = funnelConfig;
  const [narrow, wideOpen] = flares.radii;
  const [fewest, most] = flares.share;
  const opens = fewest + (most - fewest) * randomAt(cloud.field.seed, streams.cloud, 0, cycle, 0, 14);
  const flare = opens * ease((rm - narrow) / (wideOpen - narrow)) * relief - funnelConfig.wedge.narrower * (1 - relief);
  return {
    foot: [pos[0] - cloud.pos[0], pos[1] - cloud.pos[1]], top: topOffset, bend: wind.bend, base, vm, rm,
    wall, collar, depth, stretch, length: drawnDepth(depth, stretch), dust,
    slim: slimmest + (1 - slimmest) * ease((rm - thin) / (full - thin)), flare,
    reach: Math.min(Math.max(wide, 1.5 * rm) * (1 + Math.max(flare, 0)), outer),
    ceiling: Math.max(wall.bottom, collar.bottom) + funnelConfig.overlap * unevenWall(rm),
    swirl: [0, 1].map((i) => {
      const life = time / swirl.period + i / 2;
      const number = Math.floor(life);
      const share = life - number;
      const start = (axis: number) => randomAt(cloud.field.seed, streams.cloud, number, cycle, i, 10 + axis);
      return { time: (share - 0.5) * swirl.period, weight: 1 - Math.abs(2 * share - 1), start: [start(0), start(1), start(2)] };
    }),
    waves: funnelConfig.waveTimes.map((seconds, i) =>
      2 * Math.PI * ((time / seconds + randomAt(cloud.field.seed, streams.cloud, i, cycle, 0, 13)) % 1)) as unknown as Vec3,
    whirls: wind.subvortices.map((one) => whirlOf(one, tornado, { seed: cloud.field.seed, cycle })),
  };
}

/** The place relative to the axis of the vortex at its height. */
function fromAxis({ foot, top, bend, base }: FunnelFrame, [x, y, z]: Vec3): Vec2 {
  return [x - foot[0] - axisAt(z, base, top[0], bend[0]), y - foot[1] - axisAt(z, base, top[1], bend[1])];
}

/** From 0 at the edge of the wall cloud and the collar to 1 in the middle of one of them. */
const inside = ({ x, y, radius }: Disc, px: number, py: number) => 1 - Math.hypot(px - x, py - y) / radius;

/**
 * How deep a place is in the funnel, measured upward from its smooth surface, m: more than 0 inside. Where the wall cloud is not
 * near its edge, and without `stretch`, it is `(pressureDeficitAt / rho - g (base - z)) / g`.
 */
export function funnelDepthAt(frame: FunnelFrame, place: Vec3): number {
  const { wall, collar, vm, rm } = frame;
  const [x, y] = fromAxis(frame, place);
  const inWall = inside(wall, place[0], place[1]);
  const share = Math.max(inWall, inside(collar, place[0], place[1]));
  const width = widthAt(place[2], frame);
  const depth = vm * vm / g * deficitShare(Math.hypot(x, y) / width / rm);
  // A rope that dies outside the wall cloud goes up into the cloud with its collar. At the edge the surface goes up too.
  const bottom = collar.bottom + (wall.bottom - collar.bottom) * ease(inWall / 0.2) + 45 * (1 - ease(share / 0.15));
  return drawnDepth(depth * ease(share / funnelConfig.taper), frame.stretch) - (bottom - place[2]);
}

/** Windings of the noise around the axis, as in `swirl.strands`. */
export interface Strands {
  readonly strands: { readonly around: number; readonly up: number; readonly turns: number; readonly out: number; readonly inward: number };
  readonly smallShare: number;
}

/** The detail at a place, -1 to 1, as it is seen from close by: 1 pushes the surface outward the most. `shape`: `swirl` or `dust`. */
export function swirlAt(frame: FunnelFrame, noise: CloudNoise, place: Vec3, { strands, smallShare }: Strands = swirl): number {
  const { vm, rm } = frame;
  const [x, y] = fromAxis(frame, place);
  const r = Math.hypot(x, y);
  const size = Math.max(rm, swirl.leastRadius);
  const most = 2 * swirl.mostShear / swirl.period;
  const rate = vm / rm;
  const own = rate + Math.min(Math.max(rate * angularShare((r / rm) ** 2) - rate, -most), most);
  const tile = size * strands.up;
  const out = Math.log(Math.max(r, 1) / size) / strands.out;
  let [sum, squares] = [0, 0];
  for (const { time, weight, start } of frame.swirl) {
    const turns = (Math.atan2(y, x) - own * time) / (2 * Math.PI);
    const up = (place[2] - vm * swirl.climb * time) / tile;
    const [one, two] = swirl.uneven;
    const bunch = Math.sin(2 * Math.PI * (up * one.up + turns * one.around + out + start[0]));
    const other = Math.sin(2 * Math.PI * (up * two.up + turns * two.around - out + start[1]));
    const at: Vec3 = [
      turns * strands.around + start[0], up - turns * strands.turns + bunch * one.by + other * two.by + start[1],
      out + turns * strands.inward + start[2],
    ];
    const read = (channel: NoiseChannel, scale: number, [dx, dy, dz]: Vec3) => readCloudNoise(
      noise, channel, (at[0] * scale + dx) * noiseSize - 0.5, (at[1] * scale + dy) * noiseSize - 0.5, (at[2] * scale + dz) * noiseSize - 0.5);
    const [lumps, wisps] = [read(noiseChannels.lumps, 1, [0, 0, 0]), read(noiseChannels.wisps, 1, [0, 0, 0])];
    const small = read(noiseChannels.lumps, swirl.finer, [0, wisps * swirl.warp, lumps * swirl.warp]);
    sum += ((lumps + (small - lumps) * smallShare) * (1 + swirl.patches * wisps) + swirl.broad * wisps) * (1 + swirl.bunches * bunch) * weight;
    squares += weight * weight;
  }
  return Math.min(Math.max(sum / Math.sqrt(squares), -1), 1);
}

/** Shape of the dust at a place, 0 to 1, without its billows. Its density is this times `strength`. */
export function dustAt(frame: FunnelFrame, place: Vec3): number {
  const { strength, climbs, core, radius, height, top } = frame.dust;
  const z = place[2];
  if (strength === 0 || z >= top) return 0;
  const [x, y] = fromAxis(frame, place);
  // The dust is thrown outward while it rises, so the cloud opens upward.
  const r = Math.hypot(x, y) / (1 + dustConfig.spread * (1 - Math.exp(-z / height)));
  const { width } = dustConfig.sheath;
  const skirt = (1 - ease((r - core) / (radius - core))) * (1 - dustConfig.hollow * (1 - ease(r / core))) * Math.exp(-z / height);
  const climbing = climbs * Math.exp(-(((r / core - 0.9) / width) ** 2)) * (1 - ease(z / top));
  return Math.min(skirt + climbing, 1) * (1 - ease((z / top - 0.4) / 0.6));
}
