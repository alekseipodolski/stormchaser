import { Color, DataTexture, FloatType, RedFormat, Vector2, Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  atan, Break, cos, exp, float, If, int, ivec2, Loop, mix, renderGroup, select, sin, sqrt, tanh, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { cloudDetail, wallCloud } from '../config/cloud';
import { cloudDrawing, cloudOptics } from '../config/cloud-drawing';
import { crops } from '../config/field';
import { dust as dustConfig, funnel as config, grounds, swirl, vortexRay, wisps } from '../config/funnel';
import type { Ground } from '../config/funnel';
import type { CloudFrame } from '../storm/cloud';
import { drawnRadius, funnelFrame, rimReach } from '../storm/funnel';
import type { FunnelFrame, Strands } from '../storm/funnel';
import type { StormMoment } from '../storm/moment';
import { radiusOfDeficit, vortexProfile } from '../storm/vortex';
import { bandsAt } from '../storm/rain-bands';
import type { Bands } from '../storm/rain-bands';
import { rainExtinction, readPair } from '../storm/rain-optics';
import { windFrame } from '../storm/wind';
import type { Vec2 } from '../atmosphere/types';
import { g } from '../atmosphere/constants';
import { CloudLight, passing, scatteredSun } from './cloud-light';
import type { CloudNodes } from './cloud-nodes';
import type { LightningNodes } from './lightning';
import type { Sky } from './sky';
import { angularShare, bowAngles, bowsAt, createDeficitShare } from './wind-nodes';

// The funnel and the dust of src/storm/funnel.ts for shaders, the same formulas, with their fine detail and their light. A ray
// of the cloud goes through them on its own in fine steps, `trace`. Places are those of cloud-nodes.ts: [east, north, up] from
// the mesocyclone. Horizontal places relative to the axis of the vortex at the same height are called `q`: seen from the leaning
// axis the vortex is upright, and a straight way stays straight.

type Float = Node<'float'>;
type Vector2Node = Node<'vec2'>;
type Vector3Node = Node<'vec3'>;

const { PI } = Math;
const ease = (x: Float): Float => x.smoothstep(0, 1);
const brightness = (color: Vector3Node): Float => color.dot(vec3(0.2126, 0.7152, 0.0722));

/** `pow` of a negative number is not defined in shaders. */
const squared = (x: Float): Float => { const once = x.toVar(); return once.mul(once); };

/** What a ray meets: the light toward the eye, the share that passes, and the sum of distance times weight, m. */
export interface Traced {
  readonly gathered: Vector3Node;
  readonly through: Float;
  readonly seenAt: Float;
}

export interface VortexRay {
  readonly eye: Vector3Node;
  readonly direction: Vector3Node;      // unit vectors
  readonly toSun: Vector3Node;
  readonly random: Float;               // 0..1
  readonly phases: Vector2Node;         // as in `scatteredSun`
  /** m between two rays for every m of the distance. */
  readonly spacing: Float;
  /** Shortens the ray, whose end is a variable, where nothing farther away can be seen. */
  readonly limit?: (end: Float) => void;
}

/** `Strands`, where the numbers may also be chosen in the shader. */
interface StrandNodes {
  readonly strands: { readonly [name in keyof Strands['strands']]: Float | number };
  readonly smallShare: Float | number;
}

const number = (value = 0) => uniform(value).setGroup(renderGroup);
const pair = () => uniform(new Vector2()).setGroup(renderGroup);
const four = () => uniform(new Vector4()).setGroup(renderGroup);

/** Squares of the radius of the funnel in `rm`, by the share of the deficit at the axis that it needs. */
const radiusCells = 256;
const tailShare = vortexProfile.scale ** 2 / (2 * vortexProfile.tableEnd ** 2 * vortexProfile.centralShare);
function radiusTexture(): DataTexture {
  const squares = Float32Array.from({ length: radiusCells + 1 }, (_, i) =>
    i === radiusCells ? 0 : Math.min(radiusOfDeficit(Math.max(i / radiusCells, 1e-4) * vortexProfile.centralShare) ** 2, 1e6));
  const table = new DataTexture(squares, radiusCells + 1, 1, RedFormat, FloatType);
  table.needsUpdate = true;
  return table;
}

/** `inside` of src/storm/funnel.ts */
const inside = (disc: Node<'vec4'>, place: Vector3Node): Float => place.xy.sub(disc.xy).length().div(disc.z.max(1)).oneMinus();

/** Color of the dust from a kind of ground: that of the soil, grayer and lighter. */
function colorOf(ground: Ground): Vector3 {
  const { r: red, g: green, b: blue } = new Color(crops.soil.colors[0]);
  const { gray, lightness } = grounds[ground];
  const even = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return new Vector3(red, green, blue).lerp(new Vector3(even, even, even), gray).multiplyScalar(lightness);
}

export type FunnelNodes = ReturnType<typeof createFunnelNodes>;

/** Everything that shaders need to know about the funnel and the dust. Without an `update` there is none. */
export function createFunnelNodes(cloud: CloudNodes) {
  const present = number();
  const foot = pair();
  const wispShare = number(1);
  const top = pair();
  const [bendEast, bendNorth] = [uniform(new Vector3()).setGroup(renderGroup), uniform(new Vector3()).setGroup(renderGroup)];
  const bends = sqrt(bendEast.mul(bendEast).add(bendNorth.mul(bendNorth))); // m, size of each bow
  const base = number(1);
  const vm = number();
  const rm = number(1);
  const wall = four();                  // x, y, radius, bottom
  const collar = four();
  const depth = number(1);
  const stretch = number();
  const length = number(1);
  const slim = number(1);
  const flareShare = number();
  const shadow = number(1);             // m, radius of its shadow, that in the middle of its height
  const reach = number();
  const drawnReach = number();          // m, `rimReach`
  const ceiling = number();
  const dust = { strength: number(), climbs: number(), core: number(1), radius: number(1), height: number(1), top: number(), reach: number() };
  /** Of the ground from which the dust comes: 1/m where it is densest, and its color. */
  const [dustExtinction, dustColor] = [number(), uniform(new Vector3()).setGroup(renderGroup)];
  const patterns = [0, 1].map(() => ({ start: uniform(new Vector3()).setGroup(renderGroup), time: number(), weight: number() }));
  const waves = uniform(new Vector3()).setGroup(renderGroup);
  /** Share of the light at the horizon that no rain hides, by its azimuth: mean, and two waves around the circle. */
  const openness = { mean: number(1), one: pair(), two: pair() };
  /** Where most of this light comes from, a unit vector. */
  const brightest = uniform(new Vector3(1, 0, 0)).setGroup(renderGroup);
  const deficitShare = createDeficitShare();
  const radii = texture(radiusTexture());

  const axisAt = (z: Float): Vector2Node => {
    const share = z.div(base).clamp(0, 1).toVar();
    const bows = bowsAt(share).sine.toVar();
    return foot.add(top.mul(share)).add(vec2(bendEast.dot(bows), bendNorth.dot(bows)));
  };
  /** How far the axis moves sideways for every m up. */
  const slopeAt = (z: Float): Vector2Node => {
    const share = z.div(base).clamp(0, 1).toVar();
    const bows = bowsAt(share).cosine.mul(bowAngles).toVar();
    return z.lessThan(base).select(top.add(vec2(bendEast.dot(bows), bendNorth.dot(bows))).div(base), vec2(0));
  };

  /** What the tornado has to lower the base by at its axis to be drawn at a height, as a share of `depth`: the inverse of `drawnDepth`. */
  const neededAt = (z: Float): Float => { const under = base.sub(z).toVar(); return under.div(under.max(0).mul(stretch).add(1)).div(depth); };

  /** `widthAt` */
  const flareFrom = config.flares.from;
  const widthAt = (z: Float): Float => {
    const { height, blunt, near } = config.point;
    const tip = base.sub(length);
    const pointed = tip.div(near).clamp(0, 1).mul(1 - blunt).mul(ease(z.sub(tip).div(height)).oneMinus());
    return slim.mul(ease(z.div(base).sub(flareFrom).div(1 - flareFrom)).mul(flareShare).add(1)).mul(pointed.oneMinus());
  };

  /** Radius at which the tornado alone lowers the base by a share of `depth`, m, as it is drawn with a `widthAt`. 0 if it does not. */
  function radiusFor(share: Float, width: Float): Float {
    const position = share.clamp(0, 1).mul(radiusCells).toVar();
    const i = position.floor().min(radiusCells - 1).toVar();
    const entry = (index: Float) => vec4(radii.load(ivec2(int(index), 0))).x;
    const near = mix(entry(i), entry(i.add(1)), position.sub(i));
    const far = share.max(1e-6).mul(2 * vortexProfile.centralShare / vortexProfile.scale ** 2).reciprocal();
    // The tail is exact, and near 0 the table is too coarse for it.
    return sqrt(select(share.lessThan(tailShare), far, near)).mul(rm).mul(width).min(reach.max(1));
  }

  /** The lowering, m, and its change with `q`. */
  function lowering(q: Vector2Node): { depth: Float; change: Vector2Node } {
    const x = q.length().div(rm).toVar();
    const strength = vm.mul(vm).div(g).toVar();
    const spin = angularShare(x.mul(x)).toVar();
    return { depth: strength.mul(deficitShare(x)), change: q.mul(strength.mul(spin).mul(spin).div(rm.mul(rm))).negate() };
  }

  /** `funnelDepthAt`, with parts that the light and the detail need. Has to be called inside `Fn`. */
  function shapeAt(place: Vector3Node, q: Vector2Node) {
    const inWall = inside(wall, place).toVar();
    const share = inWall.max(inside(collar, place)).toVar();
    const width = widthAt(place.z).toVar();
    const lowered = lowering(q.div(width).toVar());
    // How much wider it gets for every m up, as a share of its width.
    const opening = widthAt(place.z.add(5)).sub(width).div(width.mul(5)).toVar();
    const taper = ease(share.div(config.taper)).toVar();
    const bottom = mix(collar.w, wall.w, ease(inWall.div(0.2))).add(ease(share.div(0.15)).oneMinus().mul(45));
    const own = lowered.depth.mul(taper).toVar();
    const widen = own.mul(stretch).oneMinus().max(0.05).reciprocal().toVar();
    const drawn = own.mul(widen).toVar();
    return { depth: drawn.sub(bottom.sub(place.z)).toVar(), lowered: drawn, change: lowered.change.mul(taper).mul(widen).mul(widen).div(width).toVar(), opening, share };
  }

  /**
   * `swirlAt`, the detail that turns with the wind, -1 to 1, in `x`, and its large part in `y`, which is smooth. The noise is wound
   * around the axis, see `swirl.strands`. `z`: the large lumps alone. `apart`: m between two rays here; what is much smaller is left out, or it would flicker.
   */
  function detailAt(q: Vector2Node, r: Float, z: Float, { strands, smallShare }: StrandNodes, apart: Float): Vector3Node {
    const size = rm.max(swirl.leastRadius).toVar();
    const rate = vm.div(rm).toVar();
    const most = 2 * swirl.mostShear / swirl.period;
    const own = rate.mul(angularShare(r.mul(r).div(rm.mul(rm)))).sub(rate).clamp(-most, most).add(rate).toVar();
    const angle = atan(q.y, q.x).toVar();
    const tile = size.mul(strands.up).toVar();
    const out = r.max(1).div(size).log().div(strands.out).toVar();
    const visible = (smallest: Float) => apart.div(smallest).smoothstep(0.7, 3).oneMinus();
    const fine = smallShare === 0 ? null : visible(tile.div(16 * swirl.finer)).mul(smallShare).toVar();
    const sum = vec3(0).toVar();
    const squares = float(0).toVar();
    for (const { time, weight, start } of patterns) {
      const turns = angle.sub(own.mul(time)).div(2 * PI).toVar();
      const up = z.sub(vm.mul(swirl.climb).mul(time)).div(tile).toVar();
      const [one, two] = swirl.uneven;
      const bunch = sin(up.mul(one.up).add(turns.mul(one.around)).add(out).add(start.x).mul(2 * PI)).toVar();
      const other = sin(up.mul(two.up).add(turns.mul(two.around)).sub(out).add(start.y).mul(2 * PI));
      const place = vec3(
        turns.mul(strands.around), up.sub(turns.mul(strands.turns)).add(bunch.mul(one.by)).add(other.mul(two.by)), out.add(turns.mul(strands.inward)),
      ).add(start).toVar();
      const large = noiseAt(place).toVar();
      const both = large.x.toVar();
      if (fine) {
        If(fine.greaterThan(0), () => {
          both.assign(mix(both, noiseAt(place.mul(swirl.finer).add(vec3(0, large.y, large.x).mul(swirl.warp))).x, fine));
        });
      }
      const composed = (lumps: Float) => lumps.mul(large.y.mul(swirl.patches).add(1)).add(large.y.mul(swirl.broad)).mul(bunch.mul(swirl.bunches).add(1));
      sum.addAssign(vec3(composed(both), large.y, composed(large.x)).mul(weight));
      squares.addAssign(weight.mul(weight));
    }
    // Where both are seen, their mean is flatter than one of them.
    return sum.div(sqrt(squares)).mul(mix(0.4, 1, visible(tile.div(16)))).clamp(-1, 1);
  }

  /** Both values of the noise, -1 to 1, at a place given in tiles: round heads, and smooth. */
  const noiseAt = (place: Vector3Node): Vector2Node => vec4(cloud.noise.sample(place).level(int(0))).xy.mul(2).sub(1);

  /** 0 on the column to 1 where the funnel leaves the wall cloud. */
  const flareOf = (z: Float): Float => base.sub(z).smoothstep(...config.flare).oneMinus();

  /** How far the slow waves push the surface outward, as a share of the radius. `x`: all of them, `y` and `z`: two of them alone. */
  function wavesAt(q: Vector2Node, z: Float): Vector3Node {
    const angle = atan(q.y, q.x).toVar();
    const [first, second, third] = config.waveLengths;
    const [aside, oval, swell] = config.waves;
    const one = cos(angle.sub(waves.x).add(z.mul(2 * PI / first))).toVar();
    const two = cos(angle.sub(waves.y).mul(2).add(z.mul(2 * PI / second))).toVar();
    const three = cos(waves.z.sub(z.mul(2 * PI / third)));
    return vec3(one.mul(aside).add(two.mul(oval)).add(three.mul(swell)), one, two);
  }

  /** `dustAt` */
  function dustAt(r: Float, z: Float): Float {
    const { width } = dustConfig.sheath;
    const { strength, climbs, core, radius, height, top: highest } = dust;
    const up = z.max(0).toVar();
    const at = r.div(exp(up.div(height).negate()).oneMinus().mul(dustConfig.spread).add(1)).toVar();
    const skirt = ease(at.sub(core).div(radius.sub(core))).oneMinus().mul(ease(at.div(core)).oneMinus().mul(dustConfig.hollow).oneMinus())
      .mul(exp(up.div(height).negate()));
    const climbing = exp(squared(at.div(core).sub(0.9).div(width)).negate()).mul(ease(up.div(highest.max(1))).oneMinus()).mul(climbs);
    return z.lessThan(highest).and(strength.greaterThan(0)).select(skirt.add(climbing).min(1).mul(ease(up.div(highest.max(1)).sub(0.4).div(0.6)).oneMinus()), 0);
  }

  /** The strands without their small detail, for the slope of the surface. */
  const largeStrands: Strands = { strands: swirl.strands, smallShare: 0 };

  const horizon = config.horizon * PI / 180;

  /** Follows a ray through the funnel and the dust. Has to be called inside `Fn`. */
  function trace(sky: Sky, light: CloudLight, lightning: LightningNodes | null, { eye, direction, toSun, random, phases, spacing, limit }: VortexRay): Traced {
    const gathered = vec3(0).toVar();
    const through = float(1).toVar();
    const seenAt = float(0).toVar();

    If(present.greaterThan(0), () => {
      // The upright cylinder around the axis in which everything is.
      const lean = top.div(base).toVar();
      const wide = reach.max(dust.reach).add(bends.dot(vec3(1))).toVar();
      const from = eye.xy.sub(foot).sub(lean.mul(eye.z)).toVar();
      const way = direction.xy.sub(lean.mul(direction.z)).toVar();
      const square = way.dot(way).max(1e-8).toVar();
      const middle = from.dot(way).negate().div(square).toVar();
      const half = wide.mul(wide).sub(from.dot(from)).div(square).add(middle.mul(middle)).toVar();
      const climb = direction.z.abs().max(1e-6).mul(direction.z.lessThan(0).select(float(-1), 1)).toVar();
      // The wall cloud covers what is above its base from the eyes of a ray that comes from there.
      const upTo = direction.z.lessThan(0).select(ceiling.min(wall.w.max(collar.w).add(5)), ceiling);
      const [low, high] = [eye.z.negate().div(climb).toVar(), upTo.sub(eye.z).div(climb).toVar()];
      const start = middle.sub(sqrt(half.max(0))).max(low.min(high)).max(0).toVar();
      const end = middle.add(sqrt(half.max(0))).min(low.max(high)).toVar();
      limit?.(end);

      If(half.greaterThan(0).and(end.greaterThan(start)), () => {
        const speed = sqrt(square.add(direction.z.mul(direction.z))).add(bends.dot(bowAngles).div(base).mul(direction.z.abs())).toVar();
        // All of it is within a few hundred meters, where the light of the sky and the haze hardly change.
        const height = float(300);
        const wedge = rm.smoothstep(...config.wedge.radii).toVar(); // `wedgeShare`
        const sunlight = sky.sunlight(height).toVar();
        const { above, below } = sky.ambient(height);
        const [fromSky, fromGround] = [above.toVar(), below.toVar()];
        const around = light.sample(eye.add(direction.mul(start.add(end).mul(0.5))).toVar());
        const dustSun = passing(around.sunThickness).toVar();
        // A flash is a point far away. From behind it lights only the rain there, and the funnel is a dark outline before it.
        const flash = lightning ? lightning.onBody(eye.add(direction.mul(start.add(end).mul(0.5))).toVar(), direction).toVar() : vec3(0);
        // The base around the funnel shines from the inside like the rest of the cloud.
        const inCloud = (place: Vector3Node) => (lightning ? mix(flash, lightning.inCloud(place), isWall) : flash);
        const isWall = float(0).toVar();
        const rising = float(0).toVar(); // the slope of the lumps of the wall cloud toward the open side, as in cloud.ts

        /** Light that comes from the horizon at an azimuth, a unit vector, kcd/m²: the sky, or the rain before it. */
        const horizonAt = (side: Vector2Node): Vector3Node => {
          const [cosine, sine] = [Math.cos(horizon / 2), Math.sin(horizon / 2)];
          const twice = vec2(side.x.mul(side.x).sub(side.y.mul(side.y)), side.x.mul(side.y).mul(2));
          const isOpen = openness.mean.add(side.dot(openness.one)).add(twice.dot(openness.two)).clamp(0, 1);
          return mix(fromSky.mul(config.rainGlow / PI), sky.seen(vec3(side.x.mul(cosine), sine, side.y.mul(-cosine))), isOpen);
        };
        /** Light of the strip of sky under the base of the storm on a surface, klx: 2 L angle if it is upright. */
        const horizonLight = (normal: Vector3Node): Vector3Node => {
          const flat = normal.xy.length().toVar();
          return horizonAt(normal.xy.div(flat.max(1e-3)).toVar()).mul(flat.mul(2 * horizon));
        };
        // What a ray sees behind the funnel. Thin cloud passes most of this light on in the same direction.
        const behind = vec3(0).toVar();
        const flatWay = direction.xy.div(direction.xy.length().max(1e-4)).toVar();
        const overStrip = direction.z.div(direction.xy.length().max(1e-4)).smoothstep(horizon, 3 * horizon).toVar();
        behind.assign(mix(horizonAt(flatWay), fromSky.mul(light.sample(eye.add(direction.mul(end.add(3000))).toVar()).sky.mul(config.baseBehind / PI)), overStrip));

        // The side of the sun is the light one, and it keeps some of its light where the cloud hides the sun.
        const toSide = vec3(toSun.xy.div(toSun.xy.length().max(1e-3)), 0).toVar();
        const along = toSide.add(brightest.mul(config.key.fromSky)).add(vec3(0, 0, config.key.up)).normalize().toVar();
        // Seen half against the light, only a thin rim would be light. There this light comes a little from the front, so that a strip inside
        // the outline is seen. Straight against the light nothing changes, and the tornado stays dark.
        const toEye = vec3(from.div(from.length().max(1)), 0).toVar();
        const toward = along.dot(toEye).toVar();
        const sideways = along.sub(toEye.mul(toward)).toVar();
        const frontal = mix(toward, toward.min(0).mul(-config.key.turns).add(toward.max(0)), toward.smoothstep(...config.key.behind)).toVar();
        along.assign(sideways.div(sideways.length().max(1e-3)).mul(frontal.mul(frontal).oneMinus().max(0).sqrt()).add(toEye.mul(frontal)));
        // A thin rope lets light through from every side.
        const ropeLike = rm.smoothstep(...config.key.ropes).oneMinus().toVar();
        const { highSun } = config;
        const [fromHeight, toHeight] = highSun.elevations.map((degrees) => Math.sin(degrees * PI / 180)) as [number, number];
        const sunIsHigh = sky.toSun.y.smoothstep(fromHeight, toHeight).toVar();
        const keyFor = (usual: Float, least: number): Vector3Node => sunlight.mul(mix(mix(usual, least, wedge), 1, dustSun))
          .mul(vec3(...config.key.color).mul(1 / PI)).mul(depth.smoothstep(...config.key.young)).toVar();
        const keyLight = keyFor(mix(float(config.key.least), highSun.least, sunIsHigh), config.wedge.key[0]);
        const dustKey = keyFor(mix(float(config.key.least), highSun.dust.least, sunIsHigh), config.wedge.key[1]);
        // Where the sun reaches the tornado, its dark side stays dark.
        const evenly = sunIsHigh.mul(dustSun.oneMinus()).toVar();
        const dustDarkKey = mix(float(dustConfig.darkKey), highSun.dust.darkKey, evenly).toVar();
        const dustEdge = mix(float(config.key.edge[0]), highSun.dust.edge, evenly).toVar();

        const [leastKey, thinRope, wideFunnel] = config.key.thin;

        // How far below its tip there can be something of the funnel, m: the foot in the dust goes down to the ground.
        const longest = dust.strength.greaterThan(0).select(base, float(config.tip.below)).toVar();
        const t = start.toVar();
        const first = float(1).toVar();
        Loop({ start: int(0), end: int(vortexRay.steps), type: 'int', condition: '<' }, ({ i }) => {
          If(t.greaterThan(end), () => { Break(); });
          const place = eye.add(direction.mul(t)).toVar();
          const { z } = place;
          const q = place.xy.sub(axisAt(z)).toVar();
          const r = q.length().toVar();

          // The funnel. A thin one is drawn as wide as the rays can see it, and more transparent.
          const needed = neededAt(z).toVar();
          const width = widthAt(z).toVar();
          const radius = radiusFor(needed, width).toVar();
          const seen = spacing.mul(t).mul(vortexRay.thinnest).toVar();
          const drawn = radius.max(seen).toVar();
          const least = drawn.mul(vortexRay.radiusShare).clamp(vortexRay.leastStep, 12).max(t.mul(vortexRay.angle)).toVar();
          const apart = spacing.mul(t).toVar();
          const step = float(1e5).toVar();
          const density = float(0).toVar();
          const normal = vec3(0, 0, -1).toVar();
          const open = float(1).toVar();
          const flatness = float(1).toVar();
          const relief = float(0).toVar(); // cosine between the surface with its detail and the brightest light
          isWall.assign(0);
          rising.assign(0);
          const column = float(0).toVar(); // dust that winds up to a high tip
          const under = base.sub(z).sub(length).toVar(); // m below the tip
          If(needed.lessThan(1).or(under.lessThan(longest)), () => {
            const shape = shapeAt(place, q);
            const toWall = shape.lowered.smoothstep(...config.toWall).oneMinus().toVar();
            const move = drawn.mul(config.detail).min(config.mostDetail).toVar();
            const calmer = mix(1, float(config.wedge.waves), wedge);
            const swell = calmer.mul(config.waves[0] + config.waves[1] + config.waves[2]).mul(drawn).toVar();
            const reachOut = drawn.mul(wisps.reach).min(wisps.most).toVar();
            const aside = r.sub(drawn).sub(move.add(swell).add(reachOut)).toVar();
            const hangs = depth.mul(config.flareShare).min(config.flareDetail).min(drawn.mul(0.5)).toVar();
            const upward = shape.depth.negate().sub(config.flareDetail).toVar();
            step.assign(least);
            If(aside.greaterThan(0).and(upward.greaterThan(0)), () => {
              // Shorter than the way to the surface, which is hollow between the point beside and the point above.
              step.assign(aside.mul(upward).div(sqrt(aside.mul(aside).add(upward.mul(upward)))).mul(0.85).div(speed).max(least));
            });
            const change = vec3(shape.change, shape.change.dot(slopeAt(z).add(q.mul(shape.opening))).oneMinus()).toVar();
            const steep = change.length().toVar();
            // The limits are measured sideways, so there is less where the surface is nearly level.
            const upright = shape.change.length().div(steep).max(0.2).toVar();
            flatness.assign(mix(float(config.level), 1, upright.smoothstep(0.3, 0.8)));
            reachOut.mulAssign(mix(upright, 1, flareOf(z)));
            const isThin = radius.lessThan(seen).and(needed.greaterThan(0)).toVar();
            const smooth = isThin.select(r.sub(seen), shape.depth.negate().div(steep)).toVar();
            // The slope alone tells a way that is too long outside and too short inside, where the stretched surface is very steep. In a wide funnel the waves
            // are higher than that, and it would be hollow behind them. Where the wall cloud does not change the radius, the way is known.
            const exact = ease(shape.share.div(config.taper)).mul(wedge);
            smooth.assign(mix(smooth, smooth.min(r.sub(radius)), exact));
            const edge = drawn.mul(config.edgeShare).clamp(...config.edge).toVar();
            // The top of a thin rope is lit like the cloud into which it goes up.
            const thinness = rm.smoothstep(...config.ropes).oneMinus().toVar();
            // The light of the cloud goes over into that of the funnel more slowly than the relief does, or a rim is seen.
            const likeWall = shape.lowered.div(base).smoothstep(...config.lightToWall).oneMinus();
            isWall.assign(likeWall.max(base.sub(z).smoothstep(...config.melts).oneMinus().mul(thinness)));
            // On the column the detail is a share of the radius. Toward the cloud it hangs down in strands of its own size.
            const flare = flareOf(z).toVar();
            const most = mix(move.mul(mix(float(config.calm), 1, z.div(base).smoothstep(0.1, 0.7))), mix(hangs, cloudDetail.baseLumps, toWall).div(steep), flare).toVar();
            const [none, all] = config.rim.map((lowered) => thinness.mul(config.ropeRim - 1).add(1).mul(lowered)) as [Float, Float];
            If(shape.lowered.mul(1 + config.tornRim).lessThanEqual(none), () => {
              // Under the rim of the wall cloud, where only the cloud itself is drawn. Most steps are here.
              step.assign(step.max(r.sub(drawnReach).div(speed)));
            }).ElseIf(smooth.sub(most).sub(swell).sub(reachOut).lessThan(edge), () => {
              const detail = float(0).toVar();
              const broad = float(0).toVar();
              const lumps = float(0).toVar();
              const ahead = drawn.mul(config.relief).clamp(2, mix(...config.mostRelief, wedge)).max(apart.mul(0.7)).toVar();
              // Outside the surface the same noise is wound otherwise and tears the wisps. One call, because two would cost twice as much.
              const isOutside = smooth.sub(swell.mul(0.5)).sub(most.mul(0.6)).greaterThan(edge.mul(0.5)).toVar();
              const either = (name: keyof typeof swirl.strands): Float => isOutside.select(float(wisps.strands[name]), swirl.strands[name]).toVar();
              const chosen: StrandNodes = {
                strands: { around: either('around'), up: either('up'), turns: either('turns'), out: either('out'), inward: either('inward') },
                smallShare: isOutside.select(float(wisps.smallShare), swirl.smallShare).toVar(),
              };
              If(toWall.lessThan(1), () => {
                const own = detailAt(q, r, z, chosen, apart).toVar();
                detail.addAssign(own.x.mul(toWall.oneMinus()));
                broad.assign(own.y);
                lumps.assign(own.z);
              });
              If(toWall.greaterThan(0), () => { detail.addAssign(cloud.detailAt(place, float(0), { reach: t, rising }).mul(toWall)); });
              const wave = wavesAt(q, z).x.mul(drawn).mul(calmer).toVar();
              const furthest = drawn.mul(config.most[1]).add(drawn.mul(0.1).min(config.most[0])).mul(upright).toVar();
              const moved = wave.add(most.mul(detail)).toVar();
              moved.assign(mix(furthest.mul(tanh(moved.div(furthest))), moved, flare));
              const surface = smooth.sub(moved).toVar();
              const thin = radius.div(seen.max(1e-3)).min(1);
              const soft = edge.mul(mix(float(config.softness[0]), config.softness[1], broad.mul(0.5).add(0.5))).mul(z.smoothstep(...config.blurs.heights).oneMinus().mul(config.blurs.by).add(1)).toVar();
              const body = ease(float(0.5).sub(surface.div(soft))).toVar();
              // Toward its tip the funnel gets thin and falls apart.
              const overTip = under.negate();
              body.mulAssign(mix(float(config.tip.density), 1, ease(overTip.div(config.tip.height).add(detail.mul(config.tip.uneven)))));
              // Scraps that are torn off, outside the surface.
              const { density: thickest, from: begins, low: lowDown, high: atCloud, middle: between } = wisps;
              // Most of them hang low down and where the funnel leaves the cloud.
              const share = z.div(base).toVar();
              const often = share.smoothstep(...lowDown).oneMinus().max(share.smoothstep(...atCloud)).mul(1 - between).add(between);
              const away = smooth.sub(wave).div(reachOut.max(1)).max(0).toVar();
              const torn = detail.sub(away.mul(wisps.thinner)).smoothstep(...begins).mul(ease(away.oneMinus().mul(2.5))).mul(often).mul(wispShare.mul(thickest))
                .mul(depth.smoothstep(60, 250)).toVar();
              const rim = shape.lowered.mul(detail.mul(config.tornRim).add(1)).smoothstep(none, all).toVar();
              density.assign(body.max(torn).mul(isThin.select(thin.mul(thin), 1))
                .mul(rim).mul(shape.share.mul(10).clamp(0, 1)));
              // A thin rope goes up into the cloud without an end of its own.
              density.mulAssign(z.sub(base).add(broad.mul(config.melt)).smoothstep(-2 * config.melt, config.melt).mul(thinness).oneMinus());
              normal.assign(change.div(steep).negate());
              open.assign(mix(mix(float(config.crevice), cloudDrawing.crevice, toWall), 1, detail.mul(cloudDrawing.creaseContrast).add(0.5).clamp(0, 1)));
              If(body.greaterThan(0.03).and(toWall.lessThan(1)), () => {
                const beside = q.add(along.xy.mul(ahead)).toVar();
                const there = detailAt(beside, beside.length().toVar(), z.add(along.z.mul(ahead)).toVar(), largeStrands, apart).z;
                const rise = normal.dot(along).sub(there.sub(lumps).mul(most).mul(mix(...config.rough, flare)).mul(flatness).div(ahead)).toVar();
                relief.assign(rise.div(sqrt(rise.mul(rise).add(1))).mul(1.2).clamp(-1, 1));
              }).ElseIf(torn.greaterThan(0), () => {
                // Torn cloud has no surface of its own that could be turned to the light.
                relief.assign(normal.dot(along).mul(wisps.lit));
              });
              // The detail may move the surface away here but not a little farther on, so the way to the smooth one counts too.
              step.assign(surface.min(smooth).mul(0.6).max(rim.greaterThan(0).select(least, least.mul(vortexRay.underRim))));
            });
            const thick = rm.mul(config.foot.radius).max(seen).toVar();
            If(under.greaterThan(-20).and(r.lessThan(thick.mul(1.8 + config.foot.winds))), () => {
              const frays = detailAt(q, r, z, swirl, apart).x.mul(0.6).add(1);
              const reaches = ease(base.sub(length).div(config.tip.below).oneMinus()).toVar();
              const { winds, winding, dusty, young } = config.foot;
              const turn = z.div(winding).sub(waves.x).toVar();
              const besides = q.sub(vec2(cos(turn), sin(turn)).mul(thick.mul(winds)).mul(ease(under.div(winding)))).length();
              column.assign(exp(squared(besides.div(thick)).negate()).mul(frays.mul(frays)).mul(reaches.oneMinus()).mul(depth.smoothstep(...young)).mul(dust.strength.smoothstep(0, 0.3)).mul(thick.reciprocal().mul(16).clamp(1, 3)).mul(dusty)); // a thin one would not be seen
              density.assign(density.max(exp(squared(r.div(thick)).negate()).mul(ease(under.max(0).div(15))).mul(reaches).mul(frays).mul(config.foot.density)));
              normal.assign(vec3(q.div(r.max(1)), 0));
              relief.assign(normal.dot(along));
              step.assign(step.min(thick.mul(0.4).max(least)));
            });
          }).Else(() => {
            // Below its end. Only a ray that goes up can meet it.
            If(direction.z.greaterThan(1e-5), () => { step.assign(under.sub(longest).div(direction.z).max(least)); });
          });

          // The dust.
          const smoke = float(0).toVar();
          const billows = float(0).toVar();
          If(z.lessThan(dust.top).and(dust.strength.greaterThan(0)), () => {
            If(r.lessThan(dust.reach), () => {
              const wave = wavesAt(q, z.mul(0.5)).toVar();
              const [wider, higher] = dustConfig.uneven;
              // The waves lift and lower the whole cloud of dust but for its end at the top.
              const lift = wave.z.mul(0.6).sub(wave.y.mul(0.4)).mul(higher).mul(ease(z.div(dust.top)).oneMinus());
              const { around: [few, many], up: [long, short], higher: climbs, denser } = dustConfig.tongues;
              const angle = atan(q.y, q.x).sub(waves.x).toVar();
              const tongues = sin(angle.mul(few).sub(z.div(long)).add(wave.z.mul(1.5))).mul(0.6).add(sin(angle.mul(many).sub(z.div(short)).add(wave.y.mul(2))).mul(0.4)).toVar();
              const up = z.mul(lift.add(1)).mul(tongues.mul(climbs).oneMinus()).toVar();
              const envelope = dustAt(r.mul(wave.y.mul(wider).add(1)), up).toVar();
              const isDust = envelope.greaterThan(0.004).toVar();
              step.assign(step.min(dust.radius.div(vortexRay.dustSteps).min(vortexRay.mostDustStep).mul(random.mul(0.5).add(0.75))
                .mul(isDust.select(float(1), vortexRay.clearDustStep)).max(least)));
              If(isDust, () => {
                billows.assign(detailAt(q, r, z, dustConfig, apart).x);
                // Where the tip is near the ground, dust is drawn up around it and hides its end.
                const { width: across, density: thickest, above: over, reach: highest } = dustConfig.pillar;
                const tip = base.sub(length).max(0).toVar();
                const pillar = exp(squared(r.div(dust.core.mul(across))).negate()).mul(ease(up.sub(tip).add(billows.mul(over / 2)).div(over)).oneMinus())
                  .mul(ease(tip.div(highest)).oneMinus()).mul(billows.mul(0.7).add(1)).mul(thickest);
                smoke.assign(dust.strength.mul(envelope.add(billows.mul(ease(envelope.div(0.3))).mul(dustConfig.billows)).smoothstep(...dustConfig.edge).add(pillar)).mul(tongues.mul(denser).add(1)));
              });
            }).Else(() => { step.assign(step.min(r.sub(dust.reach).div(speed).max(least))); });
          }).ElseIf(direction.z.lessThan(-1e-5).and(dust.strength.greaterThan(0)), () => {
            step.assign(step.min(z.sub(dust.top).div(direction.z.negate()).max(least)));
          });

          smoke.addAssign(column);
          const cloudLoss = density.mul(cloudOptics.extinction).toVar();
          const dustLoss = smoke.mul(dustExtinction).toVar();
          const loss = cloudLoss.add(dustLoss).toVar();
          If(loss.greaterThan(1e-5), () => {
            If(cloudLoss.greaterThan(1e-4), () => { step.assign(step.min(float(vortexRay.depthPerStep).div(loss)).max(least)); });
            // The first step is cut at random, so that the steps of neighboring rays do not form rings.
            step.mulAssign(mix(1, random.mul(0.7).add(0.3), first));
            first.assign(0);
            const source = vec3(0).toVar();
            If(cloudLoss.greaterThan(1e-4), () => {
              // The way of the sunlight in the funnel is that in a cylinder. Farther on, and where
              // the funnel is only the base of the wall cloud, the cloud is in the grid of the light.
              const sunWay = toSun.xy.sub(slopeAt(z).mul(toSun.z)).toVar();
              const sunSquare = sunWay.dot(sunWay).max(1e-4).toVar();
              const across = q.dot(sunWay).toVar();
              const chord = sqrt(across.mul(across).sub(sunSquare.mul(r.mul(r).sub(drawn.mul(drawn)))).max(0)).sub(across).div(sunSquare)
                .clamp(0, 2000).mul(isWall.oneMinus()).toVar();
              const outward = normal.mul(CloudLight.cellAt(place).mul(0.6)).toVar();
              const beyond = light.sampleInside(place.add(toSun.mul(chord.min(400))).add(outward).toVar()).sunThickness;
              // Where the surface of the wall cloud is turned away from the sun, there is cloud on the way to it that the grid does not know.
              const hidden = normal.dot(toSun).negate().smoothstep(...config.wallShade.slopes).mul(config.wallShade.way * cloudOptics.extinction).mul(isWall);
              // The way through a wide funnel is that through its dense middle: with the density of its soft edge the low sun would shine through it in stripes.
              const onTheWay = cloudLoss.max(rm.smoothstep(...wallCloud.calmed).mul(cloudOptics.extinction));
              const thickness = chord.mul(onTheWay).add(beyond).add(hidden).toVar();
              const cosine = mix(open.mul(cloudOptics.deepCosine), normal.dot(toSun).max(0), exp(thickness.div(-10)));
              const near = light.sampleInside(place.add(outward).toVar());
              // The edge of the wall cloud hides the horizon from what is close below it.
              const seenStrip = wall.w.sub(z).div(config.shadow).clamp(0, 1).mul(isWall.oneMinus());
              const lit = relief.smoothstep(...config.key.edge).max(ropeLike.mul(mix(...config.key.rope, z.div(base).smoothstep(...config.key.ropeHeights)))).toVar();
              // The light from the side ends gradually toward the cloud, and at the outline there is less cloud that could send it back.
              const { fades, limb } = config.key;
              const own = base.sub(z).div(base).smoothstep(...fades).max(ropeLike).mul(mix(float(limb), 1, normal.dot(direction).negate().smoothstep(0, 0.6)));
              const turned = mix(mix(float(config.darkSide), highSun.darkSide, evenly), 1, lit);
              const shaded = mix(mix(mix(float(config.shaded), highSun.shaded, evenly), 1, lit), 1, isWall);
              // Along the ray, the funnel behind this point.
              const straight = q.dot(way).toVar();
              const rest = sqrt(straight.mul(straight).sub(square.mul(r.mul(r).sub(drawn.mul(drawn)))).max(0)).sub(straight).div(square).max(0);
              // The dust around the foot takes away the light from the side.
              const inDust = exp(dustLoss.mul(dust.core).mul(-0.6)).max(dustConfig.onFunnel).toVar();
              const glow = exp(rest.mul(cloudLoss).mul(-config.dense)).mul(isWall.oneMinus()).mul(inDust).mul(config.glow);
              const plain = fromSky.mul(near.sky).add(fromGround.mul(near.ground)).toVar();
              const inShade = light.shade(plain, near.sky).toVar();
              // The funnel is made of the same cloud, so in its brightness it has the color of the light that the base gets here.
              const beside = inShade.add(sunlight.mul(scatteredSun(phases, near.sunThickness, float(cloudOptics.deepCosine))).mul(light.direct(float(1))).mul(PI).mul(sky.mood.funnel)).toVar();
              const hue = beside.div(brightness(beside).max(1e-6)).toVar();
              const everywhere = mix(hue.mul(brightness(plain)).mul(sky.mood.body), inShade, isWall);
              const strip = horizonLight(normal).toVar();
              const fromStrip = mix(strip, hue.mul(brightness(strip)), lit.oneMinus().mul(config.sameHue));
              // A wide funnel begins near the rim of the wall cloud, which is upright and lit on one side only. There it is the same.
              const { slope: rimSlope, shaded: rimShaded, turns: rimTurns, heights: rimHeights } = config.wideRim;
              const atRim = rm.smoothstep(...wallCloud.calmed).toVar();
              const toOpen = q.dot(cloud.toOpen).div(r.max(1)).toVar();
              // Down this funnel the light ends slowly. With the end of `isWall`, halfway down, it was a bright strip over a dark body.
              const besideRim = mix(isWall, z.div(wall.w.max(1)).smoothstep(...rimHeights), atRim).toVar();
              const facing = normal.xy.dot(cloud.toOpen).mul(isWall.oneMinus()).mul(atRim.oneMinus()).mul(config.wallSlope).add(atRim.mul(toOpen).mul(rimSlope));
              const fromSide = light.fromHorizon(facing, rising.mul(-cloudDetail.baseLumps), near.side).mul(besideRim)
                .mul(mix(1, mix(float(rimShaded), 1, toOpen.smoothstep(...rimTurns)), atRim));
              source.addAssign(sunlight.mul(scatteredSun(phases, thickness, cosine)).mul(inDust).mul(shaded).mul(shaded).mul(shaded).mul(light.direct(isWall))
                .add(everywhere.mul(mix(vec3(...dustConfig.veil), vec3(1), inDust)).mul(shaded).add(fromStrip.mul(seenStrip).mul(turned).mul(inDust)).add(fromSide).mul(open).div(PI))
                .add(keyLight.mul(lit).mul(own).mul(flatness).mul(mix(leastKey, 1, drawn.smoothstep(thinRope, wideFunnel))).mul(isWall.oneMinus()).mul(inDust).mul(open))
                .add(mix(behind, hue.mul(brightness(behind)), config.glowHue).mul(sky.mood.body).mul(glow)).add(inCloud(place).mul(open)).mul(cloudLoss));
            });
            If(dustLoss.greaterThan(0), () => {
              // Dust is lit as a matte body that is round like its cloud, darker in its creases. It lets some of the light from
              // behind it through.
              const out = vec3(q.div(r.max(1)).mul(0.75), 0.66).toVar();
              const facing = vec3(out.x, out.z, out.y.negate());
              const [mean, most] = dustConfig.shade;
              const shade = billows.mul(most).add(mean).clamp(mean - most, mean + most);
              const fromHorizon = horizonLight(out).add(horizonLight(out.mul(vec3(-1, -1, 1))).mul(dustConfig.lucid));
              const sunny = out.dot(along).add(billows.mul(0.3)).smoothstep(dustEdge, config.key.edge[1]).toVar();
              const inKey = mix(dustColor, vec3(brightness(dustColor)), evenly.mul(sunny).mul(highSun.dust.paler));
              source.addAssign(dustColor.mul(sky.irradiance(facing, height, dustSun.mul(sky.gray.oneMinus()), around.sky).add(fromHorizon).mul(mix(float(dustConfig.dark), 1, sunny))
                .add(flash.mul(PI))).add(inKey.mul(dustKey).mul(PI).mul(mix(dustDarkKey, 1, sunny)))
                .mul(shade).mul(dustLoss).div(PI));
            });
            const passed = exp(loss.mul(step).negate()).toVar();
            const weight = through.mul(passed.oneMinus()).toVar();
            gathered.addAssign(source.div(loss).mul(weight));
            seenAt.addAssign(t.add(step.mul(0.5)).mul(weight));
            through.mulAssign(passed);
            If(through.lessThan(cloudDrawing.opaque), () => { Break(); });
          });
          // In the second half the steps are long enough to reach the end, or a ray along the base would show what is behind it.
          const left = int(vortexRay.steps).sub(i).toVar();
          t.addAssign(left.lessThan(vortexRay.steps / 2).select(step.max(end.sub(t).div(float(left))), step));
        });
      });
    });
    // What would let less than `opaque` pass lets nothing pass, without a step at this limit.
    const left = through.sub(cloudDrawing.opaque).max(0).div(1 - cloudDrawing.opaque).toVar();
    const more = left.oneMinus().div(through.oneMinus().max(1e-6)).toVar();
    return { gathered: gathered.mul(more), through: left, seenAt: seenAt.mul(more) };
  }

  /** Share of the sunlight that the funnel lets through to a place in front of it: its shadow in the haze. Without its detail. */
  function sunPast(place: Vector3Node, toSun: Vector3Node): Float {
    const lean = top.div(base).toVar();
    const from = place.xy.sub(foot).sub(lean.mul(place.z)).toVar();
    const way = toSun.xy.sub(lean.mul(toSun.z)).toVar();
    const nearest = from.dot(way).negate().div(way.dot(way).max(1e-6)).toVar();
    const z = place.z.add(toSun.z.mul(nearest)).toVar();
    const apart = from.add(way.mul(nearest)).length();
    const radius = shadow.mul(widthAt(z)).toVar();
    const isIn = present.greaterThan(0).and(nearest.greaterThan(0)).and(z.lessThan(base)).and(z.greaterThan(base.sub(length)));
    return isIn.select(apart.div(radius.max(1)).smoothstep(0.7, 1.3), 1);
  }

  /** Finds from which sides the light of the horizon reaches the tornado through the rain. */
  function showHorizon(maps: StormMoment['maps'], share: number, [x, y]: Vec2, bands: Bands): void {
    const sides = 8;
    const [one, two, main] = [openness.one.value.set(0, 0), openness.two.value.set(0, 0), brightest.value.set(0, 0, 0)];
    let sum = 0;
    for (let i = 0; i < sides; i++) {
      const angle = 2 * PI * i / sides;
      const [east, north] = [Math.cos(angle), Math.sin(angle)];
      let thickness = 0;
      for (let way = 250; way < 10_000 && maps.data.length > 0; way += 500) {
        const { rain, hail } = readPair(maps, share, [x + east * way, y + north * way, 200], bands);
        thickness += 500 * rainExtinction(rain, hail);
      }
      const passes = Math.exp(-thickness);
      sum += passes;
      one.x += passes * east * 2 / sides;
      one.y += passes * north * 2 / sides;
      two.x += passes * Math.cos(2 * angle) * 2 / sides;
      two.y += passes * Math.sin(2 * angle) * 2 / sides;
      main.x += passes * east;
      main.y += passes * north;
    }
    openness.mean.value = sum / sides;
    if (main.lengthSq() < 1e-6) main.x = 1;
    main.normalize();
  }

  let shownFrame: FunnelFrame | null = null;
  return {
    trace,
    sunPast,
    /** Where the tornado touches the ground, as a place. */
    foot: foot as Vector2Node,
    /** Of the vortex at a height, as a place. */
    axis: axisAt,
    /** The frame of the last `update`. */
    get shown() { return shownFrame; },
    /** For tests of the column alone, without the dust and the torn wisps beside it, until the next `update`. */
    showOnlyColumn() {
      dust.strength.value = 0;
      wispShare.value = 0;
    },
    /** What the tests compare with the CPU: `funnelDepthAt`, `dustAt`, the lowering without the wall cloud, `drawnRadius`. */
    probe(place: Vector3Node): Node<'vec4'> {
      const q = place.xy.sub(axisAt(place.z)).toVar();
      const shape = shapeAt(place, q);
      return vec4(shape.depth, dustAt(q.length(), place.z), lowering(q).depth, radiusFor(neededAt(place.z), widthAt(place.z)));
    },

    /** `swirlAt` for the funnel and for the dust. */
    probeSwirl(place: Vector3Node): Node<'vec4'> {
      const q = place.xy.sub(axisAt(place.z)).toVar();
      const r = q.length().toVar();
      return vec4(detailAt(q, r, place.z, swirl, float(0)).x, detailAt(q, r, place.z, dustConfig, float(0)).x, 0, 1);
    },

    /** Shows this moment from the next picture on. Returns the frame of the CPU, null if there is nothing to draw. */
    update({ run, state, maps, mapShare }: StormMoment, frame: CloudFrame): FunnelFrame | null {
      const shown = state.tornado && funnelFrame(frame, windFrame(run.wind, state), state);
      present.value = shown ? 1 : 0;
      shownFrame = shown;
      if (!shown) return null;
      foot.value.set(...shown.foot);
      wispShare.value = 1;
      top.value.set(...shown.top);
      bendEast.value.set(...shown.bend[0]);
      bendNorth.value.set(...shown.bend[1]);
      for (const [name, node] of Object.entries({ base, vm, rm, stretch, length, slim, flare: flareShare, reach, ceiling })) node.value = shown[name as 'base'];
      depth.value = Math.max(shown.depth, 0.01);
      shadow.value = Math.min(drawnRadius(shown.base / 2, { ...shown, slim: 1, flare: 0 }), config.widestShadow);
      waves.value.set(...shown.waves);
      drawnReach.value = rimReach(shown);
      showHorizon(maps, mapShare, shown.foot, bandsAt(run.wrapped, state));
      wall.value.set(shown.wall.x, shown.wall.y, shown.wall.radius, shown.wall.bottom);
      collar.value.set(shown.collar.x, shown.collar.y, shown.collar.radius, shown.collar.bottom);
      for (const [name, node] of Object.entries(dust)) node.value = shown.dust[name as keyof typeof dust];
      dustExtinction.value = grounds[shown.dust.ground].extinction;
      dustColor.value.copy(colorOf(shown.dust.ground));
      for (const [i, { start, time, weight }] of patterns.entries()) {
        const pattern = shown.swirl[i];
        if (!pattern) continue;
        start.value.set(...pattern.start);
        time.value = pattern.time;
        weight.value = pattern.weight;
      }
      return shown;
    },
  };
}
