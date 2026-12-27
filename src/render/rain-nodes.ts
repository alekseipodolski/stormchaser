import { Vector2, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Break, Fn, If, Loop, exp, float, int, luminance, max, mix, renderGroup, uniform, vec2, vec3 } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { overcast } from '../config/overcast';
import { cloudOptics, lowSun } from '../config/cloud-drawing';
import { nearRain, openStrip as strip, rainCurtain as curtain, rainDrawing as config, rainOptics, rainShafts as shafts, rainSnow, rainStreaks as streaks } from '../config/rain';
import type { CurtainKind } from '../config/rain';
import { rainbow } from '../config/rainbow';
import { rainBands } from '../config/precipitation';
import { noiseSize } from '../storm/cloud-noise';
import type { MapPair, StormMoment } from '../storm/moment';
import { bandsAt } from '../storm/rain-bands';
import { hailFactor, hailSlope, rainExtinction, rainFactor, rainPower, wetBox } from '../storm/rain-optics';
import { angularShare } from '../storm/vortex';
import { background, windFrame } from '../storm/wind';
import type { WindField } from '../storm/wind';
import type { StormState } from '../storm/types';
import type { Vec2 } from '../atmosphere/types';
import { passing } from './cloud-light';
import type { CloudLight } from './cloud-light';
import type { CloudNodes } from './cloud-nodes';
import type { LightningNodes } from './lightning';
import type { Sky } from './sky';
import type { StormNodes } from './storm-nodes';
import { byDay } from './by-day';
import { createRainbow } from './rainbow';

// Curtains of rain and hail for the rays of the cloud, docs/SPEC.md section 10, task 2.7. A `place` is that of cloud-nodes.ts:
// [east, north, up] in m from the mesocyclone. The rain is that of the map which the radar shows, `precipAt`.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

/** `rainExtinction` on the CPU, 1/m, for rain, mm/h, and hail, mm. */
export const extinctionOf = Fn(([water]: [Node<'vec2'>]) => {
  const rain = water.x.div(rainOptics.least).max(0).toVar();
  const l = float(hailSlope).div(water.y.max(0.05)).toVar();
  const x = l.mul(rainOptics.leastHail).toVar();
  const drops = rain.min(rain.pow(rainPower)).mul(rainFactor * rainOptics.least ** rainPower);
  return drops.add(l.pow(1.11).mul(x.mul(x.add(2)).add(2)).mul(exp(x.negate())).mul(hailFactor));
});

/** What a ray has gathered so far, all of them variables. `seenAt` is a sum of distances with the weights of the light. */
export interface RayLight {
  readonly gathered: Vector3Node;
  readonly through: Float;
  readonly seenAt: Float;
}

/** Rain along a ray, see `between`. */
export interface RainBetween {
  readonly light: Vector3Node;
  readonly seen: Float;         // as `seenAt`
  readonly passed: Float;       // through all of the rain
  readonly beforeCloud: Float;
  readonly beforeVortex: Float;
}

export interface Ray {
  /** Place of the camera and a unit vector. */
  readonly eye: Vector3Node;
  readonly direction: Vector3Node;
  /** Where it ends at the ground or far away, m. */
  readonly last: Float;
  /** 0..1, another one for each ray and frame. */
  readonly random: Float;
}

/** A place on the way of a ray, m, and the share of the light that it hides. */
interface Stop { readonly at: Float; readonly hidden: Float }
const { glow } = overcast;
/** 1/m, the extinctions of `rainbow.least`. */
const bowFrom = [rainExtinction(rainbow.least[0], 0), rainExtinction(rainbow.least[1], 0)] as const;
type Widened<T> = T extends number ? number : T extends readonly [number, number, number] ? readonly [number, number, number] : readonly [number, number];
/** `rainSnow` or `rainStreaks`. */
type Snow = { readonly [K in keyof typeof rainSnow]: Widened<(typeof rainSnow)[K]> };
type Visit = (t: Float, place: Vector3Node, extinction: Float, step: Float, before: Float, density: Float) => void;
/** Of the rain at a place: its extinction as it is drawn, 1/m, and how dense the strand there is, 1 where most of the light of all strands comes from. */
type RainAt = (place: Vector3Node) => Node<'vec2'>;

