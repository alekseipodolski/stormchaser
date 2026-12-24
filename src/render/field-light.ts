import { Color } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, mix, vec3 } from 'three/tsl';
import { canopy as config, placeholderLight as placeholder } from '../config/field';
import { scene } from '../config/view';

/** Light on the ground and the grass. Directions and offsets are in scene axes, colors are linear. */
export interface FieldLight {
  /** Unit vector toward the sun. */
  readonly sunDirection: Node<'vec3'>;
  /** Radiance of a white surface that faces the sun. Black after sunset. */
  readonly sun: Node<'vec3'>;
  /** Radiance of a white horizontal surface that gets only the light of the sky. */
  readonly sky: Node<'vec3'>;
  /** Part of the sunlight that passes the clouds, 0..1, at an offset from the camera, m. Task 2.4 gives the real one. */
  readonly sunShare: (offset: Node<'vec3'>) => Node<'float'>;
  /** What the air makes of a color on its way to the camera from this offset, m. */
  readonly haze: (color: Node<'vec3'>, offset: Node<'vec3'>) => Node<'vec3'>;
}

/** Plain light until task 2.2: a sun at a fixed place, no clouds, and haze of the color of the background. */
export function createPlaceholderLight(): FieldLight {
  const { sunHeading, sunHeight, sun, sky, visibility } = placeholder;
  const { r, g, b } = new Color(scene.sky);
  return {
    sunDirection: vec3(
      Math.sin(sunHeading) * Math.cos(sunHeight),
      Math.sin(sunHeight),
      -Math.cos(sunHeading) * Math.cos(sunHeight),
    ),
    sun: vec3(...sun),
    sky: vec3(...sky),
    sunShare: () => float(1),
    haze: (color, offset) => mix(vec3(r, g, b), color, offset.length().div(-visibility).exp()),
  };
}

export interface PlantSurface {
  /** Share of the light that it reflects, linear. */
  readonly albedo: Node<'vec3'>;
  /** Unit normal of the upper side of the blades. */
  readonly normal: Node<'vec3'>;
  /** Sine of the angle by which they lean from the vertical. */
  readonly lean: Node<'float'>;
  readonly offset: Node<'vec3'>;
}

/**
 * Light from a stand of plants. On average it is that of a horizontal surface, because a stand catches as much sunlight as the
 * ground under it. The blades and the ground that stands in for them in the distance both use it, so they look alike.
 */
export function plantLight(light: FieldLight, { albedo, normal, lean, offset }: PlantSurface): Node<'vec3'> {
  const { sunDirection, sun, sky } = light;
  const toCamera = offset.normalize().negate().toVar();
  const facing = toCamera.dot(sunDirection).toVar(); // 1 with the sun behind the viewer, -1 against it
  const sunlight = sun.mul(light.sunShare(offset)).toVar();
  const phase = facing.mul(config.opposition).add(1).add(facing.negate().max(0).pow(4).mul(config.glow));
  const diffuse = albedo.mul(sunlight.mul(sunDirection.y.max(0)).mul(phase).add(sky));
  // Leaning blades show their smooth sides. They mirror the sky, and near one direction the sun.
  const half = toCamera.add(sunDirection).normalize();
  const mirror = normal.dot(half).max(0).pow(config.sheenSharpness).mul(sunDirection.y.greaterThan(0).select(1, 0));
  const sheen = sky.mul(0.25).add(sunlight.mul(mirror).mul(0.2)).mul(lean).mul(config.sheen);
  return diffuse.add(sheen.mul(albedo.g.mul(2).add(0.05)));
}

/** Light from bare soil or a road. */
export function soilLight(light: FieldLight, albedo: Node<'vec3'>, offset: Node<'vec3'>): Node<'vec3'> {
  const { sunDirection, sun, sky } = light;
  return albedo.mul(sun.mul(light.sunShare(offset)).mul(sunDirection.y.max(0)).add(sky));
}
