import { Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { exp, float, int, Loop, renderGroup, uniform, uniformArray, vec3, vec4 } from 'three/tsl';
import type { Vec3 } from '../atmosphere/types';
import { cloudOptics } from '../config/cloud-drawing';
import { lightningDrawing as config } from '../config/rain';
import { createLightning, lightOf, longestFlash } from '../storm/lightning';
import type { Flash, Lightning } from '../storm/lightning';
import type { StormMoment, StormRun } from '../storm/moment';
import { FlashGuard } from './flash-guard';

// The light of the flashes of src/storm/lightning.ts for the cloud, the rain and the ground, docs/SPEC.md section 10, task 2.7.
// The bright channels are in lightning-channels.ts.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

/** Lights at the same time: two in the cloud and one below it for each flash. */
const counts = { inside: 2 * config.most, below: config.most };

/** Light of the flashes for shaders. A `place` is [east, north, up] in m from the mesocyclone. */
export interface LightningNodes {
  /** Whether there is a flash now. Without one the rest is 0. */
  readonly isLit: Node<'bool'>;
  /** The flashes that are shown now, for the CPU. */
  readonly shown: readonly unknown[];
  /** Light that a place deep in the cloud sends out in every direction, kcd/m². */
  inCloud(place: Vector3Node): Vector3Node;
  /** The same for a drop of rain near the eye, from all sides. */
  inAir(place: Vector3Node): Vector3Node;
  /** The same for rain that is seen along a unit vector: bright before a flash. `density`: that of the strand there, 1 is the mean. */
  inRain(place: Vector3Node, direction: Vector3Node, density: Float): Vector3Node;
  /** The same for a matte body, seen along a unit vector: bright if the light is on this side of it, dark if it is behind it. */
  onBody(place: Vector3Node, direction: Vector3Node): Vector3Node;
  /** Light on the level ground, klx, without its color. */
  onGround(place: Vector3Node): Float;
}

/**
 * How much more or less of the light in the cloud a strand of this density sends on, 1 in the mean. `behind`: 1 if the flash is far behind it as seen
 * from the eye, 0 and less if it is beside it or before it. The same as in `LightningLight.#ofStrand`, for the tests.
 */
export function shareOfStrand(density: number, behind: number, height: number): number {
  const { behind: darker, most, heights: [low, high] } = config.strands;
  const over = Math.min(Math.max((height - low) / (high - low), 0), 1);
  const away = Math.min(Math.max(density - 1, -most), most);
  return 1 - away * Math.max(behind, 0) * darker * over * over * (3 - 2 * over);
}

type Lights = ReturnType<typeof uniformArray<'vec4'>>;

const tint = vec3(...config.color);

export class LightningLight implements LightningNodes {
  readonly #inside = Array.from({ length: counts.inside }, () => new Vector4());
  readonly #below = Array.from({ length: counts.below }, () => new Vector4());
  readonly #insideNode = uniformArray<'vec4'>(this.#inside, 'vec4').setGroup(renderGroup);
  readonly #belowNode = uniformArray<'vec4'>(this.#below, 'vec4').setGroup(renderGroup);
  readonly #active = uniform(0).setGroup(renderGroup);
  readonly isLit = this.#active.greaterThan(0);
  readonly #guard = new FlashGuard();
  #run: StormRun | null = null;
  #lightning: Lightning | null = null;
  /** What is shown now, with the light of each. */
  shown: { readonly flash: Flash; readonly channel: number; readonly first: number }[] = [];

  /** `glowLimit` of the config, or less for a look of the picture that makes contrasts stronger. */
  glowLimit: number = config.glowLimit;

  /** 1 with the trial of strands that differ in the light of a flash. */
  readonly #strands = uniform(0).setGroup(renderGroup);

  /** Whether dense strands of the rain before a flash get less of its light, `strands` of the config: a trial until the author has decided. */
  get hasStrands(): boolean {
    return this.#strands.value === 1;
  }

  set hasStrands(isOn: boolean) {
    this.#strands.value = isOn ? 1 : 0;
  }

  /** Sums over lights that are on, `each` for a flash. `share` gets the vector to the light and its power, klm. */
  #sum(lights: Lights, each: number, share: (toLight: Vector3Node, power: Float) => Float, place: Vector3Node): Float {
    const sum = float(0).toVar();
    // A loop, and not one term for each light: nearly always there is no flash, and then this has to cost nothing.
    Loop({ start: int(0), end: int(this.#active.mul(each)), type: 'int', condition: '<' }, ({ i }) => {
      const light = vec4(lights.element(i)).toVar();
      sum.addAssign(share(light.xyz.sub(place).toVar(), light.w));
    });
    return sum;
  }

  /**
   * Light that is scattered again and again spreads like heat: P * 3 s / (4 π r) at the distance r, where 1/s is the way after
   * which it has forgotten its direction. The cloud ends somewhere and lets it out, so it also fades over `reach`.
   */
  inCloud(place: Vector3Node): Vector3Node {
    const s = cloudOptics.extinction * (1 - cloudOptics.asymmetry);
    return this.#sum(this.#insideNode, 2, (to, power) => {
      const r = to.dot(to).add(config.spread.inCloud ** 2).sqrt().toVar();
      return power.mul(3 * s).div(r).mul(exp(r.div(-config.reach)));
    }, place).div(16 * Math.PI ** 2).mul(tint);
  }

  /** Spread evenly over a sphere, and the light of the cloud as if it came from its middle. */
  #around(place: Vector3Node, share: (toLight: Vector3Node, rSquared: Float) => Float, shareInside = share): Float {
    const free = (part: typeof share) => (to: Vector3Node, power: Float) => {
      const rSquared = to.dot(to).add(config.spread.open ** 2).toVar();
      return power.div(rSquared.mul(4 * Math.PI)).mul(part(to, rSquared));
    };
    return this.#sum(this.#belowNode, 1, free(share), place)
      .add(this.#sum(this.#insideNode, 2, free(shareInside), place).mul(config.throughBase));
  }

  /** The light in the cloud that comes to a drop at this place, for `#around`: what goes through the base, and what the rain itself passes on, see `inRain` of the config. */
  #fromCloud(place: Vector3Node, ofStrand: (toLight: Vector3Node, r: Float) => Float = () => float(1)): (toLight: Vector3Node, rSquared: Float) => Float {
    const { strength, spread, low, heights } = config.inRain;
    const s = cloudOptics.extinction * (1 - cloudOptics.asymmetry);
    const share = place.z.smoothstep(...heights).mul(1 - low).add(low).mul(strength * 3 * s / config.throughBase);
    return (to, rSquared) => {
      const r = rSquared.add(spread ** 2 - config.spread.open ** 2).sqrt();
      return rSquared.div(r).mul(exp(r.div(-config.reach))).mul(share).mul(ofStrand(to, r)).add(1);
    };
  }

  /** `shareOfStrand` for a strand that is seen along a unit vector. */
  #ofStrand(place: Vector3Node, direction: Vector3Node, density: Float): (toLight: Vector3Node, r: Float) => Float {
    const { behind, most, heights } = config.strands;
    const less = density.sub(1).clamp(-most, most).mul(place.z.smoothstep(...heights)).mul(this.#strands).mul(behind).toVar();
    // `r` is never less than `spread`, so this goes from 0 to 1 over some km behind the strand.
    return (to, r) => to.dot(direction).div(r).max(0).mul(less).oneMinus();
  }

  inAir(place: Vector3Node): Vector3Node {
    return this.#around(place, () => float(1), this.#fromCloud(place)).div(4 * Math.PI).mul(tint);
  }

  inRain(place: Vector3Node, direction: Vector3Node, density: Float): Vector3Node {
    const { strength, asymmetry: g, reach } = config.curtain;
    // The phase function of Henyey and Greenstein, 1 in the mean.
    const phase = (to: Vector3Node, rSquared: Float) =>
      float(1 + g * g).sub(to.dot(direction).div(rSquared.sqrt()).mul(2 * g)).pow(-1.5).mul(exp(rSquared.sqrt().div(-reach))).mul((1 - g * g) * strength);
    return this.#around(place, phase, this.#fromCloud(place, this.#ofStrand(place, direction, density))).div(4 * Math.PI).mul(tint);
  }

  onBody(place: Vector3Node, direction: Vector3Node): Vector3Node {
    // The share of the lit side of a sphere that is seen, squared, is close to the phases of a matte sphere.
    const facing = (to: Vector3Node, rSquared: Float) => to.dot(direction).div(rSquared.sqrt()).oneMinus().mul(0.5).pow2();
    return this.#around(place, facing).div(Math.PI).mul(tint);
  }

  onGround(place: Vector3Node): Float {
    return this.#around(place, (to, rSquared) => to.z.max(0).div(rSquared.sqrt()));
  }

  /** Call once a frame, `seconds` of real time after the last one, with the exposure of the picture. */
  update({ run, state }: StormMoment, seconds: number, exposure: number): void {
    if (run !== this.#run) {
      this.#run = run;
      this.#lightning = createLightning(run);
    }
    const flashes = this.#lightning?.flashesBetween(state.time - longestFlash, state.time + 1e-9) ?? [];
    const lit = this.#guard.admit(flashes, seconds)
      .map((flash) => ({ flash, ...lightOf(flash, state.time - flash.time) }))
      .filter(({ glow }) => glow > 0)
      .toSorted((a, b) => b.glow - a.glow).slice(0, config.most);
    this.shown = lit;
    this.#active.value = lit.length;

    // At dusk the exposure is open, and the same flash would fill the screen with white.
    const s = cloudOptics.extinction * (1 - cloudOptics.asymmetry);
    const { inCloud: spread } = config.spread;
    const brightest = config.power.inCloud * 3 * s / (16 * Math.PI ** 2 * spread) * Math.exp(-spread / config.reach); // kcd/m²
    const limited = Math.min(1, this.glowLimit / (brightest * exposure));
    const [east, north] = state.pos;
    const set = (light: Vector4 | undefined, place: Vec3, power: number) => light?.set(place[0] - east, place[1] - north, place[2], power * limited);
    for (const light of [...this.#inside, ...this.#below]) light.w = 0;
    for (const [i, { flash: { kind, start, end, strength }, glow }] of lit.entries()) {
      const [first, second, below] = [this.#inside[2 * i], this.#inside[2 * i + 1], this.#below[i]];
      const between = (share: number): Vec3 => [0, 1, 2].map((k) => (start[k] ?? 0) + ((end[k] ?? 0) - (start[k] ?? 0)) * share) as unknown as Vec3;
      const power = config.power.inCloud * strength * glow;
      if (kind === 'toGround') {
        set(first, start, power);
        set(below, between(0.93), config.power.below * strength * glow);
      } else {
        set(first, between(0.2), power * 0.5);
        set(second, between(0.8), power * 0.5);
      }
    }
  }
}
