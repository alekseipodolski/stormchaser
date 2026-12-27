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

/** What is left of it over the horizon, 0..1. `slope`: height over way of the view. */
export function shareOverHorizon(slope: number): number {
  const { until, share } = config.horizon;
  return slope < 0 ? 0 : share + (1 - share) * ease(slope / until);
}

/** The brightness that a brightness of 0..1 gets with this share of the exposure. The same as in `exposeForLights`, for the tests. */
export function eveningBrightness(value: number, share: number): number {
  const { dark: { from: [least, most], share: ofDark }, power, white } = config;
  const strength = share * (ofDark + (1 - ofDark) * ease((value - least) / (most - least)));
  return value < white ? white * (value / white) ** (1 + power * strength) : value;
}

/** Darkens a color of 0..1 as the screen gets it by its brightness and makes it richer. The brightest places stay, and dark ones change less. */
export function exposeForLights(color: Node<'vec3'>, share: Float): Node<'vec3'> {
  const { dark, power, white, color: richer } = config;
  const value = color.dot(vec3(0.2126, 0.7152, 0.0722)).toVar();
  const strength = share.mul(mix(dark.share, 1, smoothstep(...dark.from, value))).toVar();
  const to = value.lessThan(white).select(value.div(white).max(1e-4).pow(strength.mul(power).add(1)).mul(white), value).toVar();
  return mix(vec3(to), color.mul(to.div(value.max(1e-3))), strength.mul(richer).add(1));
}

/** `shareOverHorizon` for a pixel that covers this much of the slope. 0 on the ground. */
export function overHorizon(slope: Float, pixel: Float): Float {
  const { until, share } = config.horizon;
  return mix(float(share), 1, smoothstep(0, until, slope)).mul(slope.div(pixel).add(0.5).saturate());
}
