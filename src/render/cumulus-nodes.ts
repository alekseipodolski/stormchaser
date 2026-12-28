import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Break, If, Loop, exp, float, int, mix, renderGroup, texture, uniform, vec3, vec4 } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import type { Vec2 } from '../atmosphere/types';
import { cloudDrawing } from '../config/cloud-drawing';
import { cumulusAtDusk, cumulusDrawing as config, cumulusField, cumulusNearStorm, cumulusOptics } from '../config/cumulus';
import { sun } from '../config/sky';
import { cumulusHeldBack } from '../storm/cumulus';
import type { CumulusField } from '../storm/cumulus';
import type { StormMoment } from '../storm/moment';
import { passing, scatteredSun } from './cloud-light';
import type { CloudLight } from './cloud-light';
import type { CloudNodes } from './cloud-nodes';
import type { Ray } from './rain-nodes';
import type { Sky } from './sky';

// The small cumulus of src/storm/cumulus.ts for shaders. A `place` is that of cloud-nodes.ts: [east, north, up] from the mesocyclone.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

function mapTexture(data: Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>, size: number): DataTexture {
  const result = new DataTexture(data, size, size, RGBAFormat, data instanceof Uint16Array ? HalfFloatType : UnsignedByteType);
  result.minFilter = LinearFilter;
  result.magFilter = LinearFilter;
  result.wrapS = RepeatWrapping;
  result.wrapT = RepeatWrapping;
  result.needsUpdate = true;
  return result;
}

const wrap = (value: number, period: number) => value - Math.floor(value / period) * period;

/** How far `cumulusAtDusk` is, 0..1, for a height of the sun in degrees. */
export const cumulusDusk = (degrees: number): number => ease((degrees - cumulusAtDusk.sun[0]) / (cumulusAtDusk.sun[1] - cumulusAtDusk.sun[0]));

/** Extinction, 1/m, at a height over the base, m. */
const extinctionAt = (over: Float): Float => over.max(0).div(100).pow(cumulusOptics.power).mul(cumulusOptics.at100);
/** Optical thickness from the base up to this height. */
const thicknessBelow = (over: Float): Float => over.max(0).div(100).pow(cumulusOptics.power + 1).mul(100 * cumulusOptics.at100 / (cumulusOptics.power + 1));

/** The maps at a place, in m. */
interface MapNodes {
  readonly square: Float;           // of the height of the surface, m²
  readonly height: Float;           // of the nearest cloud
  readonly smooth: Float;           // optical thickness of the column, spread sideways
  readonly dissolving: Float;       // 0..1
  readonly density: Float;          // where it is full, 0..1
  readonly gone: Float;             // how much of the cloud the storm has taken away, 0..1
}

/** What a ray has met of them. */
export interface CumulusRay {
  readonly light: Vector3Node;      // without the air before them
  readonly through: Float;
  readonly distance: Float;         // m
}

export class CumulusNodes {
  /** 0 leaves them out. */
  readonly amount = uniform(1).setGroup(renderGroup);
  readonly #shapes = texture(mapTexture(new Uint16Array(4), 1));
  readonly #places = texture(mapTexture(new Uint8Array(4), 1));
  readonly #lean = uniform(new Vector2()).setGroup(renderGroup);
  readonly #shift = uniform(new Vector2()).setGroup(renderGroup);       // of the map, m
  readonly #detail = uniform(new Vector2()).setGroup(renderGroup);      // the same for the noise
  readonly #rise = uniform(0).setGroup(renderGroup);
  readonly #base = uniform(1000).setGroup(renderGroup);
  readonly #thickest = uniform(0).setGroup(renderGroup);
  /** How much the storm holds them down by now, 0..1. */
  readonly #storm = uniform(0).setGroup(renderGroup);
  /** 1 if there is an anvil at all. */
  readonly #anvil = uniform(0).setGroup(renderGroup);
  /** From a place in the shadow of the anvil to the anvil, m, east and north. */
  readonly #toAnvil = uniform(new Vector2()).setGroup(renderGroup);
  /** Whether they have the light of `cumulusAtDusk`. */
  isDim: boolean = cumulusAtDusk.isOn;
  readonly #dusk = uniform(0).setGroup(renderGroup);
  readonly #sky: Sky;
  readonly #cloud: CloudNodes;
  readonly #light: CloudLight;
  #shown: CumulusField | null = null;

