import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'bun:test';
import { flyover as config } from '../src/config/benchmark';
import { flyover, parseFlyover } from '../src/debug/flyover';
import { placeCamera } from '../src/render/coordinates';

/** Position and direction of view in scene axes. */
function look(progress: number) {
  const camera = new PerspectiveCamera();
  placeCamera(camera, flyover(progress));
  return { position: camera.position, direction: camera.getWorldDirection(new Vector3()) };
}

describe('benchmark flight', () => {
  it('climbs from the lowest point to the highest and back', () => {
    const heights = Array.from({ length: 101 }, (_, i) => flyover(i / 100).position[2]);
    expect(heights[0]).toBeCloseTo(config.lowest);
    expect(heights[50]).toBeCloseTo(config.highest);
    expect(Math.min(...heights)).toBeCloseTo(config.lowest);
    expect(Math.max(...heights)).toBeCloseTo(config.highest);
  });

  it('ends where it starts, so the end of the warm-up is not a jump', () => {
    expect(look(1).position.distanceTo(look(0).position)).toBeCloseTo(0);
    expect(look(1).direction.distanceTo(look(0).direction)).toBeCloseTo(0);
  });

  it('looks along the path', () => {
    for (const progress of [0, 0.2, 0.7]) {
      const { position, direction } = look(progress);
      const course = look(progress + 1e-4).position.sub(position);
      expect(direction.setY(0).normalize().distanceTo(course.setY(0).normalize())).toBeLessThan(1e-3);
    }
  });
});

it.each([
  ['?flyover=0.5', 0.5],
  ['?flyover=0', 0],
  ['?flyover=1', 1],
  ['?flyover=1.1', null],
  ['?flyover=-1', null],
  ['?flyover=', null],
  ['?flyover=top', null],
  ['', null],
])('reads the point of the flight from "%s"', (search, progress) => {
  expect(parseFlyover(search)).toBe(progress);
});
