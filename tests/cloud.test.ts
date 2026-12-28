import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { interpolate } from '../src/atmosphere/numeric';
import { parseSounding } from '../src/atmosphere/raob';
import type { Vec3 } from '../src/atmosphere/types';
import { cloudDetail, flankingLine, mammatus, tailCloud, wallCloud } from '../src/config/cloud';
import { hodographs } from '../src/config/day';
import {
  cloudAt, cloudBox, cloudDistanceAt, cloudFrame, cloudShape, cloudShapeAt, createCloudField, detailAt,
} from '../src/storm/cloud';
import type { CloudFrame } from '../src/storm/cloud';
import { createPhases } from '../src/storm/phases';
import { createPrecipitationField, finishMap, readMap, startMap } from '../src/storm/precipitation';
import type { StormState } from '../src/storm/types';
import { createWindField } from '../src/storm/wind';
import { readRaobFiles } from './helpers/raob-files.mjs';

const generated = Object.entries(hodographs).flatMap(([name, hodograph]) =>
  [0.012, 0.014, 0.016].map((qv0) => ({ name: `${name}, ${qv0 * 1000} g/kg`, sounding: generateSounding({ qv0, hodograph }) })));
// The lowest storm and those where the shape was the hardest to get right. All 20 soundings passed too, but take a minute.
const chosen = [
  'KDDC_2007-05-05_00', 'KDDC_2013-05-19_00', 'KDDC_2014-05-15_00', 'KOAX_2004-05-23_00', 'KOUN_2013-05-21_00', 'KSGF_2011-05-23_00',
  'KTOP_2003-05-05_00', 'KTOP_2014-05-15_00',
];
const real = Object.entries(readRaobFiles()).filter(([name]) => chosen.includes(name))
  .map(([name, text]) => ({ name, sounding: parseSounding(text) }));

const days = [...generated, ...real].map(({ name, sounding }) => {
  const indices = dayIndices(sounding);
  const precipitation = createPrecipitationField(sounding, indices, createWindField(sounding, 1), 1);
  return { name, sounding, indices, precipitation, field: createCloudField(sounding, indices, precipitation, 1) };
});
type Day = (typeof days)[number];

if (days.length !== 20) throw new Error('A sounding is missing.');
const strong = days.find(({ name }) => name === 'strong, 14 g/kg');
if (!strong) throw new Error('There is no strong day.');

function stateOf({ indices: { motion } }: Pick<Day, 'indices'>, change: Partial<StormState> = {}): StormState {
  return {
    time: 3000, phase: 'tornado', phaseProgress: 0.5, cycle: 0, pos: [30_000, 20_000], motion, mesoV: 25, mesoR: 2500, rfd: 1,
    tornado: null, ...change,
  };
}

function* range(from: number, to: number, step: number): Generator<number, void> {
  const count = Math.round((to - from) / step);
  for (let i = 0; i <= count; i++) yield from + i * step;
}

/** Places around the mesocyclone, relative to it. */
function* places(reach: number, step: number): Generator<[number, number], void> {
  for (const x of range(-reach, reach, step)) for (const y of range(-reach, reach, step)) yield [x, y];
}

/**
 * Lowest and highest cloud over a place relative to the mesocyclone, and how much there is: density times way, m. From below
 * until there is more than `enough`.
 */
function column(frame: CloudFrame, x: number, y: number, from: number, to: number, step = 25, enough = Infinity) {
  let [lowest, highest, amount] = [Infinity, -Infinity, 0];
  for (let i = 0; from + i * step <= to && amount <= enough; i++) {
    const z = from + i * step;
    const cloud = cloudAt(frame, [frame.pos[0] + x, frame.pos[1] + y, z]);
    if (cloud === 0) i += Math.max(Math.floor(cloudDistanceAt(frame, frame.pos[0] + x, frame.pos[1] + y, z) / step), 0);
    if (cloud > 0) {
      lowest = Math.min(lowest, z);
      highest = z;
      amount += cloud * step;
    }
  }
  return { lowest, highest, amount };
}

/** The same cloud without its tail, which reaches lower than the base also outside the mesocyclone. */
const withoutTail = (frame: CloudFrame): CloudFrame => ({ ...frame, tail: { ...frame.tail, radius: -20_000 } });

function median(values: number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
}

