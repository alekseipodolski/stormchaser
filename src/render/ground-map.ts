import { crops, division, land, ripeness } from '../config/field';
import { randomAt, streams } from '../storm/random';

// Which crop grows where. The land of central Kansas is divided into square sections of one mile, these into quarters, and
// the quarters into halves and sixteenths. The map is made on the CPU, because the game will ask what is under the wheels.

export type Crop = keyof typeof crops;
export const cropNames = Object.keys(crops) as Crop[];

/** Cells along the map. It repeats after 206 km. */
export const mapSize = land.sections * land.cells;
/** m */
export const cellSize = land.section / land.cells;

/** One value per cell. Columns go east and rows go south from the corner of the first section. */
export interface GroundMap {
  /** Index in `cropNames`. */
  readonly crop: Uint8Array;
  /** Random number that decides about the color of the field, 0..1, for `fieldColors`. */
  readonly tint: Float32Array;
  /** Brightness of the field relative to others with the same crop. */
  readonly shade: Float32Array;
  /** 1 if the machines drive north and south, 0 if east and west. */
  readonly northSouth: Uint8Array;
  /** 1 if the crop is a circle within its quarter of a section, watered by a pivot, with pasture in the corners. */
  readonly pivot: Uint8Array;
}

/** Picks an index with a chance proportional to its share. `random` is 0..1. */
export function pick(shares: readonly number[], random: number): number {
  let rest = random * shares.reduce((sum, share) => sum + share, 0);
  for (const [i, share] of shares.entries()) {
    rest -= share;
    if (rest < 0) return i;
  }
  return shares.length - 1;
}

/** The two colors between which a field has its own, and how far it is from the first to the second, 0..1. */
export function fieldColors(crop: Crop, tint: number): { from: number; to: number; amount: number } {
  if (crop !== 'wheat') {
    const [from, to] = crops[crop].colors;
    return { from, to, amount: tint };
  }
  const stages = Object.values(ripeness);
  const total = stages.reduce((sum, { share }) => sum + share, 0);
  const index = pick(stages.map(({ share }) => share), tint);
  const { share, colors: [from, to] } = stages[index] ?? ripeness.green;
  const before = stages.slice(0, index).reduce((sum, stage) => sum + stage.share, 0);
  return { from, to, amount: Math.min((tint * total - before) / share, 1) };
}

type Rectangle = readonly [column: number, row: number, columns: number, rows: number];

/** With `onlyWheat` the fields have the same borders, but wheat grows on all of them, to their corners. */
export function createGroundMap(seed: number = land.seed, onlyWheat: boolean = land.onlyWheat): GroundMap {
  const cells = mapSize * mapSize;
  const map = {
    crop: new Uint8Array(cells),
    tint: new Float32Array(cells),
    shade: new Float32Array(cells),
    northSouth: new Uint8Array(cells),
    pivot: new Uint8Array(cells),
  };
  /** Every purpose has a number, so that a new one does not change the others. */
  const random = (column: number, row: number, purpose: number) => randomAt(seed, streams.land, column, row, purpose, 0);
  const cropShares = cropNames.map((name) => onlyWheat && name !== 'wheat' ? 0 : crops[name].share);

  const fill = ([column, row, columns, rows]: Rectangle, crop: number, pivot = false) => {
    const tint = random(column, row, 1);
    const shade = 0.9 + 0.2 * random(column, row, 2);
    // Long fields are driven along, square ones either way.
    const northSouth = columns === rows ? random(column, row, 3) < 0.5 : rows > columns;
    for (let k = row; k < row + rows; k++) {
      for (let i = column; i < column + columns; i++) {
        const cell = k * mapSize + i;
        map.crop[cell] = crop;
        map.tint[cell] = tint;
        map.shade[cell] = shade;
        map.northSouth[cell] = Number(northSouth);
        map.pivot[cell] = Number(pivot && !onlyWheat);
      }
    }
  };
  const field = (rectangle: Rectangle, pivot = false) => {
    const [column, row] = rectangle;
    fill(rectangle, pick(cropShares, random(column, row, 0)), pivot);
  };

  const { cells: size } = land;
  const half = size / 2;
  const { whole, pivot, halves, sixteenths } = division.quarters;
  for (let row = 0; row < mapSize; row += size) {
    for (let column = 0; column < mapSize; column += size) {
      if (!onlyWheat && random(column, row, 4) < division.pastureSection) {
        fill([column, row, size, size], cropNames.indexOf('pasture'));
        continue;
      }
      for (const [i, k] of [[column, row], [column + half, row], [column, row + half], [column + half, row + half]] as const) {
        const northSouth = random(i, k, 6) < 0.5;
        switch (pick([whole, pivot, halves, sixteenths], random(i, k, 5))) {
          case 0: field([i, k, half, half]); break;
          case 1: field([i, k, half, half], true); break;
          case 2:
            for (const j of [0, half / 2]) field(northSouth ? [i + j, k, half / 2, half] : [i, k + j, half, half / 2]);
            break;
          default:
            for (const j of [0, 1, 2, 3]) field([i + (j & 1), k + (j >> 1), 1, 1]);
        }
      }
    }
  }
  return map;
}

/** Tint, shade and the other values of the cell with this place, m. */
export function mapCell(east: number, north: number): number {
  const wrap = (value: number) => ((Math.floor(value / cellSize) % mapSize) + mapSize) % mapSize;
  return wrap(land.origin[1] - north) * mapSize + wrap(east - land.origin[0]);
}

/**
 * A repeating square of noise, 0..1 with the mean 0.5, two independent ones in turn. Its largest patches are an eighth of the
 * square, so that no large pattern gives away the repetition.
 */
export function createDetailNoise(size: number, seed: number = land.seed): Uint8Array {
  const sums = new Float32Array(size * size * 2);
  let strength = 0.5;
  for (let cells = 8; cells <= size / 4; cells *= 2) {
    for (const channel of [0, 1]) {
      const lattice = Float32Array.from({ length: cells * cells }, (_, i) =>
        randomAt(seed, streams.land, i % cells, Math.floor(i / cells), 10 + channel, cells) * 2 - 1);
      for (let y = 0; y < size; y++) {
        const v = y * cells / size;
        const k = Math.floor(v);
        const b = (v - k) ** 2 * (3 - 2 * (v - k));
        const upper = k * cells;
        const lower = ((k + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const u = x * cells / size;
          const i = Math.floor(u);
          const a = (u - i) ** 2 * (3 - 2 * (u - i));
          const next = (i + 1) % cells;
          const top = (lattice[upper + i] ?? 0) * (1 - a) + (lattice[upper + next] ?? 0) * a;
          const bottom = (lattice[lower + i] ?? 0) * (1 - a) + (lattice[lower + next] ?? 0) * a;
          const at = (y * size + x) * 2 + channel;
          sums[at] = (sums[at] ?? 0) + (top * (1 - b) + bottom * b) * strength;
        }
      }
    }
    strength *= 0.7;
  }
  return Uint8Array.from(sums, (value) => Math.min(Math.max(Math.round((value * 0.5 + 0.5) * 255), 0), 255));
}
