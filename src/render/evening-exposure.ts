import type { Node } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { footage } from '../config/footage';

const { evening: config } = footage;

type Float = Node<'float'>;

/** How much of the exposure of the evening there is, 0..1, for a height of the sun in degrees. */
export function eveningShare(elevation: number): number {
  const { in: [from, full], out: [last, none] } = config.sun;
  return ease((from - elevation) / (from - full)) * ease((elevation - none) / (last - none));
}

/** What is left of it over the horizon, 0..1. `slope`: height over way of the view. `isLighter`: with the trial of a lighter rain. */
export function shareOverHorizon(slope: number, isLighter = false): number {
  const { share } = config.horizon;
  const { until } = isLighter ? config.lighter : config.horizon;
  return slope < 0 ? 0 : share + (1 - share) * ease(slope / until);
}

/** With the trial of a lighter rain: the warmth of a color between which it gets less of the exposure, for a height of the sun in degrees. */
export function warmBetween(elevation: number): [none: number, all: number] {
  const { from: { high, low }, sun: [from, to] } = config.lighter.warm;
  const sunk = ease((from - elevation) / (from - to));
  return [high[0] + (low[0] - high[0]) * sunk, high[1] + (low[1] - high[1]) * sunk];
}

/**
 * The brightness that a brightness of 0..1 gets with this share of the exposure. `warmth`: with the trial of a lighter rain, (red - blue) /
 * brightness of the color, and `between` is from `warmBetween`. The same as in `exposeForLights`, for the tests.
 */
export function eveningBrightness(value: number, share: number, warmth = 0, between = warmBetween(90)): number {
  const { dark: { from: [least, most], share: ofDark }, power, white } = config;
  const strength = share * (ofDark + (1 - ofDark) * ease((value - least) / (most - least)));
  const { left, lights: [low, high] } = config.lighter.warm;
  const [cold, warm] = between;
  const kept = 1 - (1 - left) * ease((warmth - cold) / (warm - cold)) * (1 - ease((value - low) / (high - low)));
  return value < white ? white * (value / white) ** (1 + power * strength * kept) : value;
}

/** Darkens a color of 0..1 as the screen gets it by its brightness and makes it richer. The brightest places stay, and dark ones change less. `lighter`: 1 with the trial of a lighter rain, else 0. `between`: from `warmBetween`. */
export function exposeForLights(color: Node<'vec3'>, share: Float, lighter: Float, between: Node<'vec2'>): Node<'vec3'> {
  const { dark, power, white, color: richer, lighter: { warm } } = config;
  const value = color.dot(vec3(0.2126, 0.7152, 0.0722)).toVar();
  const strength = share.mul(mix(dark.share, 1, smoothstep(...dark.from, value))).toVar();
  const warmth = smoothstep(between.x, between.y, color.r.sub(color.b).div(value.max(0.02)));
  const kept = warmth.mul(smoothstep(...warm.lights, value).oneMinus()).mul(lighter).mul(1 - warm.left).oneMinus();
  const to = value.lessThan(white).select(value.div(white).max(1e-4).pow(strength.mul(kept).mul(power).add(1)).mul(white), value).toVar();
  return mix(vec3(to), color.mul(to.div(value.max(1e-3))), strength.mul(richer).add(1));
}

/** `shareOverHorizon` for a pixel that covers this much of the slope. 0 on the ground. */
export function overHorizon(slope: Float, pixel: Float, lighter: Float): Float {
  const { horizon: { until: usual, share }, lighter: { until: higher } } = config;
  const until = mix(float(usual), higher, lighter);
  return mix(float(share), 1, smoothstep(0, until, slope)).mul(slope.div(pixel).add(0.5).saturate());
}
