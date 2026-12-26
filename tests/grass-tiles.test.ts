import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'bun:test';
import { splitCoordinate } from '../src/render/anchor';
import { placeCamera } from '../src/render/coordinates';
import { grassLayers } from '../src/render/grass';
import { selectTiles, tilesAround, viewAround } from '../src/render/grass-tiles';

const size = 3.2;
const radius = 50;
const height = 1;
const tiles = tilesAround(radius, size);

function select(east: number, north: number, up: number, heading: number, pitch: number) {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 300_000);
  placeCamera(camera, { position: [east, north, up], heading, pitch });
  camera.updateMatrixWorld();
  const { x, z } = camera.position;
  const [i, restX] = splitCoordinate(x, size);
  const [k, restZ] = splitCoordinate(z, size);
  const out = new Float32Array(tiles.length * 2);
  const count = selectTiles(tiles, out, viewAround(camera), { radius, size, rest: { x: restX, y: restZ }, eye: up, height });
  const chosen = new Set(Array.from({ length: count }, (_, n) => `${i + (out[n * 2] ?? NaN)} ${k + (out[n * 2 + 1] ?? NaN)}`));
  return { camera, count, chosen };
}

describe('choosing the tiles of grass', () => {
  it.each([
    [0, 0, 1.7, 0, 0], [31_234.567, -28_765.432, 1.7, 2, -0.3], [5, 5, 20, -1, -1.2], [-700.1, 3, 45, 4, -1.5],
  ])('leaves out no tile with a visible blade: camera %d %d %d, heading %d, pitch %d', (east, north, up, heading, pitch) => {
    const { camera, chosen } = select(east, north, up, heading, pitch);
    const { x, z } = camera.position;
    let visible = 0;
    for (let dz = -radius; dz <= radius; dz += 0.7) {
      for (let dx = -radius; dx <= radius; dx += 0.7) {
        if (Math.hypot(dx, dz, up) > radius) continue;
        const { x: right, y: top, z: depth } = new Vector3(x + dx, height / 2, z + dz).project(camera);
        if (Math.abs(right) > 1 || Math.abs(top) > 1 || depth > 1) continue;
        visible++;
        expect(chosen).toContain(`${Math.floor((x + dx) / size)} ${Math.floor((z + dz) / size)}`);
      }
    }
    expect(visible).toBeGreaterThan(100);
  });

  it('leaves out what is behind the camera and what is too far below it', () => {
    expect(select(0, 0, 1.7, 0, 0).count).toBeLessThan(tiles.length / 2);
    expect(select(0, 0, radius + 2, 0, -1.5).count).toBe(0);
    expect(select(0, 0, 1.7, 0, 1).count).toBeLessThan(20);
  });

  it('puts the nearest tiles first', () => {
    expect(tiles[0]).toEqual([0, 0]);
    expect(Math.hypot(...tiles.at(-1) ?? [])).toBeGreaterThan(radius / size);
  });
});

it('changes the grass with the settings for density and distance', () => {
  const [full] = grassLayers({ density: 1, distance: 1 });
  const [less] = grassLayers({ density: 0.25, distance: 0.5 });
  expect(less?.spacing).toBeCloseTo((full?.spacing ?? NaN) * 2);
  expect(less?.width).toBeCloseTo((full?.width ?? NaN) * 2);
  expect(less?.radius).toBeCloseTo((full?.radius ?? NaN) / 2);
});
