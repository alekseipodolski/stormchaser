import type { Vector3 } from 'three/webgpu';
import type { Vec3 } from '../atmosphere/types';

// The only place that converts between the simulation axes (east, north, up)
// and the three.js scene axes (x = east, y = up, z = minus north).

export function toScene([east, north, up]: Vec3, out: Vector3): Vector3 {
  return out.set(east, up, -north);
}

export function fromScene({ x, y, z }: Vector3): Vec3 {
  return [x, -z, y];
}

/** Scene rotation about y for a compass heading in radians, clockwise from north. */
export function headingToYaw(heading: number): number {
  return -heading;
}
