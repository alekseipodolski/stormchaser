import type { Node } from 'three/webgpu';
import { float, mix, vec3 } from 'three/tsl';
import { lowSun } from '../config/cloud-drawing';
import { canopy as config } from '../config/field';
import { dusk } from '../config/mood';
import type { Cloud } from './cloud';
import type { Sky } from './sky';

/** Light on the ground and the grass, from the sky of docs/SPEC.md section 10. Offsets are from the camera, m, scene axes. */
export interface FieldLight {
  readonly sky: Sky;
  /** What the clouds leave of the sunlight and of the light of the sky at an offset from the camera, 0..1, and `Cloud.shares` for `low` and `shadow`. */
  readonly shares: (offset: Node<'vec3'>) => { readonly sun: Node<'float'>; readonly sky: Node<'float'>; readonly low: Node<'vec3'>; readonly shadow: Node<'float'> };
}

/** Without a cloud the light is that of a clear day. */
export function createFieldLight(sky: Sky, cloud: Cloud | null): FieldLight {
  return { sky, shares: (offset) => cloud ? onField(cloud.shares(offset)) : { sun: float(1), sky: float(1), low: vec3(0), shadow: float(0) } };
}

function onField({ sun, sky, low, shadow }: ReturnType<Cloud['shares']>): ReturnType<FieldLight['shares']> {
  return { sun, sky: sky.add(sky.oneMinus().max(0).mul(lowSun.leastOnField)), low, shadow };
}

const up = vec3(0, 1, 0);
const ground = float(0); // m, the height of all light on the field

export interface PlantSurface {
  /** Share of the light that it reflects, linear. */
  readonly albedo: Node<'vec3'>;
  /** Unit normal of the upper side of the blades. */
  readonly normal: Node<'vec3'>;
  /** Sine of the angle by which they lean from the vertical. */
  readonly lean: Node<'float'>;
  readonly offset: Node<'vec3'>;
  /** How much of it is ears of wheat, 0..1. */
  readonly ears: Node<'float'>;
  /** -1 in the trough of a wave of the wind, 1 on its crest. */
  readonly wave: Node<'float'>;
}

/** What one sees of a wave, -1..1, on a whole stand of plants. `offset`: from the camera to the ground, m. */
export function waveInView(wave: Node<'float'>, offset: Node<'vec3'>): Node<'float'> {
  const { wavesFromAbove: above, wavesInView: many } = config;
  const eye = offset.y.negate().toVar();
  const steep = mix(float(1), float(above.left), eye.div(offset.length().max(1e-3)).smoothstep(...above.from));
  const strong = mix(float(1), wave.abs().smoothstep(...many.strength), eye.smoothstep(...many.heights));
  return wave.mul(steep).mul(strong);
}

/** The land loses its color as the light goes, `dusk.land`. By day this adds exactly 0. */
function inDusk(sky: Sky, shadow: Node<'float'>, light: Node<'vec3'>): Node<'vec3'> {
  const { color: gray, inShadow, open } = dusk.land;
  const color = light.toVar();
  return color.add(vec3(...gray).mul(color.dot(vec3(0.2126, 0.7152, 0.0722))).sub(color).mul(mix(float(open), inShadow, shadow)).mul(sky.mood.land));
}

/**
 * Light from a stand of plants, kcd/m². On average it is that of a level surface, because a stand catches as much sunlight
 * as the ground under it. The blades and the ground that stands in for them in the distance both use it, so they look alike.
 */
export function plantLight({ sky, shares }: FieldLight, { albedo, normal, lean, offset, ears, wave }: PlantSurface): Node<'vec3'> {
  const share = shares(offset);
  const toCamera = offset.normalize().negate().toVar();
  const facing = toCamera.dot(sky.toSun).toVar(); // 1 with the sun behind the viewer, -1 against it
  const against = facing.negate().max(0).toVar();
  const phase = facing.mul(config.opposition).add(1).add(against.pow(4).mul(config.glow));
  const { straw } = lowSun;
  const dry = vec3(...straw.color).mul(albedo.dot(vec3(0.2126, 0.7152, 0.0722)));
  const diffuse = mix(albedo, dry, share.shadow.mul(straw.share)).mul(sky.irradiance(up, ground, share.sun.mul(phase), share.sky).add(share.low.mul(phase)));
  // Leaning blades show their smooth sides. They mirror the sky, and near one direction the sun.
  // Not with the vector halfway between the two (Blinn), which jumps to the other side where one looks against a low sun.
  const mirror = sky.toSun.negate().reflect(normal).dot(toCamera).max(0).pow(config.sheenSharpness / 4);
  const mirrored = sky.ambient(ground).above.mul(share.sky).mul(0.25).add(sky.clearSunlight(ground).mul(share.sun).mul(mirror).mul(0.2));
  const sheen = mirrored.mul(lean).mul(config.sheen).mul(albedo.g.mul(2).add(0.05));
  const height = wave.mul(against.mul(config.waveAgainstSun).add(1)).mul(config.waveLight);
  const crest = height.max(0).add(1).div(height.min(0).mul(config.troughs).oneMinus());
  const throughEars = sky.clearSunlight(ground).mul(share.sun).mul(albedo).mul(ears).mul(against.pow(4).mul(config.ears.glow).add(config.ears.lit));
  return inDusk(sky, share.shadow, diffuse.add(sheen).add(throughEars).mul(crest).div(Math.PI));
}

/** Light from bare soil or a road, kcd/m². */
export function soilLight({ sky, shares }: FieldLight, albedo: Node<'vec3'>, offset: Node<'vec3'>): Node<'vec3'> {
  const share = shares(offset);
  return inDusk(sky, share.shadow, albedo.mul(sky.irradiance(up, ground, share.sun, share.sky).add(share.low.mul(0.5))).div(Math.PI));
}

/**
 * The air between the camera and an offset. Instead of `scene.fogNode`, which needs the position in the world: that is not
 * exact far from the origin. So the materials of the field have their `fog` off.
 */
export function throughAir({ sky }: FieldLight, color: Node<'vec3'>, offset: Node<'vec3'>): Node<'vec3'> {
  const distance = offset.length().max(1e-3).toVar();
  const { light, transmittance } = sky.hazeAlong(offset.div(distance), distance);
  return color.mul(transmittance).add(light);
}
