import { ease, interpolate } from '../atmosphere/numeric';
import type { DayIndices, Sounding, Vec2 } from '../atmosphere/types';
import { cumulusDrawing, cumulusField as config, cumulusNearStorm, cumulusOptics } from '../config/cumulus';
import { precipitationAmount } from '../config/precipitation';
import type { CloudField } from './cloud';
import { createRandom, streams } from './random';
import type { StormState } from './types';

// The small cumulus around the storm. They all have their base at one height, so a map from above holds their whole shape: a cloud is a
// heap of half ellipsoids that stand on the base. The maps repeat and drift with the wind. The sources are in src/config/cumulus.ts.

/** Offset of each value of a cell of `shapes`. */
export const cumulusShapes = {
  square: 0,    // of the height of the surface over the base, km²; negative outside, so that it crosses the edge evenly
  height: 1,    // of the nearest cloud, km
  smooth: 2,    // optical thickness from the base to the top, spread sideways
  dissolving: 3, // how far the nearest cloud is with it, 0..1
} as const;

/** Offset of each value of a cell of `places`, all 0..1. */
export const cumulusPlaces = {
  away: 0,      // to where the nearest cloud can begin with its lumps, times `farthest`
  lasting: 1,   // a cloud with a low value is the first to go near the storm
  torn: 2,
  awayHigh: 3,  // like `away`, only for what is higher than `level`
} as const;

/** One cloud, for tests. Lengths in m, the place from the southwest corner of the tile. */
export interface Cumulus { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly dissolving: number }

export interface CumulusField {
  readonly base: number;            // m
  readonly thickest: number;        // of the clouds that there are, m
  readonly cover: number;           // share of the sky that is covered, for tests
  readonly wind: Vec2;              // that carries them, relative to the ground, m/s
  readonly lean: Vec2;              // of their tops, m east and north for every m of height far above the base
  readonly shapes: Float32Array;    // 4 values for every cell, `cumulusShapes`; from west to east, then from south to north
  readonly places: Uint8Array;      // the same with `cumulusPlaces`, on the coarse grid
  readonly clouds: readonly Cumulus[];
}

/** One dome. */
interface Dome { readonly x: number; readonly y: number; readonly radius: number; readonly height: number; readonly cloud: number }

interface Cloud extends Cumulus { readonly lasting: number }

const toByte = (value: number) => Math.round(255 * Math.min(Math.max(value, 0), 1));
/** Rounded down, so that a ray never goes too far. */
const toWay = (way: number) => Math.floor(255 * Math.min(Math.max(way / config.farthest, 0), 1));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/** The way from one place to another on a map that repeats. */
function wrapped(way: number): number {
  return way - Math.round(way / config.tile) * config.tile;
}

/**
 * How much the storm holds the clouds down near its updraft, 0..1. After the tower it is the share of the rain, as in `cloudFrame`:
 * when the storm has ended, and on a day without one, nothing does.
 */
export function cumulusHeldBack({ develops }: Pick<CloudField, 'develops'>, { phase, phaseProgress, mesoV }: Pick<StormState, 'phase' | 'phaseProgress' | 'mesoV'>): number {
  if (!develops) return 0;
  return ease(phase === 'tower' ? phaseProgress : mesoV / precipitationAmount.fullMesoSpeed);
}

/** 0 where a range begins to 1 where it ends. */
const freeAt = (value: number, [none, all]: readonly [number, number]) => ease((value - none) / (all - none));

/**
 * How much the storm holds the clouds down at a place, 0..1. `away`: from the mesocyclone, m. `rim` and `shadowRim`: from the rim of the anvil and of
 * its shadow, m, negative inside. `storm` is `cumulusHeldBack`.
 */
export function cumulusHeldAt(away: number, rim: number, shadowRim: number, storm: number): number {
  const { distance, anvil, shadow } = cumulusNearStorm;
  return Math.max((1 - freeAt(away, distance)) * storm, 1 - Math.min(freeAt(rim, anvil), freeAt(shadowRim, shadow)));
}

