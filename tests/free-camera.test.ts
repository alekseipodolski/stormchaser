import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'bun:test';
import { flight } from '../src/config/view';
import { fromScene } from '../src/render/coordinates';
import { FreeCamera } from '../src/render/free-camera';

/** Flies with the held keys for a second and returns the shift as east, north, up. */
function fly(keys: string[], { frames = 60, speed = 20, height = 1000, lookRight = 0, lookDown = 0 } = {}) {
  const camera = new PerspectiveCamera(); // looks north
  const start = new Vector3(0, height, 0);
  camera.position.copy(start);
  const freeCamera = new FreeCamera(camera);
  freeCamera.speed = speed;
  freeCamera.look(lookRight, lookDown);
  for (const key of keys) freeCamera.keys.add(key);
  for (let i = 0; i < frames; i++) freeCamera.update(1 / frames);
  return fromScene(camera.position.clone().sub(start));
}

const near = (values: number[]) => values.map((value) => expect.closeTo(value, 6));

describe('free camera', () => {
  it.each([
    ['KeyW', [0, 20, 0]],
    ['KeyS', [0, -20, 0]],
    ['KeyD', [20, 0, 0]],
    ['KeyA', [-20, 0, 0]],
    ['KeyE', [0, 0, 20]],
    ['KeyQ', [0, 0, -20]],
  ])('%s moves by the speed in its direction', (key, shift) => {
    expect(fly([key])).toEqual(near(shift));
  });

  it('covers the same distance at any frame rate', () => {
    expect(fly(['KeyW', 'KeyD'], { frames: 15 })).toEqual(near([...fly(['KeyW', 'KeyD'], { frames: 240 })]));
  });

  it('is not faster on a diagonal', () => {
    expect(Math.hypot(...fly(['KeyW', 'KeyD', 'KeyE']))).toBeCloseTo(20);
  });

  it('is faster with Shift', () => {
    expect(fly(['KeyW', 'ShiftLeft'])).toEqual(near([0, 20 * flight.boost, 0]));
  });

  it('stays where it is while opposite keys are held', () => {
    expect(fly(['KeyW', 'KeyS'])).toEqual(near([0, 0, 0]));
  });

  // So far that only the limit of the pitch stops it: the camera must not turn over either.
  describe.each([['down', 100_000], ['up', -100_000]])('looking far %s', (_, lookDown) => {
    it.each([
      ['KeyW', [0, 20, 0]],
      ['KeyS', [0, -20, 0]],
      ['KeyD', [20, 0, 0]],
      ['KeyA', [-20, 0, 0]],
      ['KeyE', [0, 0, 20]],
      ['KeyQ', [0, 0, -20]],
    ])('%s moves as with a level view', (key, shift) => {
      expect(fly([key], { lookDown })).toEqual(near(shift));
    });

    it('is not faster on a diagonal', () => {
      const part = 20 / Math.sqrt(3);
      expect(fly(['KeyW', 'KeyD', 'KeyE'], { lookDown })).toEqual(near([part, part, part]));
    });

    it('moves along the heading', () => {
      const heading = 2; // radians clockwise from north
      const [sin, cos] = [20 * Math.sin(heading), 20 * Math.cos(heading)];
      const view = { lookDown, lookRight: heading / flight.lookRate };
      expect(fly(['KeyW'], view)).toEqual(near([sin, cos, 0]));
      expect(fly(['KeyD'], view)).toEqual(near([cos, -sin, 0]));
    });
  });

  it('does not go below eye level', () => {
    expect(fly(['KeyQ'], { height: 10 })[2]).toBeCloseTo(flight.minHeight - 10);
  });

  it('makes a limited step after a pause in rendering', () => {
    const camera = new PerspectiveCamera();
    const freeCamera = new FreeCamera(camera);
    freeCamera.keys.add('KeyW');
    freeCamera.update(60);
    expect(-camera.position.z).toBeCloseTo(freeCamera.speed * flight.maxStep);
  });
});
