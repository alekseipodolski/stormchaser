import { Euler } from 'three/webgpu';
import type { Camera, Vector3 } from 'three/webgpu';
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

/** Where a camera is and where it looks. */
export interface CameraPose {
  /** East, north, up, m. */
  readonly position: Vec3;
  /** Radians, clockwise from north. */
  readonly heading: number;
  /** Radians, up from the horizon. */
  readonly pitch: number;
}

export function placeCamera(camera: Camera, { position, heading, pitch }: CameraPose): void {
  toScene(position, camera.position);
  camera.rotation.set(pitch, headingToYaw(heading), 0, 'YXZ');
}

/** The opposite of `placeCamera`. */
export function poseOfCamera(camera: Camera): CameraPose {
  const { x: pitch, y: yaw } = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  return { position: fromScene(camera.position), heading: headingToYaw(yaw), pitch };
}