/** What the storm leaves of a cloud, 0..1. `lasting` is that of the cloud. */
export function cumulusLife(lasting: number, held: number): number {
  const { fading } = cumulusNearStorm;
  return Math.min(Math.max((lasting - held * (1 + fading) + fading) / fading, 0), 1);
}

/** Optical thickness of a cloud from its base up to a height, m: the integral of the extinction. */
export function thicknessBelow(height: number): number {
  const { at100, power } = cumulusOptics;
  return at100 * 100 / (power + 1) * Math.max(height / 100, 0) ** (power + 1);
}

/** Distance to the surface of a cloud without its lumps, m, `over` the base, for the square of its height there, m², and its thickness. */
export function cumulusDistance(over: number, square: number, height: number): number {
  return (over ** 2 - square) / Math.max(over + Math.sqrt(Math.max(square, 0)), config.flank * height);
}

/** How far the lumps can reach out of a cloud of this thickness, m. */
export function cumulusLumpsReach(height: number): number {
  const { lumps: [, most], outside, lumpsBy: { thickness, range: [least, largest] } } = cumulusDrawing;
  return outside.share * most * Math.min(Math.max(height / thickness, least), largest);
}

/** A width with the distribution of `powers` for a number in 0..1. */
export function cumulusWidth(share: number, lcl: number): number {
  const { widths: [smallest, most], leastShare, powers: [p, q] } = config;
  const least = Math.max(smallest, leastShare * lcl);
  const middle = config.break * lcl;
  // Above the break the law has another factor, so that both parts meet there.
  const below = (middle ** (p + 1) - least ** (p + 1)) / (p + 1);
  const factor = middle ** (p - q);
  const above = factor * (most ** (q + 1) - middle ** (q + 1)) / (q + 1);
  const part = share * (below + above);
  if (part < below) return (least ** (p + 1) + part * (p + 1)) ** (1 / (p + 1));
  return (middle ** (q + 1) + (part - below) * (q + 1) / factor) ** (1 / (q + 1));
}

/** Places on the tile, sorted into squares, so that a search looks only at those near by. */
class Neighbors<T extends { readonly x: number; readonly y: number }> {
  readonly #count = Math.floor(config.tile / 1000);
  readonly #squares: T[][] = Array.from({ length: this.#count ** 2 }, () => []);

  add(item: T): void {
    this.#squares[this.#at(this.#index(item.y), this.#index(item.x))]?.push(item);
  }

