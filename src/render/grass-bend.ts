import type { Node } from 'three/webgpu';
import { float, mix, vec2, vec3 } from 'three/tsl';
import { bend as config } from '../config/field';

// The shape of a blade in the wind, twice: in TypeScript for tests and for the CPU, and in TSL for the picture.
// tests/browser/grass.spec.ts compares the two.
//
// A blade is an arc of constant length. Its angle from the vertical grows evenly from the foot to the tip, so the place of
// any point on it has a closed form, and nothing is ever stretched. The load of the wind is the Cauchy number, drag over
// stiffness, which grows with the square of the speed (E. de Langre, "Effects of wind on plants", Annu. Rev. Fluid Mech. 40,
// 2008, known from summaries). While it is small a blade leans in proportion to it. A leaning blade offers less resistance,
// so the angle approaches a limit. The curve between the two, load / (1 + load), is ours.

/** Angles from the vertical, rad. */
export interface BladeAngles {
  readonly foot: number;
  readonly tip: number;
}

export interface BladeBend extends BladeAngles {
  /** Unit vector over the ground to which the blade leans, in the axes of the wind. */
  readonly direction: readonly [number, number];
}

/** 0 without wind, 0.5 at `bendSpeed`, close to 1 in a storm. */
export function bendShare(speed: number, bendSpeed: number): number {
  const load = (speed / bendSpeed) ** 2;
  return load / (1 + load);
}

/**
 * Bend of a blade. `wind`: m/s, two horizontal components. `droop`: how the blade hangs without wind, rad, in the same axes.
 * `bendSpeed`: m/s, wind at which it leans by half of the largest angle.
 */
export function bendBlade(wind: readonly [number, number], droop: readonly [number, number], bendSpeed: number): BladeBend {
  const speed = Math.hypot(...wind);
  const share = bendShare(speed, bendSpeed);
  const lean = config.maxAngle * share / Math.max(speed, 1e-6);
  const x = wind[0] * lean + droop[0] * (1 - share);
  const y = wind[1] * lean + droop[1] * (1 - share);
  const angle = Math.hypot(x, y);
  const tip = Math.min(angle, config.maxAngle);
  return {
    direction: angle > 1e-6 ? [x / angle, y / angle] : [1, 0],
    foot: tip * share * config.rootShare,
    tip,
  };
}

/** Place of the point at the share `t` of the length: along the lean and up, as shares of the length. */
export function bladePoint(t: number, { foot, tip }: BladeAngles): [along: number, up: number] {
  const half = (tip - foot) * t / 2;
  // The chord of an arc, sin(half) / half. The series is exact to 1e-7, because `half` is below 0.8.
  const square = half * half;
  const chord = t * (1 - square / 6 * (1 - square / 20 * (1 - square / 42)));
  return [chord * Math.sin(foot + half), chord * Math.cos(foot + half)];
}

export interface BladeBendNodes {
  readonly direction: Node<'vec2'>;
  readonly foot: Node<'float'>;
  readonly tip: Node<'float'>;
  readonly share: Node<'float'>;
}

/** The same as `bendBlade`. */
export function bendBladeNode(wind: Node<'vec2'>, droop: Node<'vec2'>, bendSpeed: Node<'float'>): BladeBendNodes {
  const speed = wind.length().toVar();
  const load = speed.div(bendSpeed).pow2().toVar();
  const share = load.div(load.add(1)).toVar();
  const lean = wind.mul(share.mul(config.maxAngle).div(speed.max(1e-6))).add(droop.mul(share.oneMinus())).toVar();
  const angle = lean.length().toVar();
  const tip = angle.min(config.maxAngle).toVar();
  return {
    direction: angle.greaterThan(1e-6).select(lean.div(angle.max(1e-6)), vec2(1, 0)).toVar(),
    foot: tip.mul(share).mul(config.rootShare).toVar(),
    tip,
    share,
  };
}

/** The same as `bladePoint`. */
export function bladePointNode(t: Node<'float'>, foot: Node<'float'>, tip: Node<'float'>): Node<'vec2'> {
  const half = tip.sub(foot).mul(t).div(2).toVar();
  const square = half.mul(half).toVar();
  const series = float(1).sub(square.div(6).mul(float(1).sub(square.div(20).mul(float(1).sub(square.div(42))))));
  return sineAndCosine(foot.add(half)).mul(t.mul(series));
}

/**
 * Sine and cosine of an angle from 0 to `maxAngle` as series, with an error below 3e-6. The built-in ones may be wrong by
 * 2^-11 (WGSL specification, "Floating Point Accuracy"), and the software renderer of the tests uses a third of that.
 */
function sineAndCosine(angle: Node<'float'>): Node<'vec2'> {
  const square = angle.mul(angle).toVar();
  const series = (first: number) => [4, 3, 2, 1, 0].reduce<Node<'float'>>((inner, i) => {
    const n = 2 * i + first;
    return float(1).sub(square.div(n * (n + 1)).mul(inner));
  }, float(1));
  return vec2(angle.mul(series(2)), series(1));
}

/** How a whole stand leans, for the light: the sine of the angle and the normal of the upper sides, in scene axes. */
export function standNode(wind: Node<'vec2'>, bendSpeed: Node<'float'>): { lean: Node<'float'>; normal: Node<'vec3'> } {
  const { direction, foot, tip } = bendBladeNode(wind, vec2(0), bendSpeed);
  const angle = mix(foot, tip, 0.7).toVar();
  const lean = angle.sin().toVar();
  const flat = angle.cos();
  return { lean, normal: vec3(direction.x.mul(flat).negate(), lean, direction.y.mul(flat)).toVar() };
}
