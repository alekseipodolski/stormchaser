import { Color } from 'three/webgpu';
import { describe, expect, it } from 'bun:test';
import { crops, division, land, ripeness, surface } from '../src/config/field';
import { groundAlbedo } from '../src/config/sky';
import { cellSize, createDetailNoise, createGroundMap, cropNames, fieldColors, mapCell, mapSize, pick } from '../src/render/ground-map';

const map = createGroundMap(land.seed, false);
const share = (name: string) => map.crop.filter((crop) => cropNames[crop] === name).length / map.crop.length;

describe('the map of the fields with every crop', () => {
  it('is the same for the same seed and another one for another seed', () => {
    expect(createGroundMap(land.seed, false)).toEqual(map);
    expect(createGroundMap(land.seed + 1, false).crop).not.toEqual(map.crop);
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

  it('has wheat of every ripeness next to each other, and gives a field one color', () => {
    const stage = (cell: number) => Object.values(ripeness).findIndex(({ colors }) => colors[0] === fieldColors('wheat', map.tint[cell] ?? NaN).from);
    const wheat = [...map.crop.keys()].filter((cell) => cropNames[map.crop[cell] ?? NaN] === 'wheat');
    // Coloring, golden fields included: 47 to 73% by the reports of the districts.
    const coloring = wheat.filter((cell) => stage(cell) > 0).length / wheat.length;
    expect(coloring).toBeGreaterThan(0.47);
    expect(coloring).toBeLessThan(0.73);
    const golden = wheat.filter((cell) => stage(cell) === 2).length / wheat.length;
    expect(golden).toBeGreaterThan(0.1);
    expect(golden).toBeLessThan(0.2);
    for (const cell of wheat.filter((one) => map.pivot[one] && one % 2 === 0)) expect(map.tint[cell + 1]).toBe(map.tint[cell]);
  });

  it('starts the scene in wheat', () => {
    expect(cropNames[map.crop[mapCell(35, -20)] ?? NaN]).toBe('wheat');
  });
});

describe('the map with wheat only', () => {
  const wheat = createGroundMap(land.seed, true);

  it('has wheat on every field, without circles', () => {
    expect(new Set(wheat.crop)).toEqual(new Set([cropNames.indexOf('wheat')]));
    expect(wheat.pivot.every((pivot) => pivot === 0)).toBe(true);
  });

  it('leaves the fields that were wheat before as they were', () => {
    const before = [...map.crop.keys()].filter((cell) => cropNames[map.crop[cell] ?? NaN] === 'wheat');
    for (const name of ['tint', 'shade', 'northSouth'] as const) {
      expect(before.map((cell) => wheat[name][cell])).toEqual(before.map((cell) => map[name][cell]));
    }
  });
});

it('goes through the colors of every stage of ripeness', () => {
  const total = Object.values(ripeness).reduce((sum, stage) => sum + stage.share, 0);
  let before = 0;
  for (const { share: part, colors: [from, to] } of Object.values(ripeness)) {
    expect(fieldColors('wheat', (before + part / 2) / total)).toMatchObject({ from, to });
    expect(fieldColors('wheat', (before + part / 2) / total).amount).toBeCloseTo(0.5);
    before += part;
  }
  expect(fieldColors('soil', 0.3)).toEqual({ from: crops.soil.colors[0], to: crops.soil.colors[1], amount: 0.3 });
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
  const drawn = createGroundMap(); // the one of the game
  for (const [cell, index] of drawn.crop.entries()) {
    const name = cropNames[index] ?? 'pasture';
    const { cover } = crops[name];
    const { from, to, amount } = fieldColors(name, drawn.tint[cell] ?? 0);
    const plants = mix(new Color(from), new Color(to), amount).multiplyScalar(drawn.shade[cell] ?? 1);
    const field = mix(soil, plants, cover);
    mean.add(mix(pasture, field, drawn.pivot[cell] ? circle : 1).multiplyScalar(1 / drawn.crop.length));
  }
  // The strips along the section lines, 2% of the land, are left out.
  for (const [i, value] of mean.toArray().entries()) expect(Math.abs(value / (groundAlbedo[i] ?? NaN) - 1)).toBeLessThan(0.03);
});