  /** Whether one of the places within `reach`, m, of this one fits, by the way to it. */
  some(x: number, y: number, reach: number, fits: (dx: number, dy: number, item: T) => boolean): boolean {
    const wide = Math.min(Math.ceil(reach / config.tile * this.#count), Math.floor((this.#count - 1) / 2));
    const [column, row] = [this.#index(x), this.#index(y)];
    for (let j = row - wide; j <= row + wide; j++) {
      for (let i = column - wide; i <= column + wide; i++) {
        for (const item of this.#squares[this.#at(j, i)] ?? []) if (fits(wrapped(x - item.x), wrapped(y - item.y), item)) return true;
      }
    }
    return false;
  }

  #index(x: number): number {
    return Math.floor(x / config.tile * this.#count);
  }

  #at(row: number, column: number): number {
    const count = this.#count;
    return ((row % count) + count) % count * count + ((column % count) + count) % count;
  }
}

/** The clouds, until they cover this share of the tile. `wind`: below them, m/s. `downshear`: unit vector. */
function createClouds(seed: number, cover: number, lcl: number, wind: Vec2, downshear: Vec2): { clouds: Cloud[]; domes: Dome[] } {
  const random = createRandom(seed, streams.cumulus);
  const { tile, thicknessSpread, tall, flat, dissolving: fading, body, heads, bumps, foot, streets } = config;
  const widths: number[] = [];
  // Steps of the golden ratio fill 0..1 evenly, or the few largest clouds would make one run very different from another.
  const start = random();
  for (let area = 0; area < cover / (1 - config.banks.overlap) * tile ** 2;) {
    const width = cumulusWidth((start + widths.length * (Math.sqrt(5) - 1) / 2) % 1, lcl);
    widths.push(width);
    area += Math.PI / 4 * width ** 2;
  }
  widths.sort((a, b) => b - a);

  // Along the wind lengths count less, so the clouds are closer to each other there and farther apart across it.
  const speed = Math.hypot(...wind);
  const [alongX, alongY] = speed > 0 ? [wind[0] / speed, wind[1] / speed] : [1, 0];
  const stretch = Math.sqrt(mix(1, streets.stretch, ease((speed - streets.wind[0]) / (streets.wind[1] - streets.wind[0]))));
  const wayBetween = (dx: number, dy: number) =>
    Math.hypot((dx * alongX + dy * alongY) / stretch, (dy * alongX - dx * alongY) * stretch);
  const least = config.apart * config.spacing * lcl;

  /** For the shapes of the small ones, so that a change of these does not move the clouds. */
  const shapes = createRandom(seed + 0x5a9e, streams.cumulus);
  /** Large clouds; the small ones prefer the first of them. */
  const groups: Cumulus[] = [];
  /** The places of the large ones and of the gaps. */
  const taken = new Neighbors<{ readonly x: number; readonly y: number }>();
  const placed = new Neighbors<Cumulus>();
  const clouds: Cloud[] = [];
  const domes: Dome[] = [];
  const isFree = (x: number, y: number, width: number) => !placed.some(
    x, y, config.free * (width + config.widths[1]), (dx, dy, other) => Math.hypot(dx, dy) < config.free * (width + other.width),
  );
  const isApart = ([x, y]: Vec2, share: number) => !taken.some(x, y, share * least * stretch, (dx, dy) => wayBetween(dx, dy) < share * least);
  const anywhere = (): Vec2 => [random() * tile, random() * tile];

  // The banks, far apart. Each has a share of the area, and the next cloud goes to the one that lacks the most of its share.
  const { lone, sizes, touch, turn: [turnOfBank, turnOfPart], overlap } = config.banks;
  const spacing = config.banks.spacing * lcl;
  const centers: Vec2[] = [];
  const bankCount = Math.max(Math.round((tile / spacing) ** 2), 1);
  for (let i = 0; i < bankCount; i++) {
    let center = anywhere();
    for (let attempt = 0; attempt < 200; attempt++) {
      const reach = spacing * (1 - attempt / 260);
      if (!centers.some(([x, y]) => Math.hypot(wrapped(center[0] - x), wrapped(center[1] - y)) < reach)) break;
      center = anywhere();
    }
    centers.push(center);
  }
  const banks = centers.map((center) => ({
    center, lacks: mix(...sizes, random()), along: Math.atan2(alongY, alongX) + (2 * random() - 1) * turnOfBank, parts: [] as Cumulus[],
  }));
  const whole = banks.reduce((sum, { lacks }) => sum + lacks, 0);
  // The clouds of a bank are of one age and go together near the storm, or holes would divide it.
  const oldest = random();
  const ages = new Map(banks.map((bank, i) => [bank, { old: (oldest + i * (Math.sqrt(5) - 1) / 2) % 1, lasting: random() }]));
  for (const bank of banks) bank.lacks *= cover / (1 - overlap) * tile ** 2 * (1 - lone) / whole;

  for (const width of widths) {
    const isLarge = width > config.large * lcl;
    let place = anywhere();
    const bank = random() < lone ? undefined : banks.reduce((most, other) => other.lacks > most.lacks ? other : most);
    if (bank) {
      bank.lacks -= Math.PI / 4 * width ** 2;
      place = bank.center;
      for (let attempt = 0; attempt < 12; attempt++) {
        // Rather beside a large one, which are the first, or the small ones would make strings of beads.
        const beside = bank.parts[Math.floor(random() ** config.crowded * bank.parts.length)];
        if (!beside) break;
        const way = mix(...touch, random()) * (width + beside.width) / 2;
        const angle = bank.along + (random() < 0.5 ? Math.PI : 0) + (random() + random() - 1) * 2 * turnOfPart;
        place = [beside.x + way * Math.cos(angle), beside.y + way * Math.sin(angle)];
        // Not on top of another one of the bank.
        const [px, py] = place;
        if (!bank.parts.some((part) => Math.hypot(px - part.x, py - part.y) < 0.45 * touch[0] * (width + part.width))) break;
      }
    } else if (isLarge) {
      // If there is no such place left, a little closer.
      for (let attempt = 0; attempt < 120 && !isApart(place, 1 - attempt / 160); attempt++) place = anywhere();
      if (random() < config.empty) {
        taken.add({ x: place[0], y: place[1] });
        place = anywhere();
        for (let attempt = 0; attempt < 120 && !isApart(place, 1 - attempt / 160); attempt++) place = anywhere();
      }
    } else {
      for (let attempt = 0; attempt < 30; attempt++) {
        const parent = random() < config.anywhere ? undefined : groups[Math.floor(random() ** config.crowded * groups.length)];
        if (parent) {
          const way = 0.5 * parent.width - config.around * lcl * Math.log(1 - random());
          const angle = 2 * Math.PI * random();
          const [a, b] = [way * Math.cos(angle) * stretch, way * Math.sin(angle) / stretch];
          place = [parent.x + a * alongX - b * alongY, parent.y + a * alongY + b * alongX];
        } else place = anywhere();
        if (isFree(...place, width)) break;
      }
    }
    const [x, y] = place;

    const own = random();
    const age = bank && ages.get(bank);
    const old = age?.old ?? own;
    const dissolving = old < fading.share ? old / fading.share : 0;
    const height = Math.min(
      config.thickness * Math.sqrt(width / 1000) * mix(...thicknessSpread, random()) * (random() < tall.chance ? tall.by : 1)
        * mix(1, fading.flatter, dissolving),
      mix(...flat.share, random()) * width * Math.min(Math.max(width / flat.width, 1), 2), config.thickest,
    );
    const cloud: Cloud = {
      x, y, width, height, dissolving, lasting: age?.lasting ?? random(),
    };
    const index = clouds.push(cloud) - 1;
    placed.add(cloud);
    bank?.parts.push(cloud);
    if (isLarge) taken.add(cloud);
    if (isLarge) groups.splice(Math.floor(random() * (groups.length + 1)), 0, cloud);

    const isRow = stretch > 1.05 && random() < 0.7;
    const angle = isRow ? Math.atan2(alongY, alongX) + (random() - 0.5) : Math.PI * random();
    const narrow = Math.sqrt(mix(...body.stretch, random()));
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const add = (out: number, around: number, outer: number, share: number, lower: number, shift: number) => {
      const [a, b] = [out * Math.cos(around) * narrow * outer * width, out * Math.sin(around) / narrow * outer * width];
      const radius = Math.max(width * share, config.narrowest);
      domes.push({
        x: x + a * c - b * s - shift * downshear[0], y: y + a * s + b * c - shift * downshear[1],
        radius, height: Math.min(height * lower, config.tallestDome * radius), cloud: index,
      });
    };
    if (width < heads.from) {
      for (let i = 0; i < foot.count; i++) {
        const [a, b] = [((i + mix(0.3, 0.7, shapes())) / foot.count * 2 - 1) * foot.along, (2 * shapes() - 1) * foot.across];
        add(Math.hypot(a, b), Math.atan2(b, a), 1, mix(...foot.radius, shapes()), mix(...foot.height, shapes()), 0);
      }
      const [fewest, most] = bumps.count;
      const count = fewest + Math.floor(shapes() * (most - fewest + 1));
      const highest = Math.floor(shapes() * count);
      for (let i = 0; i < count; i++) {
        const [a, b] = [((i + mix(0.2, 0.8, shapes())) / count * 2 - 1) * bumps.along, (2 * shapes() - 1) * bumps.across];
        add(Math.hypot(a, b), Math.atan2(b, a), 1, mix(...bumps.radius, shapes()), i === highest ? 1 : mix(...bumps.height, shapes()), 0);
      }
      continue;
    }
    const wide = Math.min(2 + Math.floor(width / body.spacing), body.most);
    const turn = 2 * Math.PI * random();
    for (let i = 0; i < wide; i++) {
      // Around the middle in unequal steps, so that no two sides are alike.
      const out = i === 0 ? 0.3 * random() : mix(0.55, 1.1, random());
      add(out, turn + 2 * Math.PI * (i + random()) / wide, body.outer, mix(...body.radius, random()) * mix(1.2, 0.85, out), mix(...body.height, random()) * mix(1, 0.7, out), 0);
    }
    const high = Math.min(1 + Math.floor(width / heads.spacing), heads.most);
    for (let i = 0; i < high; i++) {
      add(Math.sqrt(random()), 2 * Math.PI * random(), heads.outer, mix(...heads.radius, random()) * (i === 0 ? 1.35 : 1),
        i === 0 ? 1 : mix(...heads.height, random()), heads.upshear * width);
    }
  }
  return { clouds, domes };
}

/** Spreads the values of a square map that repeats by a mean over this many cells to each side, twice, which is nearly a bell. */
function spreadOut(values: Float32Array, cells: number, radius: number): Float32Array {
  let from = values;
  const width = 2 * radius + 1;
  // Each pass turns the map by a quarter, so two of them are one along each side.
  for (let pass = 0; pass < 4; pass++) {
    const to = new Float32Array(cells ** 2);
    for (let row = 0; row < cells; row++) {
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += from[row * cells + (i + cells) % cells] ?? 0;
      for (let i = 0; i < cells; i++) {
        to[i * cells + row] = sum / width;
        sum += (from[row * cells + (i + radius + 1) % cells] ?? 0) - (from[row * cells + (i - radius + cells) % cells] ?? 0);
      }
    }
    from = to;
  }
  return from;
}

/**
 * Round lumps with creases between them, -1 to 1, on the cells of the map: the way to the nearest of points that are spread unevenly.
 * `size`: from one to the next, m, about.
 */
function createRelief(random: () => number, size: number): (i: number, j: number) => number {
  const count = Math.round(config.tile / size);
  const scale = count / config.cells;
  const points = Float32Array.from({ length: 2 * count ** 2 }, random);
  return (i, j) => {
    const [x, y] = [(i + 0.5) * scale, (j + 0.5) * scale];
    const [a, b] = [Math.floor(x), Math.floor(y)];
    let nearest = 2;
    for (let q = b - 1; q <= b + 1; q++) {
      for (let p = a - 1; p <= a + 1; p++) {
        const at = 2 * ((q + count) % count * count + (p + count) % count);
        nearest = Math.min(nearest, (p + (points[at] ?? 0) - x) ** 2 + (q + (points[at + 1] ?? 0) - y) ** 2);
      }
    }
    return 1 - 2.2 * Math.min(nearest, 0.9);
  };
}

/** Smooth hills, -1 to 1, on the cells of the map: random values `size` apart, m, about, with smooth ways between them. */
function createHills(random: () => number, size: number): Float32Array {
  const { tile, cells } = config;
  const count = Math.round(tile / size);
  const points = Float32Array.from({ length: count ** 2 }, () => 2 * random() - 1);
  const ways = Array.from({ length: cells }, (_, i) => {
    const at = (i + 0.5) * count / cells;
    const from = Math.floor(at);
    return { from, to: (from + 1) % count, share: ease(at - from) };
  });
  const hills = new Float32Array(cells ** 2);
  // First along the rows of points, then between two of them.
  const rows = Array.from({ length: count }, (_, row) => Float32Array.from(ways, ({ from, to, share }) => mix(points[row * count + from] ?? 0, points[row * count + to] ?? 0, share)));
  for (const [j, { from, to, share }] of ways.entries()) {
    const [below, above] = [rows[from], rows[to]];
    if (!below || !above) continue;
    for (let i = 0; i < cells; i++) hills[j * cells + i] = mix(below[i] ?? 0, above[i] ?? 0, share);
  }
  return hills;
}

/** For every cell of a map that repeats: the cell of the cloud next to it, which cloud that is, and the way to where it can begin, m. */
interface Nearest { readonly ways: Float32Array; readonly sources: Int32Array; readonly owners: Int32Array }

/** Every cell passes on which cell it is nearest to. `width`: of a cell, m. */
function spreadNearest({ ways, sources, owners }: Nearest, cells: number, width: number): void {
  const last = cells - 1;
  const take = (i: number, j: number, column: number, row: number) => {
    const at = j * cells + i;
    const from = (row < 0 ? last : row > last ? 0 : row) * cells + (column < 0 ? last : column > last ? 0 : column);
    const source = sources[from] ?? -1;
    if (source < 0 || source === sources[at]) return;
    const dx = Math.abs(i - source % cells);
    const dy = Math.abs(j - Math.floor(source / cells));
    const x = Math.min(dx, cells - dx);
    const y = Math.min(dy, cells - dy);
    // The cloud can be at the near side of its cell, and the ray at that of its own.
    const way = (Math.sqrt(x * x + y * y) - config.cellMargin) * width;
    if (way < (ways[at] ?? 0)) {
      ways[at] = way;
      sources[at] = source;
      owners[at] = owners[from] ?? 0;
    }
  };
  // Northward, southward and northward again, because the map repeats.
  for (const step of [1, -1, 1]) {
    for (let j = step > 0 ? 0 : last; j >= 0 && j <= last; j += step) {
      const before = j - step;
      for (let i = 0; i < cells; i++) {
        take(i, j, i - 1, j);
        take(i, j, i - 1, before);
        take(i, j, i, before);
        take(i, j, i + 1, before);
      }
      for (let i = last; i >= 0; i--) take(i, j, i + 1, j);
    }
  }
}

/** Prepares the cumulus of a run. */
export function createCumulusField(sounding: Sounding, { lcl }: DayIndices, seed: number): CumulusField {
  const { tile, cells, coarse, cover: { base: [low, high], share: [most, least] } } = config;
  const windAt = (z: number): Vec2 => [interpolate(z, sounding.z, sounding.u), interpolate(z, sounding.z, sounding.v)];
  const [bottom, top] = [windAt(lcl), windAt(lcl + 600)];
  const shear: Vec2 = [(top[0] - bottom[0]) / 600, (top[1] - bottom[1]) / 600]; // 1/s
  const strength = Math.hypot(...shear);
  const downshear: Vec2 = strength > 1e-5 ? [shear[0] / strength, shear[1] / strength] : [1, 0];
  const slope = Math.min(config.lean.perShear * strength, config.lean.most);

  const { clouds, domes } = createClouds(seed, mix(most, least, ease((lcl - low) / (high - low))), lcl, windAt(lcl / 2), downshear);

  // The surfaces, with the cloud that each cell belongs to.
  const spacing = tile / cells;
  const squares = new Float32Array(cells ** 2).fill(-1);
  const owners = new Int32Array(cells ** 2).fill(-1);
  const highest = new Float32Array(cells ** 2).fill(-Infinity);
  // Where each cell looks for the domes: bent away from its place, or all of them would be round.
  const bends = createRandom(seed + 0xbe7d, streams.cumulus);
  const [bendX, bendY] = [0, 1].map(() => {
    const layers = config.bent.sizes.map(({ size, by }) => ({ hills: createHills(bends, size), by }));
    const sum = new Float32Array(cells ** 2);
    for (const { hills, by } of layers) for (let cell = 0; cell < cells ** 2; cell++) sum[cell] = (sum[cell] ?? 0) + by * (hills[cell] ?? 0);
    return sum;
  }) as [Float32Array, Float32Array];
  const farthestBend = config.bent.sizes.reduce((sum, { by }) => sum + by, 0);
  for (const { x, y, radius, height, cloud } of domes) {
    const bent = Math.min(config.bent.most * radius / farthestBend, 1);
    const h2 = (height / 1000) ** 2;
    const whole = clouds[cloud]?.height ?? height;
    const { power: [gentle, steep], thick: [thin, thick] } = config.sides;
    const isThick = ease((whole - thin) / (thick - thin));
    const merge = mix(...config.merge, isThick) * (whole / 1000) ** 2;
    const power = mix(gentle, steep, isThick);
    // The higher the cloud, the closer to a drum, because a half ellipsoid would be a pointed hat with the lumps. Low ones have low sides.
    const drum = mix(1, 1.5, (gentle - power) / (gentle - steep));
    // Beyond its edge, so that the surface crosses it evenly, and as far as it joins others, or its end would be a line on them.
    const reach = Math.max(1.35, (1 + merge / h2) ** (0.5 / drum)) * radius + 60 + bent * farthestBend;
    const from = (at: number) => Math.floor((at - reach) / spacing);
    const until = (at: number) => Math.ceil((at + reach) / spacing);
    for (let j = from(y); j <= until(y); j++) {
      const row = (j + 2 * cells) % cells * cells;
      for (let i = from(x); i <= until(x); i++) {
        const cell = row + (i + 2 * cells) % cells;
        const dx = (i + 0.5) * spacing - x + bent * (bendX[cell] ?? 0);
        const dy = (j + 0.5) * spacing - y + bent * (bendY[cell] ?? 0);
        const out = (dx * dx + dy * dy) / (radius * radius);
        const inside = 1 - out ** drum;
        const square = Math.max(h2 * (inside > 0 ? inside ** power : inside), -1);
        const before = squares[cell] ?? -1;
        const more = Math.max(merge - Math.abs(before - square), 0);
        squares[cell] = Math.max(before, square) + more * more / (4 * merge);
        if (square > (highest[cell] ?? 0)) {
          highest[cell] = square;
          owners[cell] = cloud;
        }
      }
    }
  }

  // Near a cloud its thickness and age, blended with those of its neighbors.
  const owned = spreadOut(Float32Array.from(owners, (owner) => owner < 0 ? 0 : 1), cells, config.smoothOver);
  const blended = (value: (cloud: Cloud) => number, elsewhere: number) => {
    const values = clouds.map(value);
    return spreadOut(Float32Array.from(owners, (owner) => owner < 0 ? 0 : values[owner] ?? 0), cells, config.smoothOver)
      .map((sum, cell) => { const share = owned[cell] ?? 0; return share > 1e-3 ? sum / share : elsewhere; });
  };
  const heights = blended(({ height }) => height, 300);
  const ages = blended(({ dissolving }) => dissolving, 0);

  // Lumps on them, which also make their outlines uneven.
  const random = createRandom(seed + 0x5eed, streams.cumulus);
  const reliefs = config.relief.map(({ size, share, outline }) => ({ at: createRelief(random, size), share, outline }));
  const added = config.relief.reduce((sum, { share, outline }) => sum + share + outline, 0);
  for (let cell = 0; cell < cells ** 2; cell++) {
    const square = squares[cell] ?? -1;
    if ((owners[cell] ?? -1) < 0) continue;
    const height = heights[cell] ?? 300;
    const whole = (height / 1000) ** 2;
    if (square < -0.5 * whole) continue; // the lumps do not reach so far
    // On a high cloud they would be ridges down its walls.
    const depth = Math.min(Math.max(config.reliefFor / height, 0.35), 1);
    let [factor, offset] = [1, 0];
    for (const { at, share, outline } of reliefs) {
      const lump = at(cell % cells, Math.floor(cell / cells));
      factor += depth * share * lump;
      offset += depth * outline * lump;
    }
    // The most that the lumps and the joints add is taken off everywhere, or the tops would be higher than the cloud.
    squares[cell] = (square * (square > 0 ? factor : 1) + offset * whole) / (1 + depth * added + config.merge[1] / 4);
  }

  const soft = spreadOut(squares, cells, config.softRim.cells);
  for (let cell = 0; cell < cells ** 2; cell++) {
    const square = squares[cell] ?? -1;
    squares[cell] = mix(soft[cell] ?? -1, square, ease(square / (config.softRim.until * ((heights[cell] ?? 300) / 1000) ** 2)));
  }

  // On the coarse grid: the way to the next cloud. Every cell passes on which cell it is nearest to.
  const ratio = cells / coarse;
  const wideCell = tile / coarse;
  const column = new Float32Array(coarse ** 2); // optical thickness
  const [anyHeight, highOnes] = [0, 1].map(() => ({
    ways: new Float32Array(coarse ** 2).fill(Infinity), sources: new Int32Array(coarse ** 2).fill(-1), owners: new Int32Array(coarse ** 2).fill(-1),
  })) as [Nearest, Nearest];
  let covered = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const cell = j * cells + i;
      const square = squares[cell] ?? -1;
      const owner = owners[cell] ?? -1;
      if (owner < 0) continue;
      const cloud = clouds[owner];
      if (!cloud) continue;
      const at = Math.floor(j / ratio) * coarse + Math.floor(i / ratio);
      if (square > 0) {
        covered++;
        column[at] = (column[at] ?? 0) + thicknessBelow(1000 * Math.sqrt(square)) * mix(1, config.dissolving.density, cloud.dissolving) / ratio ** 2;
      }
      const height = heights[cell] ?? 0;
      const reach = config.reachMargin * cumulusLumpsReach(height);
      for (const [map, over] of [[anyHeight, 0], [highOnes, config.level]] as const) {
        if (map.sources[at] !== -1 || cumulusDistance(over, 1e6 * square, height) > reach) continue;
        map.ways[at] = -config.cellMargin * wideCell;
        map.sources[at] = at;
        map.owners[at] = owner;
      }
    }
  }
  for (const map of [anyHeight, highOnes]) spreadNearest(map, coarse, wideCell);
  const nearest = anyHeight.owners;

  const places = new Uint8Array(4 * coarse ** 2);
  for (let j = 0; j < coarse; j++) {
    for (let i = 0; i < coarse; i++) {
      const at = j * coarse + i;
      const cloud = clouds[nearest[at] ?? 0];
      if (!cloud) continue;
      const across = (wrapped((i + 0.5) * wideCell - cloud.x) * downshear[0] + wrapped((j + 0.5) * wideCell - cloud.y) * downshear[1]) / cloud.width;
      const { least: tornLeast, thickness: [thin, thick] } = config.tornSmall;
      const small = 1 - ease((cloud.height - thin) / (thick - thin));
      const growing = Math.max(mix(...config.torn, ease(across + 0.5)), small * mix(...tornLeast, ease(across + 0.5)));
      const torn = mix(growing, 1, Math.min(2 * cloud.dissolving, 1));
      places.set([toWay(anyHeight.ways[at] ?? 0), toByte(cloud.lasting), toByte(torn), toWay(highOnes.ways[at] ?? 0)], 4 * at);
    }
  }

  const { radii: [near, far], thick } = config.spread;
  // A mean twice over r cells to each side spreads by about 0.8 r.
  const [little, much] = [near, far].map((radius) => spreadOut(column, coarse, Math.max(Math.round(radius / 0.8 / wideCell), 1))) as [Float32Array, Float32Array];
  const shapes = new Float32Array(4 * cells ** 2);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const cell = j * cells + i;
      const [u, v] = [(i + 0.5) / ratio - 0.5, (j + 0.5) / ratio - 0.5];
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [p, q] = [u - a, v - b];
      const at = (di: number, dj: number) => (b + dj + coarse) % coarse * coarse + (a + di + coarse) % coarse;
      const [k00, k10, k01, k11] = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
      const read = (from: Float32Array) => mix(mix(from[k00] ?? 0, from[k10] ?? 0, p), mix(from[k01] ?? 0, from[k11] ?? 0, p), q);
      const height = heights[cell] ?? 300;
      shapes[4 * cell] = squares[cell] ?? -1;
      shapes[4 * cell + 1] = height / 1000;
      shapes[4 * cell + 2] = mix(read(little), read(much), Math.min(height / thick, 1));
      shapes[4 * cell + 3] = ages[cell] ?? 0;
    }
  }

  return {
    base: config.base * lcl, thickest: 1000 * Math.sqrt(squares.reduce((highestYet, square) => Math.max(highestYet, square), 0)), cover: covered / cells ** 2,
    wind: windAt(lcl + 300), lean: [slope * downshear[0], slope * downshear[1]],
    shapes, places, clouds: clouds.map(({ x, y, width, height, dissolving }) => ({ x: x - Math.floor(x / tile) * tile, y: y - Math.floor(y / tile) * tile, width, height, dissolving })),
  };
}
