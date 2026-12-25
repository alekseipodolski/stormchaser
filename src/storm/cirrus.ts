import { at, ease, interpolate } from '../atmosphere/numeric';
import type { Sounding, Vec2 } from '../atmosphere/types';
import { cirrusField as config } from '../config/cirrus';
import { createRandom, streams } from './random';

// The veil of cirrus around the storm: a flat layer, so a map from above says all about it. The map lies along the wind at that height,
// repeats and drifts with it.

/** Offset of each value of a cell of the map, 0..255 for 0..1. */
export const cirrusChannels = {
  streaks: 0,   // of falling ice
  clear: 1,     // smooth noise, evenly spread: the ice is where it is less than `cover`
  veil: 2,      // the even ice between the streaks, drawn out along the wind
  bend: 3,      // smooth noise that moves the streaks aside
} as const;

export interface CirrusField {
  readonly height: number;          // m
  readonly cover: number;           // share of the sky with ice
  readonly wind: Vec2;              // that carries it, relative to the ground, m/s
  readonly along: Vec2;             // unit vector, to where the wind blows
  readonly map: Uint8Array;         // 4 values for every cell, `cirrusChannels`; along the wind, then to the left of it
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/**
 * Height of the tropopause, m: the lowest place from which on it gets colder by no more than 2 K/km, also on average over the next 2 km. This is
 * the definition of the WMO (1957), known from memory. The top of the sounding if there is none.
 */
export function tropopauseHeight({ z, t }: Sounding): number {
  for (let i = 0; i < z.length - 1; i++) {
    const from = at(z, i);
    if (from < 5000) continue; // inversions near the ground
    let isStable = true;
    for (let j = i + 1; j < z.length && isStable && (j === i + 1 || at(z, j) <= from + 2000); j++) {
      isStable = at(t, i) - at(t, j) <= 0.002 * (at(z, j) - from);
    }
    if (isStable) return from;
  }
  return at(z, z.length - 1);
}

/** Smooth noise that repeats, with `columns` × `rows` random values and half as much of twice as many, 0..1. */
function smoothNoise(random: () => number, columns: number, rows: number): (x: number, y: number) => number {
  const layers = [1, 2].map((finer) => {
    const [width, height] = [columns * finer, rows * finer];
    const values = Float32Array.from({ length: width * height }, () => random());
    const read = (i: number, j: number) => values[j % height * width + i % width] ?? NaN;
    return (x: number, y: number) => {
      const [i, j] = [Math.floor(x * width), Math.floor(y * height)];
      const [a, b] = [ease(x * width - i), ease(y * height - j)];
      return mix(mix(read(i, j), read(i + 1, j), a), mix(read(i, j + 1), read(i + 1, j + 1), a), b);
    };
  });
  return (x, y) => layers.reduce((sum, layer, i) => sum + layer(x, y) * (i === 0 ? 2 / 3 : 1 / 3), 0);
}

/** The ice of the streaks for every cell, 0..1. */
function drawStreaks(random: () => number): Float32Array {
  const { cells, tile: [long, wide], streaks: { groups, heads, strands, apart, stagger, length: lengths, width: widths, bend, strength } } = config;
  const ice = new Float32Array(cells ** 2);
  const [column, row] = [long / cells, wide / cells];
  for (let group = 0; group < groups; group++) {
    const [x0, y0] = [random() * long, random() * wide];
    const count = Math.round(mix(...heads, random()));
    const length = mix(...lengths, random() ** 1.5);
    const aside = bend * (2 * random() - 1);
    const spacing = mix(...apart, random());
    let [headX, headY] = [x0, y0];
    for (let strand = 0; strand < count * strands; strand++) {
      if (strand % strands === 0) [headX, headY] = [x0 + stagger * (random() - 0.5), headY + spacing * mix(0.4, 1.6, random())];
      // The strands of a head begin at different places, so that it is a feather and not a finger.
      const [x, y] = [headX + 0.22 * length * (random() - 0.5), headY + 0.8 * spacing * (random() - 0.5)];
      const own = length * mix(0.45, 1.15, random());
      const width = mix(...widths, random() ** 2);
      const strong = mix(...strength, random());
      for (let i = Math.floor((x - own) / column); i <= Math.ceil(x / column); i++) {
        const back = (x - (i + 0.5) * column) / own; // 0 at the head, 1 at the end
        if (back < 0 || back > 1) continue;
        const spread = width * mix(0.45, 1, Math.sqrt(back));
        // It begins soon and thins out slowly.
        const here = strong * ease(back / 0.22) * (1 - ease((back - 0.15) / 0.85)) * width / spread * 0.7;
        const middle = y + aside * back ** 2;
        for (let j = Math.floor((middle - 3 * spread) / row); j <= Math.ceil((middle + 3 * spread) / row); j++) {
          const cell = (j % cells + cells) % cells * cells + (i % cells + cells) % cells;
          ice[cell] = 1 - (1 - (ice[cell] ?? 0)) * (1 - Math.min(here * Math.exp(-0.5 * (((j + 0.5) * row - middle) / spread) ** 2), 1));
        }
      }
    }
  }
  return ice;
}

/** Prepares the cirrus of a run. */
export function createCirrusField(sounding: Sounding, seed: number): CirrusField {
  const random = createRandom(seed, streams.cirrus);
  const { belowTropopause, heights: [lowest, highest], cover, cells } = config;
  const height = Math.min(Math.max(tropopauseHeight(sounding) - belowTropopause, lowest), highest);
  const wind: Vec2 = [interpolate(height, sounding.z, sounding.u), interpolate(height, sounding.z, sounding.v)];
  const speed = Math.hypot(...wind);
  const along: Vec2 = speed > 0.1 ? [wind[0] / speed, wind[1] / speed] : [1, 0];
  const share = mix(...cover, random());

  const streaks = drawStreaks(random);
  const [clearing, veil, bend] = [smoothNoise(random, 9, 6), smoothNoise(random, 7, 16), smoothNoise(random, 5, 3)];
  const count = cells ** 2;
  const noise = new Float32Array(count);
  const map = new Uint8Array(4 * count);
  for (let i = 0; i < count; i++) {
    const [x, y] = [(i % cells + 0.5) / cells, (Math.floor(i / cells) + 0.5) / cells];
    noise[i] = clearing(x, y);
    map[4 * i + cirrusChannels.streaks] = Math.round(255 * (streaks[i] ?? 0));
    map[4 * i + cirrusChannels.veil] = Math.round(255 * veil(x, y));
    map[4 * i + cirrusChannels.bend] = Math.round(255 * bend(x, y));
  }
  // Spread evenly, so that a share of the values is the same share of the sky.
  const sorted = noise.toSorted();
  const least = sorted[0] ?? 0;
  const steps = 1024;
  const range = (sorted[count - 1] ?? 1) - least;
  const below = new Float32Array(steps + 1);
  for (let i = 0, k = 0; k <= steps; k++) {
    while (i < count && (sorted[i] ?? 0) <= least + range * k / steps) i++;
    below[k] = i / count;
  }
  for (let i = 0; i < count; i++) {
    map[4 * i + cirrusChannels.clear] = Math.round(255 * (below[Math.round(((noise[i] ?? 0) - least) / range * steps)] ?? 0));
  }
  return { height, cover: share, wind, along, map };
}
