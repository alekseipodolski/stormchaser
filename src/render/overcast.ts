import type { Node } from 'three/webgpu';
import { float, Fn, If, int, ivec2, mix, screenUV, uint, vec2, vec3, vec4 } from 'three/tsl';
import { overcast as config } from '../config/overcast';
import type { Cloud } from './cloud';
import { smoothNoise } from './noise';
import type { Sky } from './sky';

type Float = Node<'float'>;

/** `Cloud.layerBottom` is higher than this until there is a storm. Then the place of the layer is not known. */
const unknown = 1e5;

function noise(place: Node<'vec2'>, size: number, salt: number): Float {
  const at = place.div(size).add(1000).toVar();
  return smoothNoise(ivec2(at.floor()), at.fract(), uint(salt)).x;
}

/** Waves on the underside, around 0, at a place from the mesocyclone that is this far from the camera. */
export function reliefAt(place: Node<'vec2'>, distance: Float): Float {
  return config.relief.map(({ size, strength, until }, i) => noise(place, size, 5 + i).mul(strength).mul(distance.smoothstep(until[0], until[1]).oneMinus()))
    .reduce((sum, part) => sum.add(part)).toVar();
}

/** Share of the layer that is missing at a place from the mesocyclone, 0..1: gaps, and nothing left behind its edge. `slope`: of the view. */
function gapsAt(place: Node<'vec2'>, relief: Float, slope?: Float): Float {
  const { gaps: { size, from, away, most, seen }, edge } = config;
  const patches = noise(place, size, 9).mul(0.8).add(relief.mul(0.5)).toVar();
  const gaps = patches.smoothstep(...from).mul(place.length().smoothstep(...away)).mul(most);
  const ended = place.length().add(relief.mul(edge.ragged)).smoothstep(...edge.from);
  return (slope ? gaps.mul(slope.smoothstep(...seen)) : gaps).max(patches.add(ended.mul(2.2)).sub(1.1).smoothstep(0, 0.6));
}

/** How open the layer is over a place, 0..1: thick over the storm. `sky`: what the storm leaves of the light there. */
function opennessAt(place: Node<'vec2'>, sky: Float, relief: Float): Float {
  const far = place.length().add(relief.mul(9000)).smoothstep(...config.shine.from).toVar();
  // Far from the storm light comes in from the side too, so the anvil high above does not make it black there.
  return mix(sky, sky.max(config.scraps.underAnvil), far).min(far);
}

/** Light of the underside of the layer and of the storm in it, kcd/m². One function for both, so that they are one cloud. `up`: of the view. */
export function undersideLight(sky: Sky, cloud: Cloud, place: Node<'vec2'>, open: Float, relief: Float, up: Float): Node<'vec3'> {
  const { near, far } = config.shine;
  const clear = opennessAt(place, open, relief).toVar();
  return cloud.light.shade(sky.grayLight.mul(mix(mix(float(near), far, clear), config.scraps.light, clear.mul(place.length().smoothstep(...config.edge.from)))), clear)
    .mul(up.max(0).mul(1.2).add(1).div(Math.PI)).mul(relief.mul(mix(float(0.9), 0.6, clear)).add(1));
}

/** Share of the sun that the layer lets through to a place on the ground, 0..1. `toSun`: east, north, up. */
export function sunThroughGaps(bottom: Float, place: Node<'vec2'>, toSun: Node<'vec3'>): Float {
  const above = place.add(toSun.xy.mul(bottom.div(toSun.z.max(0.05)))).toVar();
  const gaps = gapsAt(above, noise(above, config.relief[0].size, 5).mul(config.relief[0].strength).toVar());
  return bottom.greaterThan(unknown).select(0, gaps);
}

/** The clear sky behind the layer, with the dull air under it in front. */
function skyBehind(sky: Sky, cloud: Cloud, clear: Node<'vec3'>, direction: Node<'vec3'>): Node<'vec3'> {
  const flat = direction.xz.length().max(1e-3).toVar();
  const [eye, way] = [cloud.eyePlace.xy, vec2(direction.x, direction.z.negate()).div(flat)];
  const middle = eye.dot(way).negate().toVar();
  const reach = (config.edge.from[0] + config.edge.from[1]) / 2;
  const toEdge = middle.add(middle.mul(middle).sub(eye.dot(eye)).add(reach ** 2).max(0).sqrt()).max(0).div(flat).min(2e5).toVar();
  return clear.add(sky.dullAir(direction, toEdge)).max(0);
}

/**
 * The layer over the clear sky, which is the background of the scene. It is behind everything that the rays of the cloud meet, and they end at
 * it, so the storm covers it like the sky. A shader of its own: that of the rays has no room left, see tests/browser/shader-limits.spec.ts.
 */
export function overcastBackground(sky: Sky, cloud: Cloud, clear: Node<'vec4'>, direction: Node<'vec3'>): Node<'vec4'> {
  return Fn(() => {
    const result = vec3(clear.rgb).toVar();
    If(sky.gray.greaterThan(0), () => { 
      const { picture, share } = cloud.above;
      const top = vec4(picture.sample(screenUV).level(int(0))).toVar();
      const behind = skyBehind(sky, cloud, clear.rgb, direction).toVar();
      result.assign(mix(behind, behind.mul(top.a).add(top.rgb), share));
    });
    If(sky.gray.greaterThan(0).and(cloud.layerBottom.greaterThan(unknown)), () => {
      result.assign(sky.grayLight.mul(config.shine.far / Math.PI));
    }).ElseIf(sky.gray.greaterThan(0).and(direction.y.greaterThan(1e-4)), () => {
      const distance = cloud.layerBottom.sub(cloud.eyePlace.z).max(50).div(direction.y).min(2e5).toVar();
      const place = cloud.eyePlace.add(vec3(direction.x, direction.z.negate(), direction.y).mul(distance)).toVar();
      const relief = reliefAt(place.xy, distance);
      const shine = undersideLight(sky, cloud, place.xy, cloud.light.sample(place).sky, relief, direction.y);
      const cover = gapsAt(place.xy, relief, direction.y).oneMinus().toVar();
      const air = sky.hazeAlong(direction, distance);
      const { from, elevation, uneven } = config.strip;
      const strip = sky.radiance(vec3(direction.x, elevation, direction.z).normalize()).mul(air.transmittance.oneMinus());
      // Not one even band: the sun comes through more in some places than in others.
      const sunny = noise(place.xy, uneven.size, 11).mul(uneven.strength).mul(distance.smoothstep(...uneven.until).oneMinus()).add(0.7).clamp(0, 1);
      const light = mix(air.light, strip, place.xy.length().smoothstep(...from).sqrt().mul(sunny));
      result.assign(mix(result, shine.mul(air.transmittance).add(light), cover));
    });
    return vec4(result, 1);
  })();
}
