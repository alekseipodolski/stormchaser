import { Color, DataTexture, FloatType, RedFormat, Vector2, Vector3, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Break, cos, exp, float, If, int, ivec2, Loop, mix, renderGroup, select, sin, sqrt, texture, uniform, uniformArray, vec2, vec3, vec4,
} from 'three/tsl';
import { cloudDrawing, cloudOptics } from '../config/cloud-drawing';
import { crops } from '../config/field';
import { dust as dustConfig, funnel as config, swirl, vortexRay } from '../config/funnel';
import { subvortices } from '../config/wind';
import type { CloudFrame } from '../storm/cloud';
import { funnelFrame } from '../storm/funnel';
import type { FunnelFrame } from '../storm/funnel';
import type { StormMoment } from '../storm/moment';
import { radiusOfDeficit, vortexProfile } from '../storm/vortex';
import { windFrame } from '../storm/wind';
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

export type FunnelNodes = ReturnType<typeof createFunnelNodes>;

/** Everything that shaders need to know about the funnel and the dust. Without an `update` there is none. */
export function createFunnelNodes(cloud: CloudNodes) {
  const present = number();
  const foot = pair();
  const top = pair();
  const [bendEast, bendNorth] = [uniform(new Vector3()).setGroup(renderGroup), uniform(new Vector3()).setGroup(renderGroup)];
  const bends = sqrt(bendEast.mul(bendEast).add(bendNorth.mul(bendNorth))); // m, size of each bow
  const base = number(1);
  const vm = number();
  const rm = number(1);
  const count = uniform(0, 'int').setGroup(renderGroup);
  const vortexValues = Array.from({ length: 1 + subvortices.count[1] }, () => new Vector4(0, 0, 0, 1)); // x, y, vm, rm
  const vortices = uniformArray<'vec4'>(vortexValues, 'vec4');
  const wall = four();                  // x, y, radius, bottom
  const collar = four();
  const depth = number(1);
  const extra = number();
  const reach = number();
  const ceiling = number();
  const dust = { strength: number(), core: number(1), radius: number(1), height: number(1), top: number(), reach: number() };
  const patterns = [0, 1].map(() => ({ start: uniform(new Vector3()).setGroup(renderGroup), time: number(), weight: number() }));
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

  /** Radius at which the tornado alone lowers the base by a share of `depth`, m. 0 if it does not. */
  function radiusFor(share: Float): Float {
    const position = share.clamp(0, 1).mul(radiusCells).toVar();
    const i = position.floor().min(radiusCells - 1).toVar();
    const entry = (index: Float) => vec4(radii.load(ivec2(int(index), 0))).x;
    const near = mix(entry(i), entry(i.add(1)), position.sub(i));
    const far = share.max(1e-6).mul(2 * vortexProfile.centralShare / vortexProfile.scale ** 2).reciprocal();
    // The tail is exact, and near 0 the table is too coarse for it.
    return sqrt(select(share.lessThan(tailShare), far, near)).mul(rm).min(reach.max(1));
  }

  /** The lowering, m, and its change with `q`. */
  function lowering(q: Vector2Node): { depth: Float; change: Vector2Node } {
    const sum = float(0).toVar();
    const change = vec2(0).toVar();
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }) => {
      const one = vortices.element(i).toVar();
      const d = q.sub(one.xy).toVar();
      const x = d.length().div(one.w).toVar();
      const strength = one.z.mul(one.z).div(g).toVar();
      sum.addAssign(strength.mul(deficitShare(x)));
      const spin = angularShare(x.mul(x)).toVar();
      change.subAssign(d.mul(strength.mul(spin).mul(spin).div(one.w.mul(one.w))));
    });
    return { depth: sum, change };
  }

  /** `funnelDepthAt`, with parts that the light and the detail need. Has to be called inside `Fn`. */
  function shapeAt(place: Vector3Node, q: Vector2Node) {
    const inWall = inside(wall, place).toVar();
    const share = inWall.max(inside(collar, place)).toVar();
    const lowered = lowering(q);
    const taper = ease(share.div(config.taper)).toVar();
    const bottom = mix(collar.w, wall.w, ease(inWall.div(0.2))).add(ease(share.div(0.15)).oneMinus().mul(45));
    return { depth: lowered.depth.mul(taper).sub(bottom.sub(place.z)).toVar(), lowered: lowered.depth.mul(taper).toVar(), change: lowered.change.mul(taper).toVar(), share };
  }

  /** The two patterns of the detail, turned by the wind around the vortex: places in tiles of the noise for a tile of 1 `rm`. */
  function turning(q: Vector2Node, z: Float, stretch: number): Vector3Node[] {
    const size = rm.max(swirl.leastRadius).toVar();
    const rate = vm.div(rm).toVar();
    const most = 2 * swirl.mostShear / swirl.period;
    const own = rate.mul(angularShare(q.dot(q).div(rm.mul(rm)))).sub(rate).clamp(-most, most).add(rate).toVar();
    return patterns.map(({ time, start }) => {
      const angle = own.mul(time).toVar();
      const [cosine, sine] = [cos(angle).toVar(), sin(angle).toVar()];
      const turned = vec2(q.x.mul(cosine).add(q.y.mul(sine)), q.y.mul(cosine).sub(q.x.mul(sine)));
      return vec3(turned, z.mul(stretch).sub(vm.mul(swirl.climb).mul(time))).div(size).add(start.mul(16)).toVar();
    });
  }

  /** The detail that turns with the wind, about -1 to 1. */
  function detailOf(places: Vector3Node[], smallShare: number): Float {
    const [large, small] = swirl.tiles;
    const values = places.map((place) => mix(cloud.noiseAt('x', place.div(large)), cloud.noiseAt('x', place.div(small)), smallShare));
    const [first, second] = patterns.map(({ weight }) => weight);
    if (!first || !second || !values[0] || !values[1]) throw new Error('There are two patterns.');
    // Where both are seen, their mean is flatter than one of them.
    return values[0].mul(first).add(values[1].mul(second)).div(sqrt(first.mul(first).add(second.mul(second))));
  }

  /** `dustAt` */
  function dustAt(r: Float, z: Float): Float {
    const { share, width } = dustConfig.sheath;
    const { strength, core, radius, height, top: highest } = dust;
    const up = z.max(0).toVar();
    const at = r.div(exp(up.div(height).negate()).oneMinus().mul(dustConfig.spread).add(1)).toVar();
    const skirt = ease(at.sub(core).div(radius.sub(core))).oneMinus().mul(ease(at.div(core)).mul(0.65).add(0.35))
      .mul(exp(up.div(height).negate()));
    const climbing = exp(squared(at.div(core).sub(0.9).div(width)).negate()).mul(ease(up.div(highest.max(1))).oneMinus()).mul(share);
    return z.lessThan(highest).and(strength.greaterThan(0)).select(skirt.add(climbing).min(1), 0);
  }

  const horizon = config.horizon * PI / 180;
  const { r: red, g: green, b: blue } = new Color(crops.soil.colors[0]);
  const dustColor = vec3(red, green, blue).mul(dustConfig.lightness);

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
      const upTo = ceiling.sub(direction.z.lessThan(0).select(float(config.overlap - 5), 0));
      const [low, high] = [eye.z.negate().div(climb).toVar(), upTo.sub(eye.z).div(climb).toVar()];
      const start = middle.sub(sqrt(half.max(0))).max(low.min(high)).max(0).toVar();
      const end = middle.add(sqrt(half.max(0))).min(low.max(high)).toVar();
      limit?.(end);

      If(half.greaterThan(0).and(end.greaterThan(start)), () => {
        const speed = sqrt(square.add(direction.z.mul(direction.z))).add(bends.dot(bowAngles).div(base).mul(direction.z.abs())).toVar();
        // All of it is within a few hundred meters, where the light of the sky and the haze hardly change.
        const height = float(300);
        const sunlight = sky.sunlight(height).toVar();
        const { above, below } = sky.ambient(height);
        const [fromSky, fromGround] = [above.toVar(), below.toVar()];
        const around = light.sample(eye.add(direction.mul(start.add(end).mul(0.5))).toVar());
        const dustSun = passing(around.sunThickness).toVar();
        // A flash is a point far away. A white surface that it lights sends out about twice what a drop in the air does.
        const flash = lightning ? lightning.inAir(eye.add(direction.mul(start.add(end).mul(0.5))).toVar()).mul(2).toVar() : vec3(0);
        // The base around the funnel shines from the inside like the rest of the cloud.
        const inCloud = (place: Vector3Node) => (lightning ? mix(flash, lightning.inCloud(place), isWall) : flash);
        const isWall = float(0).toVar();

        /** Light of the strip of sky under the base of the storm on a surface, klx: 2 L angle if it is upright. */
        const horizonLight = (normal: Vector3Node): Vector3Node => {
          const flat = normal.xy.length().toVar();
          const [cosine, sine] = [Math.cos(horizon / 2), Math.sin(horizon / 2)];
          const side = normal.xy.div(flat.max(1e-3)).mul(cosine).toVar();
          return sky.radiance(vec3(side.x, sine, side.y.negate())).mul(flat.mul(2 * horizon));
        };

        const t = start.toVar();
        const first = float(1).toVar();
        Loop({ start: int(0), end: int(vortexRay.steps), type: 'int', condition: '<' }, ({ i }) => {
          If(t.greaterThan(end), () => { Break(); });
          const place = eye.add(direction.mul(t)).toVar();
          const { z } = place;
          const q = place.xy.sub(axisAt(z)).toVar();
          const r = q.length().toVar();

          // The funnel. A thin one is drawn as wide as the rays can see it, and more transparent.
          const needed = base.sub(z).div(depth).toVar();
          const bound = needed.sub(extra.div(depth)).toVar();
          const radius = radiusFor(needed).toVar();
          const seen = spacing.mul(t).mul(vortexRay.thinnest).toVar();
          const drawn = radius.max(seen).toVar();
          const least = drawn.mul(vortexRay.radiusShare).clamp(vortexRay.leastStep, 12).max(t.mul(vortexRay.angle)).toVar();
          const move = drawn.mul(config.detail).min(config.mostDetail).toVar();
          const step = float(1e5).toVar();
          const density = float(0).toVar();
          const normal = vec3(0, 0, -1).toVar();
          const open = float(1).toVar();
          const rising = float(0).toVar(); // the slope of the lumps of the wall cloud toward the light
          isWall.assign(0);
          If(bound.lessThan(1), () => {
            const shape = shapeAt(place, q);
            const aside = r.sub(radiusFor(bound).max(seen)).sub(move).toVar();
            const upward = shape.depth.negate().sub(45).toVar();
            step.assign(least);
            If(aside.greaterThan(0).and(upward.greaterThan(0)), () => {
              // Shorter than the way to the surface, which is hollow between the point beside and the point above.
              step.assign(aside.mul(upward).div(sqrt(aside.mul(aside).add(upward.mul(upward)))).mul(0.85).div(speed).max(least));
            });
            const change = vec3(shape.change, shape.change.dot(slopeAt(z)).oneMinus()).toVar();
            const steep = change.length().toVar();
            const isThin = radius.lessThan(seen).and(needed.greaterThan(0)).toVar();
            const surface = isThin.select(r.sub(seen), shape.depth.negate().div(steep)).toVar();
            const edge = drawn.mul(config.edgeShare).clamp(...config.edge).toVar();
            const toWall = shape.lowered.smoothstep(...config.toWall).oneMinus().toVar();
            isWall.assign(toWall);
            const most = mix(move, float(45).div(steep), toWall).toVar();
            If(surface.sub(most).lessThan(edge.mul(0.5)), () => {
              const smooth = surface.toVar();
              const detail = float(0).toVar();
              If(toWall.lessThan(1), () => { detail.addAssign(detailOf(turning(q, z, swirl.stretch), swirl.smallShare).mul(toWall.oneMinus())); });
              If(toWall.greaterThan(0), () => { detail.addAssign(cloud.detailAt(place, float(0), { reach: t, rising }).mul(toWall)); });
              surface.subAssign(most.mul(detail));
              const thin = radius.div(seen.max(1e-3)).min(1);
              const [none, all] = config.leastDepth;
              density.assign(ease(float(0.5).sub(surface.div(edge))).mul(isThin.select(thin.mul(thin), 1))
                .mul(shape.lowered.smoothstep(none, all)).mul(shape.share.mul(10).clamp(0, 1)));
              normal.assign(change.div(steep).negate());
              open.assign(mix(mix(float(config.crevice), cloudDrawing.crevice, toWall), 1, detail.mul(cloudDrawing.creaseContrast).add(0.5).clamp(0, 1)));
              // The detail may move the surface away here but not a little farther on, so the way to the smooth one counts too.
              step.assign(surface.min(smooth).mul(0.6).max(least));
            });
          }).Else(() => {
            // Below its end. Only a ray that goes up can meet it.
            If(direction.z.greaterThan(1e-5), () => { step.assign(bound.sub(1).mul(depth).div(direction.z).max(least)); });
          });

          // The dust.
          const smoke = float(0).toVar();
          const billows = float(0).toVar();
          If(z.lessThan(dust.top).and(dust.strength.greaterThan(0)), () => {
            If(r.lessThan(dust.reach), () => {
              step.assign(step.min(dust.radius.div(vortexRay.dustSteps).mul(random.mul(0.5).add(0.75)).max(least)));
              const envelope = dustAt(r, z).toVar();
              If(envelope.greaterThan(0.004), () => {
                billows.assign(detailOf(turning(q, z, dustConfig.stretch), dustConfig.smallShare));
                smoke.assign(dust.strength.mul(envelope.add(billows.mul(ease(envelope.div(0.3))).mul(dustConfig.billows)).smoothstep(...dustConfig.edge)));
              });
            }).Else(() => { step.assign(step.min(r.sub(dust.reach).div(speed).max(least))); });
          }).ElseIf(direction.z.lessThan(-1e-5).and(dust.strength.greaterThan(0)), () => {
            step.assign(step.min(z.sub(dust.top).div(direction.z.negate()).max(least)));
          });

          const cloudLoss = density.mul(cloudOptics.extinction).toVar();
          const dustLoss = smoke.mul(dustConfig.extinction).toVar();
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
              const beyond = light.sample(place.add(toSun.mul(chord.min(400))).add(outward).toVar()).sunThickness;
              const thickness = chord.mul(cloudLoss).add(beyond).toVar();
              const cosine = mix(open.mul(cloudOptics.deepCosine), normal.dot(toSun).max(0), exp(thickness.div(-10)));
              const near = light.sample(place.add(outward).toVar());
              source.addAssign(sunlight.mul(scatteredSun(phases, thickness, cosine).mul(light.direct(isWall)))
                .add(light.shade(fromSky.mul(near.sky).add(fromGround.mul(near.ground)), near.sky.max(isWall.oneMinus()))
                  .add(mix(horizonLight(normal), light.fromHorizon(normal.xy.dot(cloud.toOpen), rising.mul(-45), near.side), isWall)).mul(open).div(PI)).add(inCloud(place).mul(open)).mul(cloudLoss));
            });
            If(dustLoss.greaterThan(0), () => {
              // Dust is lit as a matte body that is round like its cloud, darker in its creases. It lets some of the light from
              // behind it through.
              const out = vec3(q.div(r.max(1)).mul(0.75), 0.66).toVar();
              const facing = vec3(out.x, out.z, out.y.negate());
              const [mean, most] = dustConfig.shade;
              const shade = billows.mul(most).add(mean).clamp(mean - most, mean + most);
              const strip = horizonLight(out).add(horizonLight(out.mul(vec3(-1, -1, 1))).mul(dustConfig.lucid));
              source.addAssign(dustColor.mul(sky.irradiance(facing, height, dustSun, around.sky).add(strip).add(flash.mul(PI)))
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

  let shownFrame: FunnelFrame | null = null;
  return {
    trace,
    /** Where the tornado touches the ground, as a place. */
    foot: foot as Vector2Node,
    /** Of the vortex at a height, as a place. */
    axis: axisAt,
    /** The frame of the last `update`. */
    get shown() { return shownFrame; },
    /** For tests of the funnel alone, until the next `update`. */
    hideDust() { dust.strength.value = 0; },
    /** What the tests compare with the CPU: `funnelDepthAt`, `dustAt`, the lowering without the wall cloud, `funnelRadius`. */
    probe(place: Vector3Node): Node<'vec4'> {
      const q = place.xy.sub(axisAt(place.z)).toVar();
      const shape = shapeAt(place, q);
      return vec4(shape.depth, dustAt(q.length(), place.z), lowering(q).depth, radiusFor(base.sub(place.z).div(depth)));
    },

    /** Shows this moment from the next picture on. Returns the frame of the CPU, null if there is nothing to draw. */
    update({ run, state }: StormMoment, frame: CloudFrame): FunnelFrame | null {
      const shown = state.tornado && funnelFrame(frame, windFrame(run.wind, state), state);
      present.value = shown ? 1 : 0;
      shownFrame = shown;
      if (!shown) return null;
      foot.value.set(...shown.foot);
      top.value.set(...shown.top);
      bendEast.value.set(...shown.bend[0]);
      bendNorth.value.set(...shown.bend[1]);
      for (const [name, node] of Object.entries({ base, vm, rm, extra, reach, ceiling })) node.value = shown[name as 'base'];
      depth.value = Math.max(shown.depth, 0.01);
      count.value = shown.vortices.length;
      for (const [i, vortex] of shown.vortices.entries()) vortexValues[i]?.set(...vortex);
      wall.value.set(shown.wall.x, shown.wall.y, shown.wall.radius, shown.wall.bottom);
      collar.value.set(shown.collar.x, shown.collar.y, shown.collar.radius, shown.collar.bottom);
      for (const [name, node] of Object.entries(dust)) node.value = shown.dust[name as keyof typeof dust];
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