function angleBetween([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180 / Math.PI;
}

// The limits of the blocks up to "the clear slot" and of the rain were chosen before the values in the config were tuned.
describe.each(days)('the cloud on the day $name', (day) => {
  const { sounding, indices, precipitation, field } = day;
  const { lcl, motion } = indices;
  const el = indices.el ?? NaN;
  const frame = cloudFrame(field, stateOf(day));
  const closed = cloudFrame(field, stateOf(day, { rfd: 0 }));
  const { mesoR } = stateOf(day);

  it('has its base at the LCL, flat under the tower, and nothing lower but the wall cloud', () => {
    const bases: number[] = [];
    const tailless = withoutTail(closed);
    for (const [x, y] of places(20_000, 500)) {
      const { lowest } = column(tailless, x, y, 0, lcl + 500);
      const r = Math.hypot(x, y);
      if (r > mesoR) expect(lowest).toBeGreaterThan(lcl - 100);
      if (r > mesoR && Math.hypot(x - frame.tower.x, y - frame.tower.y) < 0.8 * frame.tower.radius) bases.push(lowest);
    }
    expect(bases.length).toBeGreaterThan(20);
    for (const base of bases) expect(Math.abs(base - lcl)).toBeLessThan(100);
  });

  it('has the top of its anvil at the EL, and only the dome over the updraft is higher', () => {
    const tops: number[] = [];
    let dome = -Infinity;
    for (const [x, y] of places(40_000, 1000)) {
      const { highest } = column(frame, x, y, lcl, el + 4000, 50);
      const fromTower = Math.hypot(x - frame.tower.x - field.lean[0] * (el - lcl), y - frame.tower.y - field.lean[1] * (el - lcl));
      if (fromTower > 1.5 * frame.tower.radius) {
        expect(highest).toBeLessThan(el + 300);
        if (highest > el - field.anvilThickness) tops.push(highest);
      } else dome = Math.max(dome, highest);
    }
    expect(tops.length).toBeGreaterThan(200);
    expect(Math.abs(median(tops) - el)).toBeLessThan(300);
    expect(dome).toBeGreaterThan(el);
    expect(dome).toBeLessThan(el + 2300);
  });

  it('has an anvil that points downwind', () => {
    const wind = [interpolate(el, sounding.z, sounding.u) - motion[0], interpolate(el, sounding.z, sounding.v) - motion[1]] as const;
    const old = cloudFrame(field, stateOf(day, { time: 5400 }));
    let [sumX, sumY, amount, ahead, behind] = [0, 0, 0, 0, 0];
    for (const [x, y] of places(120_000, 2000)) {
      const cloud = cloudAt(old, [old.pos[0] + x, old.pos[1] + y, el - 0.3 * field.anvilThickness]);
      sumX += cloud * x;
      sumY += cloud * y;
      amount += cloud;
      if (cloud === 0) continue;
      const along = (x * wind[0] + y * wind[1]) / Math.hypot(...wind);
      ahead = Math.max(ahead, along);
      behind = Math.max(behind, -along);
    }
    expect(angleBetween([sumX / amount, sumY / amount], wind)).toBeLessThan(15);
    expect(ahead).toBeGreaterThan(2 * behind);
  });

  it('has a wall cloud that reaches down to 55% of the LCL, under the mesocyclone', () => {
    let [sumX, sumY, count, lowest] = [0, 0, 0, Infinity];
    const tailless = withoutTail(frame);
    for (const [x, y] of places(6000, 100)) {
      if (cloudAt(tailless, [frame.pos[0] + x, frame.pos[1] + y, 0.775 * lcl]) > 0) { // halfway down the wall cloud
        sumX += x;
        sumY += y;
        count++;
      }
      if (Math.hypot(x, y) < 500) lowest = Math.min(lowest, column(frame, x, y, 0, lcl, 10).lowest);
    }
    expect(Math.abs(lowest - 0.55 * lcl)).toBeLessThan(100);
    expect(Math.hypot(sumX / count, sumY / count)).toBeLessThan(350); // its rim is lopsided on purpose
    // The weather service gives a fraction of a mile up to nearly 5 miles.
    const diameter = 2 * Math.sqrt(count * 100 ** 2 / Math.PI);
    expect(diameter).toBeGreaterThan(500);
    expect(diameter).toBeLessThan(8000);
  });

  it('has a clear slot on the rear side that opens steadily with the RFD', () => {
    const height = Math.min(2500, 0.3 * (el - lcl));
    const rear = Math.atan2(-motion[1], -motion[0]);
    /** Cloud on an arc behind the wall cloud, from the base up to `height`. */
    const amountAt = (rfd: number, from: number, to: number) => {
      const opening = cloudFrame(field, stateOf(day, { rfd }));
      let amount = 0;
      for (const angle of range(from, to, 10)) {
        const direction = rear + angle * Math.PI / 180;
        const r = 0.85 * mesoR;
        amount += column(opening, r * Math.cos(direction), r * Math.sin(direction), lcl - 100, lcl + height).amount;
      }
      return amount;
    };
    const amounts = [...range(0, 1, 0.1)].map((rfd) => amountAt(rfd, -30, 90));
    const [first = NaN] = amounts;
    expect(first).toBeGreaterThan(0.8 * 13 * height);
    for (const [i, amount] of amounts.entries()) {
      const before = amounts[i - 1] ?? amount;
      expect(amount).toBeLessThanOrEqual(before);
      expect(before - amount).toBeLessThan(0.25 * first);
    }
    expect(amounts.at(-1)).toBeLessThan(0.05 * first);
    // In front of the mesocyclone nothing changes.
    expect(amountAt(1, 150, 210) / amountAt(0, 150, 210)).toBeCloseTo(1, 2);
  });

  // With the RFD the clear slot removes low cloud also where the hook falls.
  it('has cloud above the rain, and low cloud above heavy rain without the RFD', () => {
    const cases: Partial<StormState>[] = [
      { rfd: 0 }, { rfd: 1 },
      ...[0.3, 0.5, 0.8].map((share): Partial<StormState> => (
        { phase: 'tower', phaseProgress: share, time: 450 * share, mesoV: 10 * share ** 2 * (3 - 2 * share), rfd: 0 })),
      { phase: 'decay', phaseProgress: 0.8, mesoV: 3, rfd: 0.1 },
    ];
    for (const change of cases) {
      const state = stateOf(day, change);
      const cloud = cloudFrame(field, state);
      const map = finishMap(startMap(precipitation, state));
      let [heavy, low] = [0, 0];
      for (const x of range(-20_000, 50_000, 2000)) {
        for (const y of range(-26_000, 46_000, 2000)) {
          const rain = readMap(map.rain, [x, y, 0]);
          if (rain < 1) continue;
          const { lowest, amount } = column(cloud, x, y, lcl - 100, el + 1000, 100, 200);
          expect(amount).toBeGreaterThan(200);
          if (rain < 10) continue;
          heavy++;
          if (lowest < lcl + 4000) low++;
        }
      }
      if (state.phase === 'tornado' && state.rfd === 0) expect(low / heavy).toBeGreaterThan(0.95);
    }
  }, 20_000);

  it('has no cloud outside the bound', () => {
    for (const change of [{}, { rfd: 0.4, mesoR: 3000, time: 9000 }, { phase: 'tower', phaseProgress: 0.6, time: 200, mesoV: 6, rfd: 0 }] satisfies Partial<StormState>[]) {
      const one = cloudFrame(field, stateOf(day, change));
      const { from, to } = cloudBox(one);
      // Fixed steps that do not fit together with the size of anything.
      let inside = 0;
      for (let i = 0; i < 20_000; i++) {
        const p: Vec3 = [
          one.pos[0] - 60_000 + i * 7919.3 % 160_000, one.pos[1] - 60_000 + i * 104_729.7 % 160_000, i * 1299.7 % 16_000,
        ];
        if (cloudAt(one, p) === 0) continue;
        inside++;
        expect(cloudDistanceAt(one, ...p)).toBeLessThanOrEqual(0);
        for (const axis of [0, 1, 2] as const) {
          expect(p[axis]).toBeGreaterThan(from[axis]);
          expect(p[axis]).toBeLessThan(to[axis]);
        }
      }
      expect(inside).toBeGreaterThan(50);
    }
  });
});

/** The course of a storm with a tornado and two cycles, in steps of 0.1 s until 60 s after its end. */
function* play({ indices }: Day, seed: number): Generator<StormState, void> {
  const storm = createPhases(indices, seed);
  for (let after = 0; after < 600;) {
    const state = storm.state();
    yield state;
    if (state.phase === 'decay' && state.phaseProgress === 1) after++;
    storm.step(0.1);
  }
}

/** A seed whose storm has every phase and a second cycle, but no more than that. */
function eventfulSeed(day: Day): number {
  for (let seed = 1; seed < 1000; seed++) {
    const storm = createPhases(day.indices, seed);
    const seen = new Set<string>();
    for (let step = 0; step < 100_000; step++) {
      const { phase, phaseProgress, cycle, tornado } = storm.state();
      if (tornado && tornado.vm > 40) seen.add('tornado');
      if (phase === 'decay' && phaseProgress === 1) {
        if (cycle === 1 && seen.has('tornado')) return seed;
        break;
      }
      storm.step(0.1);
    }
  }
  throw new Error('No seed has the wanted course.');
}

/** The outline of the wall cloud at a time, in steps of 3 degrees. */
function outline({ field, indices }: Day, time: number): number[] {
  const frame = cloudFrame({ ...field, lean: [0, 0] }, stateOf({ indices }, { time }));
  return Array.from({ length: 120 }, (_, i) => {
    const angle = i * 3 * Math.PI / 180;
    let sum = 0;
    for (const r of range(1000, 1600, 5)) {
      sum += cloudAt(frame, [frame.pos[0] + r * Math.cos(angle), frame.pos[1] + r * Math.sin(angle), 0.85 * indices.lcl]);
    }
    return sum;
  });
}

describe('the cloud over time', () => {
  const seed = eventfulSeed(strong);
  const { field, indices: { lcl, el } } = strong;

  it('has no jumps from one step to the next, in any phase and at any change of phase', () => {
    // Places that move with the storm, among them the wall cloud, the slot, the collar of the rope, the line and the rim.
    const spots: Vec3[] = [];
    for (const [x, y] of places(6000, 1500)) for (const z of [0.8 * lcl, lcl + 60, lcl + 1500, 6000]) spots.push([x, y, z]);
    for (const [x, y] of places(24_000, 8000)) for (const z of [3000, (el ?? 0) - 500]) spots.push([x, y, z]);
    let largest = 0;
    let [previous, phase, checked, step] = [[] as number[], '', 0, 0];
    for (const state of play(strong, seed)) {
      // Around every change of phase each step, otherwise two neighbouring steps out of 100.
      const near = state.phaseProgress < 0.002 || state.phaseProgress > 0.998;
      if (near ? step % 2 < 2 : step % 100 < 2) {
        const frame = cloudFrame(field, state);
        const values = spots.map(([x, y, z]) => cloudAt(frame, [state.pos[0] + x, state.pos[1] + y, z]));
        if (near || step % 100 === 1) {
          for (const [i, value] of values.entries()) largest = Math.max(largest, Math.abs(value - (previous[i] ?? value)));
          if (state.phase !== phase) checked++;
          phase = state.phase;
        }
        previous = values;
      } else previous = [];
      step++;
    }
    expect(checked).toBeGreaterThanOrEqual(8);
    expect(largest).toBeLessThan(0.05);
  }, 60_000);

  it('grows from an empty sky to the EL, and leaves only the anvil', () => {
    const tower = (phaseProgress: number) => {
      const mesoV = 10 * phaseProgress ** 2 * (3 - 2 * phaseProgress);
      return cloudFrame(field, stateOf(strong, { phase: 'tower', phaseProgress, time: 450 * phaseProgress, mesoV, rfd: 0 }));
    };
    const heights = [0, 0.1, 0.3, 0.5, 0.7, 1].map((share) => {
      const frame = tower(share);
      const middle = (z: number): [number, number] => [frame.tower.x + field.lean[0] * (z - lcl), frame.tower.y + field.lean[1] * (z - lcl)];
      return Math.max(...[...range(0, 15_000, 50)].filter((z) => column(frame, ...middle(z), z, z).amount > 0));
    });
    expect(heights[0]).toBe(-Infinity);
    for (const [x, y] of places(30_000, 1000)) expect(column(tower(0), x, y, 0, 15_000, 250).amount).toBe(0);
    expect(heights).toEqual(heights.toSorted((a, b) => a - b));
    expect(heights.at(-1)).toBeGreaterThan(el ?? NaN);

    const ended = cloudFrame(field, stateOf(strong, { phase: 'decay', phaseProgress: 1, mesoV: 0, rfd: 0, time: 6000 }));
    let remnant = 0;
    for (const [x, y] of places(30_000, 1000)) {
      const { lowest, amount } = column(ended, x, y, 0, 15_000, 100);
      expect(lowest).toBeGreaterThan((el ?? NaN) - 3000);
      remnant += amount;
    }
    expect(remnant).toBeGreaterThan(0);
  });

  it('lowers the wall cloud during `organizing` and takes it back in `decay`', () => {
    const lowest = (change: Partial<StormState>) => column(cloudFrame(field, stateOf(strong, change)), 0, 0, 0, lcl + 200, 10).lowest;
    const down = [0, 0.25, 0.5, 0.75, 1].map((phaseProgress) => lowest({ phase: 'organizing', phaseProgress, rfd: 0 }));
    expect(down).toEqual(down.toSorted((a, b) => b - a));
    expect(Math.abs((down[0] ?? NaN) - lcl)).toBeLessThan(100);
    expect(Math.abs((down[4] ?? NaN) - 0.55 * lcl)).toBeLessThan(100);
    // Before a new cycle `mesoV` does not fall below 10 m/s.
    expect(Math.abs(lowest({ phase: 'decay', phaseProgress: 1, mesoV: 10, rfd: 0 }) - lcl)).toBeLessThan(100);
  });

  it('carries the top of a rope that has left the wall cloud', () => {
    const base = 0.55 * lcl;
    const top = [2 * base, 0] as const;
    const state = (vm: number): StormState => stateOf(strong, { phase: 'rope', tornado: { pos: [30_000, 20_000], topOffset: top, vm, rm: 60, base } });
    const frame = cloudFrame(field, state(25));
    expect(Math.abs(column(frame, ...top, 0, lcl, 10).lowest - base)).toBeLessThan(100);
    expect(frame.collar.radius).toBeLessThan(frame.wall.radius);
    // Only the tiers of the base are left there.
    expect(column(cloudFrame(field, state(0)), ...top, 0, lcl + 200, 10).lowest).toBeGreaterThan(lcl - 200);
  });

  it('gives a wide tornado a wider and more even wall cloud, and changes nothing for others', () => {
    const base = 0.55 * lcl;
    const around = (rm: number) => {
      const state = stateOf(strong, { phase: 'tornado', tornado: { pos: [30_000, 20_000], topOffset: [0, 0], vm: 60, rm, base } });
      return { mesoR: state.mesoR, frame: cloudFrame(field, state) };
    };
    const { frame: { wall, wallLumps, wallTilt, slot, tail } } = around(30);
    for (const rm of [100, 206]) expect(around(rm).frame).toMatchObject({ wall, wallLumps, wallTilt, slot });
    for (const rm of [600, 750]) {
      const { frame, mesoR } = around(rm);
      expect(frame.wall.radius).toBeCloseTo(Math.max(wallCloud.radius * mesoR, 2.1 * rm), 6);
      expect(frame.wallTilt).toBe(0);
      expect(frame.wallLumps).toBe(cloudDetail.baseLumps);
      expect(frame.tail).toEqual(tail); // it is beside the tornado: with the calm lumps of the wall cloud it was a blade with straight edges
      // The clear slot begins as far from the wall cloud as else, or it would cut the cloud off above it, and ends where it did.
      expect(frame.slot.radius - frame.slot.halfWidth - frame.wall.radius).toBeCloseTo(slot.radius - slot.halfWidth - wall.radius, 6);
      expect(frame.slot.radius + frame.slot.halfWidth).toBeCloseTo(slot.radius + slot.halfWidth, 6);
    }
  });

  it('turns the detail of the wall cloud counterclockwise', () => {
    const before = outline(strong, 3000);
    const after = outline(strong, 3020);
    // The later outline fits best to the earlier one turned by some angle.
    const mismatch = Array.from({ length: 41 }, (_, i) => i - 20)
      .map((shift) => ({ shift, sum: before.reduce((sum, value, i) => sum + Math.abs(value - (after[(i + shift + 120) % 120] ?? NaN)), 0) }))
      .toSorted((a, b) => a.sum - b.sum);
    expect(mismatch[0]?.shift).toBeGreaterThan(0);
    expect(mismatch[0]?.shift).toBeLessThan(12);
  });
});

const deviation = (values: number[]) => {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
};

/** Mean change between neighbours. */
const roughness = (values: number[]) => values.slice(1).reduce((sum, value, i) => sum + Math.abs(value - (values[i] ?? NaN)), 0) / (values.length - 1);

/** Means over a width in m, of values every 10 m. */
const smooth = (values: number[], width: number) => {
  const reach = width / 2 / 10;
  return values.slice(50, -50).map((_, i) => {
    const near = values.slice(Math.round(50 + i - reach), Math.round(50 + i + reach) + 1);
    return near.reduce((sum, value) => sum + value, 0) / near.length;
  });
};

// The limits were set before the first run. Two of them were changed for the calm base and the torn wall cloud that the author chose on 2026-12-25.
describe('the relief of the underside', () => {
  const { field, indices: { lcl } } = strong;
  const at = (time: number) => cloudFrame(field, stateOf(strong, { time, rfd: 0 }));
  const frame = at(3000);
  /** Height at which the cloud reaches a quarter of its density over a place relative to the mesocyclone, m. */
  const bottomAt = (one: CloudFrame, x: number, y: number) => {
    for (const z of range(0.4 * lcl, lcl + 300, 4)) if (cloudAt(one, [one.pos[0] + x, one.pos[1] + y, z]) > 0.25) return z;
    return NaN;
  };
  /** The bottom along the rim of the wall cloud, every 25 m of it. */
  const rim = (one: CloudFrame) => {
    const { radius } = one.wall;
    return [...range(0, 2 * Math.PI, 25 / radius)].map((angle) => bottomAt(one, 0.9 * radius * Math.cos(angle), 0.9 * radius * Math.sin(angle)));
  };
  // One line at one moment is a single sample of the noise, so the median of many counts. The author agreed on 2026-12-26.
  it('has lumps of about 50, 200 and 800 m on the base beside the wall cloud', () => {
    const heights = [...range(1200, 5800, 200)].map(at).flatMap((one) =>
      [-1, 1].map((side) => [...range(-2500, 2500, 10)].map((x) => bottomAt(one, one.tower.x + x, one.tower.y + side * 3200))));
    expect(heights).toHaveLength(48);
    for (const [[small, large], least] of [[[0, 100], 1.5], [[100, 400], 4], [[400, 1000], 2]] as const) {
      const sizes = heights.map((line) => {
        const blurred = smooth(line, large);
        return deviation(smooth(line, small).map((value, i) => value - (blurred[i] ?? NaN)));
      });
      expect(sizes.toSorted((a, b) => a - b)[sizes.length / 2], `${small} to ${large} m`).toBeGreaterThan(least);
    }
  });

  it('has a torn and lopsided rim of the wall cloud, which turns without winding up', () => {
    const first = rim(frame);
    expect(Math.max(...first) - Math.min(...first)).toBeGreaterThan(80);
    expect(roughness(first)).toBeGreaterThan(5);
    const later = roughness(rim(at(6000)));
    expect(later / roughness(first)).toBeGreaterThan(0.5);
    expect(later / roughness(first)).toBeLessThan(2);
    const radii = Array.from({ length: 72 }, (_, i) => {
      const angle = i * Math.PI / 36;
      return Math.max(...[...range(300, 2500, 10)].filter((r) => cloudAt(frame, [frame.pos[0] + r * Math.cos(angle), frame.pos[1] + r * Math.sin(angle), 0.8 * lcl]) > 0.25));
    });
    expect(Math.max(...radii) / Math.min(...radii)).toBeGreaterThan(1.2);
  });

  it('has no jumps at the wall cloud, from place to place and in time', () => {
    const next = at(3000.1);
    let [inEdge, inPlace, inTime] = [0, 0, 0];
    for (let i = 0; i < 20_000; i++) {
      const [x, y, z] = [-1800 + i * 7919.3 % 3600, -1800 + i * 104_729.7 % 3600, lcl * (0.5 + i * 0.618034 % 0.6)];
      const density = (one: CloudFrame, dx = 0, dz = 0) => cloudAt(one, [one.pos[0] + x + dx, one.pos[1] + y, z + dz]);
      const here = density(frame);
      if (here > 0 && here < 1) inEdge++;
      inPlace = Math.max(inPlace, Math.abs(density(frame, 5) - here), Math.abs(density(frame, 0, 5) - here));
      inTime = Math.max(inTime, Math.abs(density(next) - here));
    }
    expect(inEdge).toBeGreaterThan(1000);
    expect(inPlace).toBeLessThan(0.18);
    expect(inTime).toBeLessThan(0.05);
  });
});

/** Places along the tail, `way` from the rim of the wall cloud, 1 at the tip, `aside` in m to the left. */
const alongTail = ({ wall, tail: { along: [ax, ay], length, bend, sway } }: CloudFrame, way: number, aside = 0): [number, number] => {
  const [forward, left] = [wall.radius + way * length, aside - bend * way * way - 4 * sway * way * (1 - way)];
  return [forward * ax - left * ay, forward * ay + left * ax];
};
/** Depth of the lowest cloud under the base, m. */
const hangs = (day: Day, frame: CloudFrame, place: [number, number]) => day.indices.lcl - column(frame, ...place, 0, day.indices.lcl + 300, 10).lowest;

/** The same for the strong day at 0.3 of the way along the tail. */
const tailDepth = (change: Partial<StormState>) => {
  const frame = cloudFrame(strong.field, stateOf(strong, { rfd: 0, ...change }));
  return hangs(strong, frame, alongTail(frame, 0.3));
};

describe('the tail cloud', () => {
  it.each(days)('joins the wall cloud, gets thinner outward and is the only low cloud there on the day $name', (day) => {
    const frame = cloudFrame(day.field, stateOf(day, { rfd: 0 }));
    const { lcl } = day.indices;
    const { tail } = frame;
    const lowest = [0, 0.15, 0.3, 0.45, 0.6].map((way) => hangs(day, frame, alongTail(frame, way)));
    // Lower than the base may be anywhere, and no lower than the wall cloud with its lumps.
    for (const depth of lowest) expect(depth).toBeGreaterThan(100 * tail.depth / tailCloud.depth);
    for (const depth of lowest) expect(depth).toBeLessThan(0.45 * lcl + tail.depth);
    expect(hangs(day, frame, alongTail(frame, 1.15))).toBeLessThan(100);
    // Whatever is low outside the mesocyclone is less than this far from its middle line.
    const reach = tailCloud.halfWidth * tail.depth + 250;
    const line = Array.from({ length: 41 }, (_, i) => alongTail(frame, i / 40));
    for (const [x, y] of places(8000, 250)) {
      if (Math.hypot(x, y) < stateOf(day).mesoR || hangs(day, frame, [x, y]) < 100) continue;
      expect(Math.min(...line.map(([a, b]) => Math.hypot(x - a, y - b)))).toBeLessThan(reach);
    }
  });

  it('grows out of the base and the wall cloud as a wedge, without a gap of sky at its root', () => {
    // Open air between the tail and the base over its middle line, m, median of 13 moments.
    const { lcl } = strong.indices;
    const [root, middle] = [0.1, 0.45].map((way) => median([...range(1200, 4800, 300)].map((time) => {
      const frame = cloudFrame(strong.field, stateOf(strong, { time, rfd: 0 }));
      const [x, y] = alongTail(frame, way);
      const { lowest } = column(frame, x, y, 0, lcl + 300, 10, 0);
      return [...range(lowest, lcl, 10)].filter((z) => cloudAt(frame, [frame.pos[0] + x, frame.pos[1] + y, z]) === 0).length * 10;
    })));
    expect(root).toBeLessThan(20); // 170 m before the wedge
    expect(middle).toBeGreaterThan(50); // farther out it is a tail of its own
  });

  it('is one piece that gets thinner, not a row of beads', () => {
    for (const time of range(1200, 4800, 300)) {
      const frame = cloudFrame(strong.field, stateOf(strong, { time, rfd: 0 }));
      // The thickest cloud, density times m of height, across the tail at places 40 m apart. Farther out its end may be torn.
      const along = [...range(0.1, 0.55, 40 / frame.tail.length)].map((way) => Math.max(...[...range(-200, 200, 50)].map((aside) =>
        column(frame, ...alongTail(frame, way, aside), 0, strong.indices.lcl - 100, 10).amount)));
      for (const [i, one] of along.entries()) {
        expect(one).toBeGreaterThan(12);
        expect(one).toBeGreaterThan(0.2 * Math.max(...along.slice(i))); // no neck
      }
    }
  });

  it('ends in shreds with gaps between them, not in a needle', () => {
    let [torn, looked, alone] = [0, 0, 0];
    for (const time of range(1200, 4800, 300)) {
      const frame = cloudFrame(strong.field, stateOf(strong, { time, rfd: 0 }));
      const cloudy = [...range(0.7, 1, 40 / frame.tail.length)].map((way) => [...range(-200, 200, 50)].some((aside) =>
        column(frame, ...alongTail(frame, way, aside), 0, strong.indices.lcl - 100, 10).amount > 5));
      looked += cloudy.length;
      torn += cloudy.filter((is) => !is).length;
      if (cloudy.some((is, i) => is && cloudy[i - 1] === false)) alone++;
    }
    expect(torn / looked).toBeGreaterThan(0.2);
    expect(torn / looked).toBeLessThan(0.9);
    expect(alone).toBeGreaterThan(2); // a piece on its own beyond a gap
  });

  it('is another one in every storm and changes slowly', () => {
    const tails = [...range(1, 40, 1)].map((seed) => {
      const field = { ...strong.field, seed };
      return [3000, 3001, 3300].map((time) => cloudFrame(field, stateOf(strong, { time, rfd: 0 })).tail) as [CloudFrame['tail'], CloudFrame['tail'], CloudFrame['tail']];
    });
    for (const name of ['length', 'radius', 'bend'] as const) {
      const values = tails.map(([now]) => now[name]);
      expect(Math.max(...values) / Math.min(...values)).toBeGreaterThan(1.3);
      for (const [now, next] of tails) expect(Math.abs(next[name] / now[name] - 1)).toBeLessThan(0.01);
      expect(median(tails.map(([now, , later]) => Math.abs(later[name] / now[name] - 1)))).toBeGreaterThan(0.02);
    }
  });

  it('grows and fades with the wall cloud', () => {
    const grown = [0, 0.5, 0.75, 1].map((phaseProgress) => tailDepth({ phase: 'organizing', phaseProgress }));
    expect(grown[0]).toBeLessThan(100);
    expect(grown).toEqual(grown.toSorted((a, b) => a - b));
    expect(grown.at(-1)).toBeGreaterThan(150);
    expect(tailDepth({ phase: 'decay', phaseProgress: 1, mesoV: 10 })).toBeLessThan(100);
  });
});

describe('the variety of the billows', () => {
  const frame = cloudFrame(strong.field, stateOf(strong, { rfd: 0 }));
  const { tower } = frame;
  const { lean, base } = strong.field;
  /** Way from outside to a density on the side of the tower, m from its axis. NaN: none. */
  const wayTo = (angle: number, z: number, density: number) => {
    const [x, y] = [frame.pos[0] + tower.x + lean[0] * (z - base), frame.pos[1] + tower.y + lean[1] * (z - base)];
    for (let r = tower.radius + 900; r > tower.radius - 1100; r -= 10) {
      if (cloudAt(frame, [x + r * Math.cos(angle), y + r * Math.sin(angle), z]) >= density) return r;
    }
    return NaN;
  };
  // The side away from the rain, where the tower is seen, in patches of 1.2 km by 1.2 km.
  const patches = [...range(-2, 0.4, 0.27)].flatMap((angle) => [...range(base + 1800, base + 6600, 1200)].map((z) => ({ angle, z })));

  it('has calm parts of the tower next to wild ones', () => {
    const relief = patches.map(({ angle, z }) => {
      const radii = [...range(0, 1200, 100)].flatMap((up) => [...range(0, 0.25, 0.05)].map((aside) => wayTo(angle + aside, z + up, 0.3))).filter((r) => !Number.isNaN(r));
      return deviation(radii);
    }).filter((size) => size > 0).toSorted((a, b) => a - b);
    expect(relief.length).toBeGreaterThan(20);
    const at = (share: number) => relief[Math.floor(share * relief.length)] ?? NaN;
    expect(at(0.9) / at(0.1)).toBeGreaterThan(2);
  });

  it('has smaller lumps on a tower of the flanking line that stands alone, which else would be one round head', () => {
    const { field } = strong;
    const out = new Float64Array(5);
    const calm = cloudFrame(field, stateOf(strong, { rfd: 0 }));
    const lumpsAt = (x: number, y: number) => {
      cloudShapeAt(calm, calm.pos[0] + x, calm.pos[1] + y, field.base + cloudDetail.baseDepth, out);
      return out[cloudShape.lumps] ?? NaN;
    };
    const { tower: main, line } = calm;
    const [x = NaN, y = NaN, radius = NaN] = line.slice(-4); // the farthest one
    expect(Math.hypot(x - main.x, y - main.y)).toBeGreaterThan(main.radius + radius);
    expect(lumpsAt(x + field.line[0] * radius, y + field.line[1] * radius)).toBeCloseTo(cloudDetail.towerLumps * flankingLine.lumps * field.scale, 6);
    expect(lumpsAt(main.x - main.radius * field.line[0], main.y - main.radius * field.line[1])).toBeGreaterThan(0.7 * cloudDetail.towerLumps * field.scale);
  });

  it('has crisp and soft edges on the tower, and softer ones on the anvil', () => {
    const widths = patches.map(({ angle, z }) => wayTo(angle, z, 0.05) - wayTo(angle, z, 0.6)).filter((width) => width > 0).toSorted((a, b) => a - b);
    const at = (share: number) => widths[Math.floor(share * widths.length)] ?? NaN;
    expect(at(0.8) / at(0.2)).toBeGreaterThan(1.5);
    const out = new Float64Array(7);
    const { x, y, length } = frame.anvil;
    const [wx, wy] = strong.field.anvilWind;
    cloudShapeAt(frame, frame.pos[0] + x + wx * length, frame.pos[1] + y + wy * length, strong.field.top - 500, out);
    expect(out[cloudShape.edge]).toBeGreaterThan(3 * frame.edge);
  });
});

describe('the mammatus and the folds of the rear', () => {
  const { field } = strong;
  const frame = cloudFrame(field, stateOf(strong));
  const out = new Float64Array(7);
  /** The shape at places in and near the cloud, around the mesocyclone. */
  function* shapes(of: CloudFrame, step = 2000) {
    for (const [x, y] of places(60_000, step)) {
      for (const z of range(of.field.base, of.field.top + 1500, 250)) {
        const place = [of.pos[0] + x, of.pos[1] + y, z] as const;
        cloudShapeAt(of, ...place, out);
        const [distance = NaN, lumps = NaN, , , , , pouches = NaN] = out;
        if (distance < lumps) yield { place, z, pouches };
      }
    }
  }

  // With a neck under the anvil the side of the cloud over the rain has heads instead of the folds, on purpose: see `folds` in `cloudFrame`.
  it.each([
    { name: strong.name, neck: true },
    { name: 'KOAX_2004-05-23_00', neck: false },
  ])('hang under the anvil and on the high side of the cloud over the rain, not at the upper face or beside the tower: $name, neck $neck', ({ name, neck }) => {
    const day = days.find((one) => one.name === name);
    if (!day) throw new Error(`There is no day ${name}.`);
    const storm = cloudFrame(day.field, stateOf(day));
    if (neck) expect(storm.anvil.folds).toBe(0);
    else expect(storm.anvil.folds).toBeGreaterThan(0.9);
    const counts = { hanging: 0, folded: 0 };
    const { field: { lean, base, top }, pos, tower } = storm;
    for (const { place: [east, north], z, pouches } of shapes(storm)) {
      const axis = [pos[0] + tower.x + lean[0] * (z - base), pos[1] + tower.y + lean[1] * (z - base)] as const;
      expect(Math.abs(pouches)).toBeLessThanOrEqual(1);
      if (pouches > 0) {
        counts.hanging++;
        expect(z).toBeLessThan(top - mammatus.under[0]);
        expect(z).toBeGreaterThan(base + 0.05 * (top - base));
        expect(Math.hypot(east - axis[0], north - axis[1]) - tower.radius).toBeGreaterThan(0);
      } else if (pouches < 0) counts.folded++;
    }
    expect(counts.hanging).toBeGreaterThan(500);
    if (neck) expect(counts.folded).toBe(0);
    else expect(counts.folded).toBeGreaterThan(100);
  });

  it('move the surface by no more than its lumps, or a ray would miss them', () => {
    let most = 0;
    for (const pouches of [-1, -0.5, 0, 0.5, 1]) {
      for (const { place } of shapes(frame, 4000)) most = Math.max(most, Math.abs(detailAt(frame, 1, 0, pouches, ...place)));
    }
    expect(most).toBeLessThanOrEqual(1);
    expect(most).toBeGreaterThan(0.5);
  });

  it('form only some time after the anvil begins to spread', () => {
    const young = cloudFrame(field, stateOf(strong, { time: 600 }));
    expect(young.anvil.pouches).toBe(0);
    expect(frame.anvil.pouches).toBe(1);
    for (const { pouches } of shapes(young, 4000)) expect(Math.abs(pouches)).toBe(0);
  });

  it('leaves the streaks weak in some areas and strong in others', () => {
    // Relief along 6 km across the wind, in areas far apart on the anvil.
    const [wx, wy] = field.anvilWind;
    const relief = [...places(48_000, 8000)].map(([x, y]) => deviation([...range(-3000, 3000, 250)].map((across) =>
      detailAt(frame, 1, 0, 0, frame.pos[0] + x - wy * across, frame.pos[1] + y + wx * across, field.top - 300)))).toSorted((a, b) => a - b);
    const at = (share: number) => relief[Math.floor(share * relief.length)] ?? NaN;
    expect(at(0.9) / at(0.1)).toBeGreaterThan(3);
  });
});

describe('the joint between the tower and the cloud over the rain', () => {
  // Where the detail of the rain cloud began too early, the side of the tower was smooth and ended in a straight edge.
  it.each(days)('keeps the heads of the tower on its side up to the surface of the rain cloud on the day $name', (day) => {
    const { field } = day;
    const out = new Float64Array(7);
    const depth = field.top - field.base;
    let near = 0;
    for (const change of [{ rfd: 0 }, { phase: 'organizing', phaseProgress: 0.5, mesoV: 15, rfd: 0 }] satisfies Partial<StormState>[]) {
      const frame = cloudFrame(field, stateOf(day, change));
      const { tower } = frame;
      const rainCloud = { ...frame, tower: { ...tower, radius: -20_000 }, line: frame.line.map((value, i) => i % 4 === 2 ? -20_000 : value) };
      const withoutRain = { ...frame, flank: { ...frame.flank, radius: -20_000, columnRadius: -20_000 } };
      for (const up of range(0.1 * depth, 0.35 * depth, 0.025 * depth)) {
        if (up > depth - field.anvilThickness - 1500) break; // the look of the anvil begins 1500 m from it
        for (const angle of range(0, 2 * Math.PI, Math.PI / 360)) {
          const p: Vec3 = [
            frame.pos[0] + tower.x + field.lean[0] * up + tower.radius * Math.cos(angle),
            frame.pos[1] + tower.y + field.lean[1] * up + tower.radius * Math.sin(angle), field.base + up,
          ];
          const distanceTo = (one: CloudFrame) => {
            cloudShapeAt(one, ...p, out);
            return out[cloudShape.distance] ?? NaN;
          };
          const toRainCloud = distanceTo(rainCloud);
          // Higher up the side bends into the top.
          if (toRainCloud < 0 || toRainCloud > 1000 || Math.abs(distanceTo(withoutRain)) > 50) continue;
          near++;
          cloudShapeAt(frame, ...p, out);
          expect(out[cloudShape.spread]).toBeLessThan(0.01);
        }
      }
    }
    expect(near).toBeGreaterThan(10);
  });
});

describe('the density', () => {
  const frame = cloudFrame(strong.field, stateOf(strong));

  const [first] = days;
  const lowest = days.reduce((low, day) => ((day.indices.el ?? NaN) - day.indices.lcl < (low.indices.el ?? NaN) - low.indices.lcl ? day : low), first ?? strong);

  it.each([strong, lowest])('is between 0 and 1 and has no jumps from place to place on the day $name', (day) => {
    const one = cloudFrame(day.field, stateOf(day));
    let largest = 0;
    let cloudy = 0;
    for (let i = 0; i < 40_000; i++) {
      const p: Vec3 = [one.pos[0] - 20_000 + i * 7919.3 % 50_000, one.pos[1] - 20_000 + i * 104_729.7 % 50_000, i * 1299.7 % 13_000];
      const here = cloudAt(one, p);
      expect(here).toBeGreaterThanOrEqual(0);
      expect(here).toBeLessThanOrEqual(1);
      if (here > 0) cloudy++;
      for (const next of [[p[0] + 5, p[1], p[2]], [p[0], p[1] + 5, p[2]], [p[0], p[1], p[2] + 5]] as const) {
        largest = Math.max(largest, Math.abs(cloudAt(one, next) - here));
      }
    }
    expect(cloudy).toBeGreaterThan(1000);
    expect(largest).toBeLessThan(0.15);
  });

  it('is the same for the same seed and differs for another one', () => {
    const { sounding, indices, precipitation } = strong;
    const other = (seed: number) => cloudFrame(createCloudField(sounding, indices, precipitation, seed), stateOf(strong));
    const [same, different] = [other(1), other(2)];
    let differences = 0;
    for (const [x, y] of places(12_000, 700)) {
      const p: Vec3 = [frame.pos[0] + x, frame.pos[1] + y, 3000];
      expect(cloudAt(same, p)).toBe(cloudAt(frame, p));
      if (cloudAt(different, p) !== cloudAt(frame, p)) differences++;
    }
    expect(differences).toBeGreaterThan(20);
  });
});

describe('the bound', () => {
  it('lets a nearly level ray go far under the base without missing any cloud', () => {
    const moments: Partial<StormState>[] = [
      {}, { phase: 'organizing', phaseProgress: 0.5, rfd: 0 }, { phase: 'tower', phaseProgress: 0.6, time: 270, mesoV: 6, rfd: 0 },
      { phase: 'decay', phaseProgress: 0.8, mesoV: 3, rfd: 0.1 },
    ];
    for (const day of days) {
      for (const change of moments) {
        const frame = cloudFrame(day.field, stateOf(day, change));
        let skipped = 0;
        for (let i = 0; i < 60; i++) {
          const angle = i * 2.4;
          const [x, y] = [frame.pos[0] - 9000 + i * 7919 % 18_000, frame.pos[1] - 9000 + i * 3571 % 18_000];
          const z = frame.bottom * (0.5 + i * 37 % 50 / 100);
          const climb = 0.02 + i % 5 * 0.03;
          const flat = Math.sqrt(1 - climb * climb);
          const free = cloudDistanceAt(frame, x, y, z, climb);
          if (free <= 0) continue;
          skipped = Math.max(skipped, free);
          for (const way of range(0, free * 0.999, free / 40)) {
            const p: Vec3 = [x + way * flat * Math.cos(angle), y + way * flat * Math.sin(angle), z + way * climb];
            expect(cloudAt(frame, p)).toBe(0);
          }
        }
        expect(skipped).toBeGreaterThan(2000);
      }
    }
  });

  it('lets a ray skip empty space without missing any cloud', () => {
    for (const change of [{}, { rfd: 0.5, phase: 'rfd' }, { phase: 'tower', phaseProgress: 0.4, time: 180, mesoV: 3.5, rfd: 0 }] satisfies Partial<StormState>[]) {
      const frame = cloudFrame(strong.field, stateOf(strong, change));
      let skipped = 0;
      for (let i = 0; i < 150; i++) {
        const from: Vec3 = [frame.pos[0] - 30_000 + i * 7919 % 60_000, frame.pos[1] - 30_000 + i * 3571 % 60_000, 2 + i * 977 % 3000];
        const angle = i * 2.4;
        const up = (i % 7 - 1) / 8;
        const flat = Math.sqrt(1 - up * up);
        const at = (t: number): Vec3 => [from[0] + t * flat * Math.cos(angle), from[1] + t * flat * Math.sin(angle), from[2] + t * up];
        for (let t = 0; t < 40_000;) {
          const free = cloudDistanceAt(frame, ...at(t));
          if (free > 0) skipped += free;
          for (const share of [0.1, 0.35, 0.6, 0.85, 0.999]) if (free > 0) expect(cloudAt(frame, at(t + share * free))).toBe(0);
          t += Math.max(free, 200);
        }
      }
      expect(skipped).toBeGreaterThan(1e6);
    }
  });
});

describe('a day without an LFC', () => {
  it('has only a small cumulus that dissolves again', () => {
    const sounding = generateSounding({ qv0: 0.008, hodograph: hodographs.moderate });
    const indices = dayIndices(sounding);
    expect(indices.lfc).toBeNull();
    const precipitation = createPrecipitationField(sounding, indices, createWindField(sounding, 1), 1);
    const field = createCloudField(sounding, indices, precipitation, 1);
    const amounts = ([['tower', 0], ['tower', 0.5], ['tower', 1], ['decay', 0], ['decay', 0.5], ['decay', 1]] as const).map(([phase, phaseProgress]) => {
      const frame = cloudFrame(field, stateOf({ indices }, { phase, phaseProgress, mesoV: 0, rfd: 0 }));
      let total = 0;
      for (const [x, y] of places(12_000, 300)) {
        const { lowest, highest, amount } = column(frame, x, y, 0, 15_000, 100);
        total += amount;
        if (amount === 0) continue;
        expect(lowest).toBeGreaterThan(indices.lcl - 100);
        expect(highest).toBeLessThan(indices.lcl + 1500);
      }
      return total;
    });
    const [none, half = NaN, full = NaN, stays, less, gone] = amounts;
    expect(none).toBe(0);
    expect(half).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(half);
    expect(stays).toBe(full);
    expect(less).toBeLessThan(full);
    expect(gone).toBe(0);
  });
});

describe('a day without wind', () => {
  it('has a cloud without NaN', () => {
    const calm = generateSounding({ qv0: 0.014, hodograph: hodographs.weak });
    const sounding = { ...calm, u: calm.u.map(() => 0), v: calm.v.map(() => 0) };
    const indices = { ...dayIndices(sounding), motion: [0, 0] as const };
    const field = createCloudField(sounding, indices, createPrecipitationField(sounding, indices, createWindField(sounding, 1), 1), 1);
    const frame = cloudFrame(field, stateOf({ indices }));
    let total = 0;
    for (const [x, y] of places(20_000, 1000)) total += column(frame, x, y, 0, 15_000, 250).amount;
    expect(total).toBeGreaterThan(0);
    for (const limit of Object.values(cloudBox(frame)).flat()) expect(limit).not.toBeNaN();
  });
});
