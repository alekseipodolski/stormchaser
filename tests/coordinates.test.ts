import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { expect, it } from 'bun:test';
import type { Vec3 } from '../src/atmosphere/types';
import { fromScene, headingToYaw, toScene } from '../src/render/coordinates';

it.each<[string, Vec3, number[]]>([
  ['east', [1, 0, 0], [1, 0, 0]],
  ['north', [0, 1, 0], [0, 0, -1]],
  ['up', [0, 0, 1], [0, 1, 0]],
])('puts %s on its scene axis', (_, simulation, scene) => {
  // Adding 0 turns -0 into 0, which toEqual tells apart.
  expect(toScene(simulation, new Vector3()).toArray().map((value) => value + 0)).toEqual(scene);
});

it('converts back without changes', () => {
  expect(fromScene(toScene([12, -34, 56], new Vector3()))).toEqual([12, -34, 56]);
});

it.each<[string, number, Vec3]>([
  ['north', 0, [0, 1, 0]],
  ['east', 90, [1, 0, 0]],
  ['south', 180, [0, -1, 0]],
  ['west', 270, [-1, 0, 0]],
])('turns the camera to the %s for heading %i°', (_, degrees, direction) => {
  const camera = new PerspectiveCamera();
  camera.rotation.y = headingToYaw(degrees * Math.PI / 180);
  expect(camera.getWorldDirection(new Vector3()).distanceTo(toScene(direction, new Vector3()))).toBeCloseTo(0);
});
