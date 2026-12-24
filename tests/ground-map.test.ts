import { Color } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { crops, division, land, surface } from '../src/config/field';
import { groundAlbedo } from '../src/config/sky';
import { cellSize, createDetailNoise, createGroundMap, cropNames, mapCell, mapSize, pick } from '../src/render/ground-map';

const map = createGroundMap();
const share = (name: string) => map.crop.filter((crop) => cropNames[crop] === name).length / map.crop.length;

describe('the map of the fields', () => {
  it('is the same for the same seed and another one for another seed', () => {
    expect(createGroundMap(land.seed)).toEqual(map);
    expect(createGroundMap(land.seed + 1).crop).not.toEqual(map.crop);
  });

  it('has every crop, and wheat and pasture on most of the land', () => {
    for (const name of cropNames) expect(share(name)).toBeGreaterThan(0.02);
    expect(share('wheat') + share('pasture')).toBeGreaterThan(0.5);
  });

  it('gives a pivot a whole quarter of a section', () => {
    const half = land.cells / 2;
    for (let cell = 0; cell < map.pivot.length; cell++) {
      const first = cell - cell % mapSize % half - (Math.floor(cell / mapSize) % half) * mapSize;
      expect(map.pivot[cell]).toBe(map.pivot[first]);
      if (map.pivot[cell]) expect(map.crop[cell]).toBe(map.crop[first]);
    }
  });

  it('does not repeat a row of sections', () => {
    const rows = new Set<string>();
    for (let row = 0; row < mapSize; row += land.cells) rows.add(map.crop.slice(row * mapSize, (row + 1) * mapSize).join());
    expect(rows.size).toBe(land.sections);
  });

  it('finds the cell of a place', () => {
    const [east, north] = land.origin;
    expect(mapCell(east + 1, north - 1)).toBe(0);
    expect(mapCell(east + cellSize + 1, north - 1)).toBe(1);
    expect(mapCell(east + 1, north - cellSize - 1)).toBe(mapSize);
    expect(mapCell(east - 1, north - 1)).toBe(mapSize - 1);
    expect(mapCell(east + 1 + land.sections * land.section, north - 1)).toBe(0);
  });

  it('starts the scene in wheat', () => {
    expect(cropNames[map.crop[mapCell(35, -20)] ?? NaN]).toBe('wheat');
  });
});

it('picks in proportion to the shares', () => {
  expect(pick([1, 3], 0.2)).toBe(0);
  expect(pick([1, 3], 0.3)).toBe(1);
  expect(pick([1, 3], 0.9999999)).toBe(1);
  expect(crops.wheat.share).toBeGreaterThan(crops.pasture.share);
});

describe('the repeating noise', () => {
  const size = 64;
  const noise = createDetailNoise(size);
  const at = (x: number, y: number) => (noise[((y % size) * size + x % size) * 2] ?? NaN) / 255;

  it('has the mean 0.5, so that it does not change the average color', () => {
    let sum = 0;
    for (let i = 0; i < size * size; i++) sum += at(i % size, Math.floor(i / size));
    expect(sum / size ** 2).toBeCloseTo(0.5, 1);
  });

  it('has no seam where it repeats', () => {
    const steps = (x: number) => Math.max(...Array.from({ length: size }, (_, y) => Math.abs(at(x + 1, y) - at(x, y))));
    const inside = Math.max(...Array.from({ length: size - 1 }, (_, x) => steps(x)));
    expect(steps(size - 1)).toBeLessThanOrEqual(inside);
  });
});

const mix = (from: Color, to: Color, amount: number) => from.clone().lerp(to, amount);

it('has the mean color that the sky takes for the ground', () => {
  const soil = mix(new Color(surface.soil[0]), new Color(surface.soil[1]), 0.5);
  const [first, second] = crops.pasture.colors.map((hex) => new Color(hex));
  if (!first || !second) throw new Error('The pasture has no colors');
  const pasture = mix(soil, mix(first, second, 0.4), crops.pasture.cover);
  const circle = Math.PI / 4 * division.pivotRadius ** 2;
  const mean = new Color(0, 0, 0);
  for (const [cell, index] of map.crop.entries()) {
    const { colors: [from, to], cover } = crops[cropNames[index] ?? 'pasture'];
    const plants = mix(new Color(from), new Color(to), map.tint[cell] ?? 0).multiplyScalar(map.shade[cell] ?? 1);
    const field = mix(soil, plants, cover);
    mean.add(mix(pasture, field, map.pivot[cell] ? circle : 1).multiplyScalar(1 / map.crop.length));
  }
  // The strips along the section lines, 2% of the land, are left out.
  for (const [i, value] of mean.toArray().entries()) expect(Math.abs(value / (groundAlbedo[i] ?? NaN) - 1)).toBeLessThan(0.03);
});