export class RainNodes {
  /** Distance from the camera at which the curtains begin, m. Closer to it near-rain.ts draws the rain. */
  readonly nearReach = uniform(0).setGroup(renderGroup);
  /** Extinction of the rain at the camera as it is drawn, 1/m, 0 where none is drawn near it. */
  readonly atCamera = uniform(0).setGroup(renderGroup);
  readonly #storm: StormNodes;
  readonly #cloud: CloudNodes;
  readonly #light: CloudLight;
  readonly #sky: Sky;
  readonly #lightning: LightningNodes;
  readonly #from = uniform(new Vector3()).setGroup(renderGroup);
  readonly #to = uniform(new Vector3(-1, -1, -1)).setGroup(renderGroup);
  readonly #lean = uniform(new Vector2()).setGroup(renderGroup);  // m sideways for every m of the fall, without the mesocyclone
  readonly #turn = uniform(new Vector2(0, 1)).setGroup(renderGroup);  // the same from the mesocyclone: 1/m at its axis, and its radius, m
  readonly #fallen = shafts.tiles.map(() => uniform(0).setGroup(renderGroup));
  /** Share of the light from the horizon that the rain around the camera leaves on the field. 1 until the rain there is drawn. */
  readonly fromSide = exp(this.atCamera.sub(nearRain.leastHidden / (nearRain.layers.at(-1) ?? 1)).max(0).mul(-config.fieldShadow));
  /** Share of the extinction that is drawn in rain that is not heavy. 1 for comparisons with the map. */
  readonly veil = uniform(config.veil).setGroup(renderGroup);
  /** 0 leaves out the shafts, for comparisons with the map. */
  readonly shaftShare = uniform(1).setGroup(renderGroup);
  readonly #bandStep = uniform(1e7).setGroup(renderGroup);  // m, the longest step in the bands of rain-bands.ts, without them no limit
  readonly #rainbow = createRainbow();
  readonly #snowLean = uniform(new Vector2()).setGroup(renderGroup);  // as `#lean`, for `rainSnow`
  readonly #snowBend = uniform(new Vector2()).setGroup(renderGroup);  // 1/m, how fast that grows on the way down, for `rainStreaks`
  readonly #snowFallen = rainSnow.tiles.map(() => uniform(0).setGroup(renderGroup));
  readonly #cells = rainSnow.tiles.map(() => uniform(new Vector2()).setGroup(renderGroup));  // tiles, of the pattern of `rainStreaks`, which drifts with the wind of the anvil
  readonly #snow: Snow | null;
  readonly #melting = uniform(4000).setGroup(renderGroup);  // m, see `StormRun`
  #pair: MapPair | null = null;

  constructor(sky: Sky, cloud: CloudNodes, light: CloudLight, storm: StormNodes, lightning: LightningNodes, kind: CurtainKind = curtain.kind) {
    this.#sky = sky;
    this.#cloud = cloud;
    this.#light = light;
    this.#storm = storm;
    this.#lightning = lightning;
    this.#snow = kind === 3 ? rainSnow : kind === 4 ? streaks : null;
    if (this.#snow) this.#rainAt = this.#snowfall(this.#snow);
    else if (kind === 1 || kind === 2) this.#rainAt = this.#curtain(kind);
  }

  /** Shows this moment from the next picture on. */
  update({ run, state, maps }: StormMoment): void {
    if (maps !== this.#pair) {
      this.#pair = maps;
      const box = wetBox(maps, config.wet);
      this.#from.value.set(...box?.from ?? [0, 0, 0]);
      this.#to.value.set(...box?.to ?? [-1, -1, -1]); // no ray meets it
    }
    this.#melting.value = run.melting;
    this.#bandStep.value = bandsAt(run.wrapped, state).strength > 0 ? config.bandStep : 1e7;
    const { speed, windHeight, tiles, stretch } = shafts;
    const { field, motion } = windFrame(run.wind, state);
    const { mesoV, mesoR } = state; // the whole rotation as in the precipitation map, also where a wide tornado has a part of it
    this.#lean.value.set(
      (background(field.backgroundU, windHeight) - motion[0]) / speed, (background(field.backgroundV, windHeight) - motion[1]) / speed,
    );
    this.#turn.value.set(mesoV / mesoR / speed, mesoR);
    for (const [i, tile] of tiles.entries()) {
      const fallen = this.#fallen[i];
      if (fallen) fallen.value = state.time * speed / (tile * stretch) % 1;
    }
    this.#updateSnow(field, motion, state);
  }

