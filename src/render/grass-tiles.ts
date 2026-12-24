import { Frustum, Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';

/** Whole tiles from the tile of the camera, along the scene axes x and z. */
export type TileOffset = readonly [i: number, k: number];

/**
 * The tiles that may have a point closer to the camera than `radius`, wherever the camera is within its own tile. The nearest
 * come first, so that they hide what is behind them.
 */
export function tilesAround(radius: number, size: number): TileOffset[] {
  const reach = Math.ceil(radius / size);
  const tiles: TileOffset[] = [];
  const gap = (i: number) => Math.max(Math.abs(i) - 1, 0) * size;
  for (let k = -reach; k <= reach; k++) {
    for (let i = -reach; i <= reach; i++) {
      if (Math.hypot(gap(i), gap(k)) < radius) tiles.push([i, k]);
    }
  }
  return tiles.toSorted((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

/** The view of a camera that stands in the origin: what it sees depends only on where it looks. */
export function viewAround(camera: PerspectiveCamera): Frustum {
  const rotation = new Matrix4().makeRotationFromQuaternion(camera.quaternion).transpose();
  return new Frustum().setFromProjectionMatrix(
    rotation.premultiply(camera.projectionMatrix), camera.coordinateSystem, camera.reversedDepth);
}

const sphere = new Sphere();
const point = new Vector3();

/**
 * Writes the visible tiles closer than `radius` to `out`, two numbers each, and returns how many there are. `rest`: place of
 * the camera in its tile, 0..1. `eye`: its height above the ground, m. `height`: that of the tallest plants, m.
 */
export function selectTiles(
  tiles: readonly TileOffset[], out: Float32Array, view: Frustum,
  { radius, size, rest, eye, height }: {
    radius: number; size: number; rest: { readonly x: number; readonly y: number }; eye: number; height: number;
  },
): number {
  let count = 0;
  if (eye - height > radius) return 0;
  // Blades that lean reach over the edge of their tile by up to their length.
  sphere.radius = Math.hypot(size / 2, size / 2) + height;
  for (const [i, k] of tiles) {
    sphere.center.set((i + 0.5 - rest.x) * size, -eye, (k + 0.5 - rest.y) * size);
    if (sphere.distanceToPoint(point) > radius || !view.intersectsSphere(sphere)) continue;
    out[count * 2] = i;
    out[count * 2 + 1] = k;
    count++;
  }
  return count;
}