  constructor(sky: Sky, cloud: CloudNodes, light: CloudLight) {
    this.#sky = sky;
    this.#cloud = cloud;
    this.#light = light;
  }

  update({ run: { cumulus, cloud }, state }: StormMoment): void {
    const { time, pos } = state;
    if (cumulus !== this.#shown) {
      this.#shown = cumulus;
      this.#shapes.value.dispose();
      this.#shapes.value = mapTexture(Uint16Array.from(cumulus.shapes, (value) => DataUtils.toHalfFloat(value)), cumulusField.cells);
      this.#places.value.dispose();
      this.#places.value = mapTexture(new Uint8Array(cumulus.places), cumulusField.coarse);
      this.#lean.value.set(...cumulus.lean);
      this.#base.value = cumulus.base;
      this.#thickest.value = cumulus.thickest;
    }
    const moved: Vec2 = [pos[0] - cumulus.wind[0] * time, pos[1] - cumulus.wind[1] * time];
    const shiftBy = (out: Vector2, tile: number) => out.set(wrap(moved[0], tile), wrap(moved[1], tile));
    shiftBy(this.#shift.value, cumulusField.tile);
    shiftBy(this.#detail.value, config.tile);
    this.#rise.value = wrap(config.rise * time, config.tile);
    const { azimuth, apparentElevation } = this.#sky.sun;
    const way = apparentElevation > 0 ? Math.min(cloud.top / Math.tan(apparentElevation), cumulusNearStorm.farthestShadow) : 0;
    this.#toAnvil.value.set(Math.sin(azimuth) * way, Math.cos(azimuth) * way);
    this.#dusk.value = this.isDim ? cumulusDusk(apparentElevation * 180 / Math.PI) : 0;
    this.#storm.value = cumulusHeldBack(cloud, state);
    this.#anvil.value = cloud.develops ? 1 : 0;
  }

  /** How much the storm holds the clouds down at a place, 0..1. As `cumulusHeldAt`. */
  #heldAt(place: Node<'vec2'>): Float {
    const { distance, anvil, shadow } = cumulusNearStorm;
    const free = this.#cloud.anvilRimAt(place).smoothstep(...anvil).min(this.#cloud.anvilRimAt(place.add(this.#toAnvil).toVar()).smoothstep(...shadow));
    return place.length().smoothstep(...distance).oneMinus().mul(this.#storm).max(free.oneMinus().mul(this.#anvil)).toVar();
  }

  /** Where the maps are read for a place: the tops lean with the shear. */
  #upright(place: Vector3Node): Node<'vec2'> {
    const over = place.z.sub(this.#base).max(0).toVar();
    return place.xy.sub(this.#lean.mul(over.mul(over).div(over.add(cumulusField.lean.from)))).toVar();
  }

  #placeAt(place: Node<'vec2'>): Node<'vec4'> {
    return vec4(this.#places.sample(place.add(this.#shift).div(cumulusField.tile)).level(int(0))).toVar();
  }

  /** As `cumulusLife`. */
  #lifeOf(lasting: Float, held: Float): Float {
    const { fading } = cumulusNearStorm;
    return lasting.sub(held.mul(1 + fading)).add(fading).div(fading).clamp(0, 1).mul(this.amount).toVar();
  }

  /** `life`: what the storm leaves of the cloud, 0..1. It may come from a place near by. */
  #read(place: Node<'vec2'>, life: Float): MapNodes {
    const map = vec4(this.#shapes.sample(place.add(this.#shift).div(cumulusField.tile)).level(int(0))).toVar();
    const height = map.y.mul(1000).max(50).toVar();
    const gone = life.oneMinus().toVar();
    return {
      // Mostly it gets thinner. If it only sank, a bank would fall into a heap of balls, the tops of its domes.
      square: map.x.mul(1e6).sub(gone.mul(height).mul(height).mul(life.lessThan(0.02).select(float(1.3), 0.4))).toVar(), height,
      smooth: map.z.mul(life).toVar(), dissolving: map.w.toVar(), density: mix(float(1), cumulusField.dissolving.density, map.w).mul(life), gone,
    };
  }

  /** Distance to the surface, m, about. `lumps`: how large they are, m, and `heads` gets their noise where they are. */
  #surface(place: Vector3Node, { square, height, dissolving, gone }: MapNodes, torn: Float, lumps: Float, heads: Float): Float {
    const over = place.z.sub(this.#base).toVar();
    // Exact over the top of a dome, and less than the way at its sides.
    const slope = over.max(0).add(square.max(0).sqrt()).max(height.mul(cumulusField.flank));
    const surface = over.mul(over).sub(square).div(slope).add(gone.mul(2 * config.lumps[0])).toVar();
    const { lift, highestLift } = cumulusField.dissolving;
    const bottom = dissolving.mul(height.mul(highestLift).min(lift)).toVar();
    If(lumps.greaterThan(1).and(surface.abs().lessThan(lumps.mul(1.1).add(config.edge[1]))), () => {
      const finer = height.lessThan(config.smallHeads).select(float(2), 1);
      const noise = this.#cloud.noiseAt('x', vec3(place.xy.add(this.#detail), place.z.sub(this.#rise)).div(config.tile).mul(finer)).toVar();
      heads.assign(noise.mul(over.smoothstep(...config.overBase)));
      const { from: outsideFrom, share: outsideShare } = config.outside;
      const share = mix(float(1), outsideShare, surface.smoothstep(...outsideFrom));
      surface.subAssign(noise.max(noise.mul(config.hollows)).mul(lumps).mul(share).mul(over.smoothstep(0, config.lumpsAtBase)));
      // The base itself is smooth, so the lumps only change its rim. Only that of a torn cloud is ragged.
      bottom.addAssign(noise.mul(torn).mul(lumps).mul(config.raggedBase / config.lumps[1]));
    });
    return surface.max(bottom.sub(over));
  }

  #density(surface: Float, over: Float, height: Float, torn: Float): Float {
    const { width, until } = config.baseEdge;
    const crisp = mix(float(width), config.edge[0], over.div(until).clamp(0, 1));
    const edge = mix(crisp, config.edge[1], torn).mul(height.div(config.thickEdge.thickness).clamp(...config.thickEdge.range));
    return surface.negate().div(edge).smoothstep(0, 1);
  }

  /** Share of the sunlight that they leave on the ground at a place. Has to be called inside `Fn`. */
  sunOnGround(place: Vector3Node, toSun: Vector3Node): Float {
    const climb = toSun.z.max(0.05).toVar();
    const under = place.xy.add(toSun.xy.div(climb).mul(this.#base.add(120).sub(place.z))).toVar();
    const at = this.#placeAt(under);
    const life = this.#lifeOf(at.y, this.#heldAt(under));
    const through = (there: Node<'vec2'>) => {
      const { square, density } = this.#read(there, life);
      return passing(thicknessBelow(square.max(0).sqrt()).mul(density).div(climb));
    };
    const left = through(under).toVar();
    // The sun is a disc. Seen from the ground its upper and its lower edge stand behind places of the clouds that are h * angle / sin^2 of its
    // height apart: 750 m with the sun at 7.6 degrees. A sharp shadow was a dark line in the distance.
    If(climb.lessThan(config.penumbra.below), () => {
      const reach = toSun.xy.mul(this.#base.sub(place.z).mul(sun.angularRadius).div(climb.mul(climb))).toVar();
      const { places } = config.penumbra;
      for (const share of places) left.addAssign(through(under.add(reach.mul(share))));
      left.divAssign(places.length + 1);
    });
    return mix(float(1), left, this.#cloud.present);
  }

  /** Follows a ray as far as `limit`, m. Has to be called inside `Fn`. */
  along({ eye, direction, toSun, random, phases }: Pick<Ray, 'eye' | 'direction' | 'random'> & { toSun: Vector3Node; phases: Node<'vec2'> }, limit: Float): CumulusRay {
    const sky = this.#sky;
    const light = vec3(0).toVar();
    const through = float(1).toVar();
    const seenAt = float(0).toVar();
    // The layer between the base and the highest top.
    const climb = direction.z.abs().max(1e-5).mul(direction.z.lessThan(0).select(float(-1), 1)).toVar();
    const a = this.#base.sub(eye.z).div(climb).toVar();
    const b = this.#base.add(this.#thickest).add(config.headroom).sub(eye.z).div(climb).toVar();
    const t = a.min(b).max(0).toVar();
    const end = a.max(b).min(limit).min(config.farthest[1]).toVar();
    const rims = mix(float(1), config.rims.share, direction.dot(toSun).smoothstep(...config.rims.toSun)).toVar();
    // How fast it crosses the maps. They lean with the height.
    const flat = direction.xy.length().add(direction.z.abs().mul(this.#lean.length())).max(1e-3).toVar();
    const sunClimb = toSun.z.max(0.1).toVar();
    // The storm changes slowly from place to place, so its shadow is read once for a ray.
    const around = { sunThickness: float(-1).toVar(), sky: float(1).toVar(), ground: float(1).toVar() };
    t.addAssign(random.mul(config.leastStep));

    If(this.amount.greaterThan(0).and(this.#cloud.present.greaterThan(0)), () => {
      Loop({ start: int(0), end: int(config.steps), type: 'int', condition: '<' }, ({ i: taken }) => {
        If(t.greaterThan(end), () => { Break(); });
        const place = eye.add(direction.mul(t)).toVar();
        const upright = this.#upright(place);
        const late = float(taken).sub(config.patience).max(0).div(config.haste).toVar();
        const least = t.mul(config.stepAngle).max(config.leastStep).mul(late.mul(late).add(1)).toVar();
        const at = this.#placeAt(upright);
        // Over the level only the high clouds count, but a ray that goes down gets back to the others.
        const overLevel = place.z.sub(this.#base).sub(cumulusField.level).toVar();
        const isHigh = overLevel.greaterThan(0).toVar();
        const away = isHigh.select(at.w, at.x).mul(cumulusField.farthest).toVar();
        const step = away.div(flat).toVar();
        If(isHigh.and(climb.lessThan(0)), () => { step.assign(step.min(overLevel.div(climb.negate()).add(1)).max(at.x.mul(cumulusField.farthest).div(flat))); });
        step.assign(step.max(least));
        If(away.lessThan(cumulusField.farthest * 2 / 255), () => {
          const life = this.#lifeOf(at.y, this.#heldAt(place.xy));
          const torn = at.z;
          const map = this.#read(upright, life);
          const { height } = map;
          const withLumps = height.smoothstep(...config.lumpsFor).max(map.dissolving).max(t.smoothstep(...config.lumpsNear).oneMinus())
            .mul(t.smoothstep(...config.lumpsUntil).oneMinus()).mul(mix(float(1), config.lumpsOfOld, map.dissolving));
          const lumps = mix(float(config.lumps[0]), config.lumps[1], torn).mul(height.div(config.lumpsBy.thickness).clamp(...config.lumpsBy.range))
            .mul(withLumps).toVar();
          const heads = float(0).toVar();
          const surface = this.#surface(place, map, torn, lumps, heads).toVar();
          step.assign(surface.min(config.longestStep).mul(random.mul(0.3).add(0.45)).max(least));
          const over = place.z.sub(this.#base).max(0).toVar();
          const faint = height.smoothstep(...config.faint.thickness).oneMinus().mul(t.smoothstep(...config.faint.distance)).mul(config.faint.most);
          const density = this.#density(surface, over, height, torn).mul(map.density).mul(faint.oneMinus()).toVar();
          If(density.greaterThan(1e-3), () => {
            const loss = density.mul(extinctionAt(over)).toVar();
            const longest = surface.mul(-config.deeper).clamp(least, least.mul(config.longerInside));
            step.assign(float(cloudDrawing.depthPerStep).div(loss.max(1e-5)).clamp(least, longest).mul(random.mul(0.5).add(0.75)));
            If(around.sunThickness.lessThan(0), () => {
              const storm = this.#light.sample(place);
              around.sunThickness.assign(storm.sunThickness);
              around.sky.assign(storm.sky);
              around.ground.assign(storm.ground);
            });
            // Toward the sun: close by from the shape, the rest from the column over the place.
            const share = over.div(height).clamp(0, 1).toVar();
            const column = map.smooth.mul(share.pow(cumulusOptics.power + 1).oneMinus()).toVar();
            const [near, far, farther] = config.sunSteps;
            const first = place.add(toSun.mul(near)).toVar();
            const firstSurface = this.#surface(first, this.#read(this.#upright(first), life), torn, lumps, float(0).toVar()).toVar();
            const firstOver = first.z.sub(this.#base).toVar();
            const rest = float(0).toVar();
            for (const way of [far, farther]) {
              const there = place.add(toSun.mul(way)).toVar();
              const mapThere = this.#read(this.#upright(there), life);
              const surfaceThere = this.#surface(there, mapThere, torn, float(0), float(0).toVar());
              const shareThere = there.z.sub(this.#base).div(mapThere.height).clamp(0, 1);
              rest.assign(rest.max(mapThere.smooth.mul(shareThere.pow(cumulusOptics.power + 1).oneMinus())
                .mul(surfaceThere.div(-config.sunEdge).add(0.5).clamp(0, 1)).div(sunClimb)));
            }
            const thickness = this.#density(firstSurface, firstOver, height, torn).mul(map.density).mul(extinctionAt(firstOver)).mul((near + far) / 2)
              .add(rest).add(around.sunThickness).toVar();
            const slope = firstSurface.sub(surface).div(near * 1.2).clamp(0, 1);
            const open = mix(float(config.crevice), 1, heads.mul(0.8).add(0.5).mul(2).clamp(0, 1)).toVar();
            // The sun on the surface, and what of it comes through the cloud to here.
            const fresh = exp(thickness.div(-10)).toVar();
            const passed = passing(column.add(around.sunThickness)).pow(config.passedPower).mul(sunClimb).mul(fresh.oneMinus()).mul(config.passed / Math.PI);
            const sunlit = sky.sunlight(sky.besideLayer(place.z)).mul(scatteredSun(phases.mul(rims), thickness, slope.mul(fresh)).add(passed));
            // The ground below is partly in the shadow of the cloud itself.
            const below = passing(map.smooth.sub(column).max(0)).mul(mix(passing(map.smooth), 1, config.openGround));
            const ambient = sky.ambient(sky.besideLayer(place.z));
            // Only the open sky over them is blue. The horizon, the lit storm and the ground between them send light that is nearly white:
            // the warm sunlight and the blue skylight together make a level gray surface white, also when the sun is low.
            const brightness = vec3(0.2126, 0.7152, 0.0722);
            // In the shadow of the storm nothing but this light is left, and there it may not add up to more than there is, see `inShadow`. The tops see all of the sky.
            const shadow = passing(around.sunThickness).oneMinus().toVar();
            const part = mix(float(1), config.inShadow, shadow).toVar();
            const besides = around.sky.oneMinus().mul(config.beside).add(share.mul(config.besides));
            // Without the sun nothing is warm, and the white from it and the blue from the sky no longer add up to gray, see `cumulusAtDusk`.
            const skyLight = ambient.above.dot(brightness).toVar();
            const dyed = (gray: Vector3Node) => mix(gray, ambient.above.mul(gray.dot(brightness).div(skyLight.max(1e-6))), this.#dusk.mul(cumulusAtDusk.blue));
            const toTop = passing(column).toVar();
            const fromAbove = ambient.above.mul(around.sky).mul(mix(part, 1, share)).mul(toTop.mul(toTop).mul(this.#dusk.mul(cumulusAtDusk.tops)).oneMinus());
            const fromSky = fromAbove.add(dyed(vec3(skyLight)).mul(besides)).mul(toTop);
            const fromGround = dyed(mix(ambient.below, vec3(ambient.below.dot(brightness)), config.neutral));
            // It takes the color of the shadow as the storm beside it does. In the sun it keeps its own.
            const everywhere = this.#light.shade(fromSky.add(fromGround.mul(below).mul(around.ground).mul(part)), mix(float(1), around.sky, shadow));
            const left = exp(loss.mul(step).negate()).toVar();
            const weight = through.mul(left.oneMinus()).toVar();
            light.addAssign(sunlit.add(everywhere.div(Math.PI)).mul(open).mul(weight));
            seenAt.addAssign(t.mul(weight));
            through.mulAssign(left);
            If(through.lessThan(cloudDrawing.opaque), () => { Break(); });
          });
        });
        t.addAssign(step);
      });
    });
    const hidden = through.oneMinus().toVar();
    const distance = seenAt.div(hidden.max(1e-4)).toVar();
    // Whatever is left of a ray that is nearly opaque would be a bright dot of sky.
    If(through.lessThan(cloudDrawing.opaque), () => { light.divAssign(hidden); through.assign(0); });
    const fade = distance.smoothstep(...config.farthest).oneMinus().toVar();
    return { light: light.mul(fade).toVar(), through: mix(float(1), through, fade).toVar(), distance };
  }
}