  #updateSnow({ backgroundU, backgroundV }: WindField, motion: Vec2, { pos, time }: StormState): void {
    const { tiles, speed, stretch } = rainSnow;
    const windAt = (height: number): Vec2 => [background(backgroundU, height), background(backgroundV, height)];
    /** m sideways for every m of the fall in this wind, for something that comes from a place that moves so. */
    const leanOf = ([u, v]: Vec2, [fromU, fromV]: Vec2, most: number): Vec2 => {
      const [x, y] = [(u - fromU) / speed, (v - fromV) / speed];
      const share = Math.min(1, most / Math.max(Math.hypot(x, y), 1e-3));
      return [x * share, y * share];
    };
    for (const [i, tile] of tiles.entries()) {
      const fallen = this.#snowFallen[i];
      if (fallen) fallen.value = time * speed / (tile * stretch) % 1;
    }
    if (this.#snow !== streaks) {
      this.#snowLean.value.set(...leanOf(windAt(rainSnow.windHeight), motion, rainSnow.leans));
      return;
    }
    const [cells, middle, low] = streaks.heights;
    const drift = windAt(cells);
    const [above, below] = [leanOf(windAt(middle), drift, streaks.leansMost[0]), leanOf(windAt(low), drift, streaks.leansMost[1])];
    this.#snowLean.value.set(...above);
    this.#snowBend.value.set(below[0] - above[0], below[1] - above[1]).divideScalar(2 * (cells - low));
    for (const [i, tile] of tiles.entries()) this.#cells[i]?.value.set((pos[0] - drift[0] * time) / tile % 1, (pos[1] - drift[1] * time) / tile % 1);
  }

  /** How much more or less than on the map it rains here, about 1 in the mean. Drops that fall together stay together. `high`: 1 at the anvil, see `rainCurtain`. */
  #shaft(place: Vector3Node, high: Float = float(0)): Float {
    // Seen from the storm the drops come down along a slanting line. This is where the one through this place meets the ground.
    const height = place.z.min(shafts.leanTop).toVar();
    const x = place.xy.length().div(this.#turn.y).toVar();
    // `angularShare` of the vortex, near enough: these lines only lean a little more or less.
    const turning = this.#turn.x.mul(angularShare(0)).div(x.mul(x).mul(angularShare(0) / 1.4).add(1)).toVar();
    const drift = this.#lean.add(vec2(place.y.negate(), place.x).mul(turning)).toVar();
    const slope = drift.length().max(1e-3);
    const landing = place.xy.add(drift.mul(slope.min(1).div(slope)).mul(height)).toVar();
    const noise = shafts.tiles.map((tile, i) => {
      const at = vec3(landing.div(tile), place.z.div(tile * shafts.stretch).add(this.#fallen[i] ?? 0)).add(0.5 / noiseSize);
      return this.#cloud.noise.sample(at).level(int(0)).y.mul(2).sub(1).mul(shafts.shares[i] ?? 0);
    }).reduce((sum, part) => sum.add(part));
    return noise.add(shafts.balance).mul(high.mul(curtain.strands).add(1).mul(shafts.contrast)).sub(high.mul(curtain.frayed)).mul(this.shaftShare).add(1).max(high.oneMinus().mul(shafts.least));
  }

  /** Share of an extinction, 1/m, that is drawn at a height. */
  #veilAt(height: Float, extinction: Float): Float {
    const isHigh = height.div(this.#cloud.bottom.max(1)).smoothstep(...config.veilTop);
    return mix(this.veil, 1, isHigh.max(extinction.smoothstep(...config.veilCore)));
  }

  /** What the rain that the veil leaves out lets through, where the drawn rain lets `passed` through. In the core, where nothing is left out, too little. */
  beforeGround(passed: Float): Float {
    return passed.pow(this.veil.reciprocal().sub(1));
  }

  /** What is drawn of an extinction at the camera, 1/m. */
  drawnNear(extinction: number): number {
    const [from, to] = config.veilCore;
    return extinction * (this.veil.value + (1 - this.veil.value) * ease((extinction - from) / (to - from)));
  }

  /** Extinction of rain and hail at a place as it is drawn, 1/m. Has to be called inside `Fn`. */
  extinctionAt(place: Vector3Node): Float {
    return this.#rainAt(place).x;
  }

  #rainAt: RainAt = (place) => {
    const smooth = extinctionOf(this.#storm.smoothRainAround(place)).toVar();
    smooth.mulAssign(this.#veilAt(place.z, smooth));
    const shaft = float(1).toVar();
    If(smooth.greaterThan(1e-6), () => { shaft.assign(this.#shaft(place)); });
    return vec2(smooth.mul(shaft), shaft.div(shafts.densest));
  };

  /** The same with the upper end of `rainCurtain`. A function of its own in the shader: its variables do not add to the memory that all of it shares. */
  #curtain(kind: 1 | 2): RainAt {
    const { from, lifted, thinnest, behind, power, rim, into } = curtain;
    return Fn(([place]: [Vector3Node]) => {
      const { x: underside, y: toRim, z: along } = this.#cloud.anvilOver(place.xy).toVar();
      const share = along.smoothstep(...behind).toVar();
      const over = place.z.sub(from).max(0).toVar();
      const high = over.div(underside.sub(from).max(1)).clamp(0, 1).toVar();
      const below = vec3(place.xy, place.z.min(over.mul(mix(float(1), lifted, share)).add(from)));
      const water = extinctionOf(this.#storm.smoothRainAround(below)).toVar();
      water.divAssign(water.mul(high.pow(power[kind]).mul(share).div(thinnest[kind])).add(1));
      If(over.greaterThan(0), () => { water.assign(water.max(extinctionOf(this.#storm.smoothRainAround(place)))); });
      const covered = toRim.div(-rim).smoothstep(0, 1).mul(underside.add(into).sub(place.z).div(into).smoothstep(0, 1));
      water.mulAssign(mix(float(1), covered, high.mul(5).smoothstep(0, 1).mul(share.mul(4).min(1))));
      water.mulAssign(this.#veilAt(place.z, water));
      const shaft = float(1).toVar();
      If(water.greaterThan(1e-6), () => { shaft.assign(this.#shaft(place, high.mul(share))); });
      return vec2(water.mul(shaft), shaft.div(shafts.densest));
    }).setLayout({ name: `rainWithCurtain${kind}`, type: 'vec2', inputs: [{ name: 'place', type: 'vec3' }] }) as RainAt;
  }

  /** `#curtain` with the strands of `rainSnow` or `rainStreaks`, which take the place of the shafts in it. */
  #snowfall(snow: Snow): RainAt {
    const { from, lifted, rim, into } = curtain;
    const isDrifting = snow === streaks;
    const behind: readonly [number, number] = isDrifting ? streaks.behind : curtain.behind;
    return Fn(([place]: [Vector3Node]) => {
      const { x: underside, y: toRim, z: along } = this.#cloud.anvilOver(place.xy).toVar();
      const over = place.z.sub(from).max(0).toVar();
      const falls = along.smoothstep(...behind).mul(place.z.sub(this.#melting).smoothstep(...snow.melted)).toVar();
      const map = extinctionOf(this.#storm.smoothRainAround(place)).toVar();
      const water = map.toVar();
      const isSnow = float(0).toVar();
      const density = float(1).toVar();
      If(falls.greaterThan(0), () => {
        // Where the strand through this place would meet the ground, as in `#shaft`, or where the cell is that it comes from.
        const fall = isDrifting ? place.z.negate().add(streaks.heights[0]).max(0).toVar() : place.z.negate();
        const start = place.xy.sub((isDrifting ? this.#snowLean.add(this.#snowBend.mul(fall)) : this.#snowLean).mul(fall)).toVar();
        const noise = snow.tiles.map((tile, i) => {
          const cells = this.#cells[i];
          const at = vec3(isDrifting && cells ? start.div(tile).add(cells) : start.div(tile), place.z.div(tile * snow.stretch).add(this.#snowFallen[i] ?? 0)).add(0.5 / noiseSize);
          return this.#cloud.noise.sample(at).level(int(0)).y.mul(2).sub(1).mul(snow.shares[i] ?? 0);
        }).reduce((sum, part) => sum.add(part)).toVar();
        const strand = mix(float(snow.between[0]), snow.between[1], noise.smoothstep(...snow.edges));
        const apart = mix(float(snow.apart[0]), snow.apart[1], place.xy.length().smoothstep(...snow.over)).toVar();
        const high = over.div(underside.sub(from).max(1)).sub(noise.mul(isDrifting ? apart.mul(snow.uneven / 0.4) : snow.uneven / 0.4)); // the noise is mostly between -0.4 and 0.4
        isSnow.assign(high.smoothstep(...snow.passes).mul(falls));
        const below = extinctionOf(this.#storm.smoothRainAround(vec3(place.xy, over.mul(lifted).add(from))));
        const most = float(snow.thick).div(isSnow.max(1e-4));
        const added = below.div(below.div(most).add(1)).mul(falls);
        const covered = toRim.div(-rim).smoothstep(0, 1).mul(underside.add(into).sub(place.z).div(into).smoothstep(0, 1)).toVar();
        const cover = mix(float(1), covered, falls.mul(4).min(1));
        // Where the curtain begins `cover` cuts off little, but heavy rain fills it at once: over the cloud there would be snow.
        water.assign(isDrifting ? max(map.mul(cover), added.mul(covered)) : max(map, added).mul(cover));
        water.mulAssign(mix(float(1), strand, apart.mul(isSnow)).mul(this.shaftShare).add(this.shaftShare.oneMinus()));
        density.assign(mix(float(1), strand.div(snow.densest), apart.mul(isSnow)));
      });
      water.mulAssign(this.#veilAt(place.z, water));
      If(water.greaterThan(1e-6), () => {
        const shaft = this.#shaft(place).toVar();
        water.mulAssign(mix(shaft, 1, isSnow));
        density.mulAssign(mix(shaft.div(shafts.densest), 1, isSnow));
      });
      return vec2(water, density);
    }).setLayout({ name: isDrifting ? 'rainWithStreaks' : 'rainWithSnow', type: 'vec2', inputs: [{ name: 'place', type: 'vec3' }] }) as RainAt;
  }

  /** Light of rain at a place, whiter where snow falls: that of the sun, and the rest. Also a function of its own. */
  #whitened(snow: Snow): (sun: Vector3Node, rest: Vector3Node, place: Vector3Node) => Vector3Node {
    const isShaded = snow === streaks;
    return Fn(([sun, rest, place]: [Vector3Node, Vector3Node, Vector3Node]) => {
      const isSnow = place.z.sub(this.#melting).smoothstep(...snow.melted).mul(place.xy.length().smoothstep(...snow.whitens)).toVar();
      const shaded = isShaded ? this.#cloud.anvilOver(place.xy).x.sub(place.z).div(streaks.shade).smoothstep(0, 1).oneMinus().mul(1 - streaks.lit).mul(isSnow) : float(0);
      const light = sun.mul(shaded.oneMinus()).add(rest).toVar();
      return mix(light, vec3(...snow.tint).mul(luminance(light)), isSnow.mul(snow.pale));
    }).setLayout({ name: isShaded ? 'streakLight' : 'snowLight', type: 'vec3', inputs: ['sun', 'rest', 'place'].map((name) => ({ name, type: 'vec3' })) }) as (sun: Vector3Node, rest: Vector3Node, place: Vector3Node) => Vector3Node;
  }

  /**
   * Light that rain with this extinction sends out, kcd/m², where nothing shines through it: `once * x + again * y + even`,
   * where x and y are the two phase functions of the cloud for the direction from the sun. `direction`: that of the view, for flashes. Rain has nearly the same mean
   * cosine: large drops have 0.88. `behind`: light from behind the storm, see
   * `#behind`, for the rain of a ray. `density`: that of the strand, see `RainAt`. `onDrops`: the sunlight for the rainbow on liquid drops, klx. The light that is taken away from the low sun, see `lowSun`, is left in it.
   */
  lightParts(place: Vector3Node, extinction: Float, direction?: Vector3Node, behind: Vector3Node = vec3(0), shadow: Float = float(strip.shadow), density: Float = float(1)): { once: Vector3Node; again: Vector3Node; even: Vector3Node; onDrops: Vector3Node } {
    const { second, diffuse, deepCosine } = cloudOptics;
    const { sunThickness, sky, ground, side } = this.#light.sampleInside(place);
    const falling = extinction.div(this.#veilAt(place.z, extinction)).toVar();
    const own = falling.mul(config.ownShadow) // the rain around takes light too, all of it
      .mul(place.z.div(this.#cloud.bottom.max(1)).smoothstep(...config.shadowTop).mul(config.highShadow - 1).add(1)).toVar();
    const thickness = sunThickness.add(own);
    const { above, below } = this.#sky.ambient(place.z);
    const high = place.z.div(this.#cloud.bottom.max(1)).smoothstep(...lowSun.rainFrom).mul(1 - lowSun.rainBelow).add(lowSun.rainBelow);
    const onDrops = this.#sky.sunlight(place.z);
    const sunlight = onDrops.mul(this.#light.direct(high)).toVar();
    const low = this.#light.lowLight.mul(side.mul(lowSun.inRain)).mul(exp(own.mul(-second.attenuation)));
    return {
      once: sunlight.mul(exp(thickness.negate())),
      onDrops: onDrops.mul(exp(thickness.negate())).mul(place.z.sub(this.#melting).smoothstep(...rainbow.melting).oneMinus()).mul(falling.smoothstep(...bowFrom)),
      again: sunlight.mul(exp(thickness.mul(-second.attenuation))).add(low),
      even: sunlight.mul(deepCosine * diffuse.strength / (4 * Math.PI)).div(thickness.mul(diffuse.fading).add(1))
        .add(this.#light.shade(above.mul(sky).add(below.mul(ground)), sky).mul(passing(own)).mul(config.ambient / Math.PI))
        .add(direction ? this.#lightning.inRain(place, direction, density) : this.#lightning.inAir(place)).add(behind.mul(exp(own.mul(shadow).negate()))),
    };
  }

  /**
   * Light of the sky at the horizon behind the storm that rain sends on to the eye, kcd/m², without a shadow of its own. Rain
   * scatters mostly forward, so in front of an open sky it glows in its color. The grid of the light tells how open the sky is
   * some way behind the mesocyclone, once for a ray. The more rain there is along the ray, the less of it comes through.
   */
  #behind({ eye, direction, last, random }: Ray): Vector3Node {
    const ahead = direction.xy.div(direction.xy.length().max(1e-3)).toVar();
    const there = eye.xy.add(ahead.mul(eye.xy.length().add(strip.beyond)));
    const open = this.#light.sample(vec3(there, strip.height).toVar()).sky.smoothstep(...strip.open).toVar();
    const { half, power, reads, reach } = strip.deep;
    const left = float(1).toVar();
    If(open.greaterThan(0.01), () => {
      const from = eye.xy.length().mul(strip.from[0]).toVar();
      const step = last.sub(from).clamp(0, reach).div(reads).toVar();
      const sum = float(0).toVar(); // the map is smooth, so a few places are enough
      Loop({ start: int(0), end: int(reads), type: 'int', condition: '<' }, ({ i }) => {
        const place = eye.add(direction.mul(float(i).add(random).mul(step).add(from))).toVar();
        sum.addAssign(extinctionOf(this.#storm.rainAround(place)));
      });
      // Where the storm closes the sky behind, this light is weak and stands for that of the storm itself, which stays.
      left.assign(mix(float(1), sum.mul(step).div(half).pow(power).add(1).reciprocal(), open));
    });
    // It fades away from the horizon as in the phase function of Henyey and Greenstein.
    const near = direction.z.div(strip.spread).pow2().add(1).pow(-1.5);
    const byDistance = (name: 'light' | 'clear') => mix(float(glow.near[name]), glow.far[name], eye.xy.length().smoothstep(...glow.from));
    const sky = this.#sky.radiance(vec3(ahead.x, strip.elevation, ahead.y.negate()).normalize(), { light: byDistance('light'), clear: byDistance('clear') });
    return sky.mul(open).mul(left).mul(near).mul(strip.strength).toVar();
  }

  /** Goes through the rain in steps. `visit` gets a point of the step, its extinction, its length, and what passed before it. No step crosses `stop`. */
  #march({ eye, direction, last, random }: Ray, visit: Visit, stop?: Stop): Float {
    const passed = float(1).toVar();
    const way = direction.abs().max(1e-6).mul(direction.lessThan(0).select(vec3(-1), vec3(1))).toVar();
    const [a, b] = [this.#from.sub(eye).div(way).toVar(), this.#to.sub(eye).div(way).toVar()];
    const [near, far] = [a.min(b).toVar(), a.max(b).toVar()];
    const t = near.x.max(near.y).max(near.z).max(this.nearReach).toVar();
    const end = far.x.min(far.y).min(far.z).min(last).toVar();
    const isWet = this.#to.x.greaterThan(this.#from.x);
    If(isWet.and(end.greaterThan(t)), () => {
      const coarse = max(end.sub(t).mul(config.share), float(config.coarse)).toVar();
      If(direction.z.lessThan(0), () => { coarse.assign(coarse.min(end.sub(t).mul(config.toGround).max(config.least))); });
      const longest = coarse.toVar();
      if (stop) {
        // Shorter steps find more of a narrow shaft. So the more `stop` hides, the more rays take them on the way to it, or one
        // would see its edge in the rain. The chance has to be another one than that for the place in the step.
        const isShort = random.mul(57).fract().lessThan(stop.hidden.mul(2));
        const before = max(end.min(stop.at).sub(t).mul(config.share), float(config.coarse));
        longest.assign(isShort.select(before.min(coarse), coarse));
        end.assign(stop.hidden.greaterThanEqual(1).select(end.min(stop.at), end));
      }
      const step = longest.toVar();
      const share = random.toVar();
      Loop({ start: int(0), end: int(config.steps), type: 'int', condition: '<' }, () => {
        If(t.greaterThanEqual(end).or(passed.lessThan(config.opaque)), () => { Break(); });
        const length = step.min(end.sub(t)).toVar();
        if (stop) {
          If(t.add(0.5).lessThan(stop.at), () => { length.assign(length.min(stop.at.sub(t))); }).Else(() => { longest.assign(coarse); });
        }
        const middle = t.add(length.mul(share)).toVar();
        share.assign(share.add(0.618034).fract());
        const place = eye.add(direction.mul(middle)).toVar();
        const { x: extinction, y: density } = this.#rainAt(place).toVar();
        const most = place.xy.length().lessThan(rainBands.outer[1]).select(longest.min(this.#bandStep), longest);
        const wanted = float(config.depthPerStep).div(extinction.max(1e-7)).clamp(config.least, most).toVar();
        // Too long for so much rain: the same way again in shorter steps.
        If(wanted.lessThan(length.mul(0.6)), () => { step.assign(wanted); }).Else(() => {
          If(extinction.greaterThan(1e-7), () => {
            visit(middle, place, extinction, length, passed, density);
            passed.mulAssign(exp(extinction.mul(length).negate()));
          });
          t.addAssign(length);
          step.assign(wanted.min(step.mul(2)));
        });
      });
      // Down to 0 without a jump, which the bright sky behind would show as a sharp line.
      passed.assign(passed.sub(config.opaque).max(0).div(1 - config.opaque));
    });
    return passed;
  }

  /** Share of the light that rain and hail let through along a ray. For the comparison with the CPU. */
  throughAlong(ray: Ray): Float {
    return this.#march(ray, () => {});
  }

  /** When it rains hard at the camera: ends a ray, a variable, where the rain hides everything. The rest of the cloud is not needed. */
  limit(end: Float, ray: Ray): void {
    If(this.atCamera.greaterThan(config.hiding), () => {
      const hiddenAt = float(1e7).toVar();
      const passed = this.#march(ray, (t) => { hiddenAt.assign(t); });
      If(passed.equal(0), () => { end.assign(end.min(hiddenAt)); });
    });
  }

  /**
   * The rain along a ray before, between and behind the cloud and the tornado that the ray has met. `vortexFirst`: the tornado is
   * the nearer one. The light is that which arrives at the eye. `toSun`: a unit vector, without it there is no rainbow.
   */
  between(cloud: RayLight, vortex: RayLight, vortexFirst: Node<'bool'>, ray: Ray, phases: Node<'vec2'>, toSun?: Vector3Node): RainBetween {
    const isSeen = (layer: RayLight) => layer.through.lessThan(0.999);
    const meanOf = ({ through, seenAt }: RayLight) => {
      const hidden = through.oneMinus().toVar();
      return hidden.greaterThan(0.001).select(seenAt.div(hidden.max(0.001)), 1e7).toVar();
    };
    const [cloudAt, vortexAt] = [meanOf(cloud), meanOf(vortex)];
    // Both are means, which can be the wrong way round where the two meet.
    If(isSeen(cloud).and(isSeen(vortex)), () => {
      If(vortexFirst, () => { cloudAt.assign(cloudAt.max(vortexAt)); }).Else(() => { vortexAt.assign(vortexAt.max(cloudAt)); });
    });
    const light = vec3(0).toVar();
    const seen = float(0).toVar();
    const [beforeCloud, beforeVortex] = [float(1).toVar(), float(1).toVar()]; // what the rain in front of each lets through
    const last = cloud.through.lessThan(0.01).select(ray.last.min(cloudAt), ray.last).toVar();
    const behind = this.#behind(ray);
    const shadow = byDay(float(strip.shadow), mix(float(strip.shadow), glow.far.shadow, ray.eye.xy.length().smoothstep(...glow.from).mul(this.#sky.gray)));
    // The storm hides that sky from the rain in front of it. A ray that goes past the storm or away from it has nothing between the two.
    const toStorm = ray.eye.xy.negate().normalize().dot(ray.direction.xy.div(ray.direction.xy.length().max(1e-3))).smoothstep(...strip.toStorm).toVar();
    const bow = toSun ? this.#rainbow(ray.direction, toSun) : vec3(0);
    const whitened = this.#snow && this.#whitened(this.#snow);
    const passed = this.#march({ ...ray, last }, (t, place, extinction, step, before, density) => {
      const lost = exp(extinction.mul(step).negate()).oneMinus().toVar();
      const [isBeforeCloud, isBeforeVortex] = [t.lessThan(cloudAt).toVar(), t.lessThan(vortexAt).toVar()];
      const weight = before.mul(lost).mul(isBeforeCloud.select(1, cloud.through)).mul(isBeforeVortex.select(1, vortex.through)).toVar();
      If(weight.greaterThan(0.002), () => {
        const reached = mix(float(1), t.div(ray.eye.xy.length().max(1)).smoothstep(...strip.from), toStorm);
        const { once, again, even, onDrops } = this.lightParts(place, extinction, ray.direction, behind.mul(reached), shadow, density);
        const fromSun = once.mul(phases.x).add(again.mul(phases.y));
        light.addAssign((whitened ? whitened(fromSun, even, place) : fromSun.add(even)).add(onDrops.mul(bow)).mul(weight));
      });
      seen.addAssign(t.mul(weight));
      const after = before.mul(lost.oneMinus()).toVar();
      If(isBeforeCloud, () => { beforeCloud.assign(after); });
      If(isBeforeVortex, () => { beforeVortex.assign(after); });
    }, { at: vortexAt, hidden: vortex.through.oneMinus() });
    return { light, seen, passed, beforeCloud, beforeVortex };
  }
}
