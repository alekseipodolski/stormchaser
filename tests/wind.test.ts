import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { parseSounding } from '../src/atmosphere/raob';
import type { Sounding, Vec2, Vec3 } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { mostSubvortices } from '../src/config/wind';
import { stateBetween } from '../src/storm/moment';
import { createPhases } from '../src/storm/phases';
import type { StormState, TornadoState } from '../src/storm/types';
import { angularShare, funnelRadius, pressureDeficit, tangentialShare } from '../src/storm/vortex';
import { createWindField, mesoSpeedAround, pressureDeficitAt, subvorticesOf, windAt, windFrame } from '../src/storm/wind';
import type { Bend, Subvortex, WindField, WindFrame } from '../src/storm/wind';
import { readRaobFiles } from './helpers/raob-files.mjs';
import { expectShare } from './helpers/soundings';

const strongDay = generateSounding({ qv0: 0.014, hodograph: hodographs.strong });
const calmDay: Sounding = { ...strongDay, u: strongDay.u.map(() => 0), v: strongDay.v.map(() => 0) };

/** The same wind without gusts. */
function steady(field: WindField): WindField {
  const { east, north } = field.gusts;
  return { ...field, gusts: { east: east.map(() => 0), north: north.map(() => 0) } };
}

const strongField = createWindField(strongDay, 1);
const strongSteady = steady(strongField);
const calm = steady(createWindField(calmDay, 1));

const center: Vec2 = [26_000, 22_000];
const northeast: Vec2 = [12, 9]; // 15 m/s
const tornado: TornadoState = { pos: center, topOffset: [90, 40], vm: 70, rm: 120, base: 700 };
/** A moving point with nothing around it. */
const empty: StormState = {
  time: 2000, phase: 'tornado', phaseProgress: 0.5, cycle: 0, pos: center, motion: northeast, mesoV: 0, mesoR: 2500, rfd: 0, tornado: null,
};
const mature: StormState = { ...empty, mesoV: 25, rfd: 1, tornado };

function wind(frame: WindFrame, p: Vec3): [number, number, number] {
  const out = new Float64Array(3);
  windAt(frame, p, out);
  return [out[0] ?? NaN, out[1] ?? NaN, out[2] ?? NaN];
}

function speed(frame: WindFrame, p: Vec3): number {
  const [u, v] = wind(frame, p);
  return Math.hypot(u, v);
}

/** Horizontal wind at the distance `r` in the direction `angle` from `from`: outward and counterclockwise around it. */
function around(frame: WindFrame, from: Vec2, r: number, angle: number, z: number): [outward: number, turning: number] {
  const [x, y] = [Math.cos(angle), Math.sin(angle)];
  const [u, v] = wind(frame, [from[0] + r * x, from[1] + r * y, z]);
  return [u * x + v * y, v * x - u * y];
}

/** The axis of the tornado at the height `z`, up to the base. It leans, and up to a tilt of 0.15 it is straight. */
function axis({ pos, topOffset, base }: TornadoState, z: number, bend?: Bend): Vec3 {
  const at = (i: 0 | 1) => pos[i] + topOffset[i] * z / base
    + (bend?.[i].reduce((sum, bow, k) => sum + bow * Math.sin((k + 1) * Math.PI * z / base), 0) ?? 0);
  return [at(0), at(1), z];
}

function* range(from: number, to: number, step: number): Generator<number, void> {
  const count = Math.round((to - from) / step);
  for (let i = 0; i <= count; i++) yield from + i * step;
}

/** Where the largest value is, and that value. */
function highest(xs: Iterable<number>, f: (x: number) => number): [x: number, value: number] {
  let best: [number, number] = [NaN, -Infinity];
  for (const x of xs) {
    const value = f(x);
    if (value > best[1]) best = [x, value];
  }
  return best;
}

/** The state after every step until the storm has ended, and for 10 s after that. */
function* play(sounding: Sounding, seed: number): Generator<StormState, void> {
  const storm = createPhases(dayIndices(sounding), seed);
  for (let after = 0; after < 100;) {
    const state = storm.state();
    yield state;
    if (state.phaseProgress === 1) after++;
    storm.step(0.1);
  }
}

const headings = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
const wide: TornadoState = { ...tornado, rm: 400 };

/** Speed at the distance `rm` from the axis at the height `z`, to the right and to the left of the direction of the storm. */
function sides(frame: WindFrame, { pos, motion: [mu, mv] }: StormState, { rm, topOffset, base }: TornadoState, z: number) {
  const m = Math.hypot(mu, mv);
  const [x, y] = axis({ pos, topOffset, base, vm: 0, rm }, z);
  const side = (sign: number) => speed(frame, [x + sign * rm * mv / m, y - sign * rm * mu / m, z]);
  return [side(1), side(-1)] as const;
}

describe('right and left of the tornado', () => {
  it('differs by twice the translation speed that the air has at the radius of the maximum', () => {
    for (const heading of headings) {
      for (const m of [5, 15, 25]) {
        const motion: Vec2 = [m * Math.cos(heading), m * Math.sin(heading)];
        const state = { ...empty, motion, tornado };
        const [right, left] = sides(windFrame(calm, state), state, tornado, 600);
        expectShare(right - left, 2 * m * Math.exp(-1 / 9), 1e-3);
      }
    }
  });

  it('is stronger on the right in the complete wind, with gusts, at every height up to the base', () => {
    let least = Infinity;
    for (const vortex of [tornado, wide]) {
      for (const heading of headings) {
        for (const m of [5, 15, 25]) {
          const motion: Vec2 = [m * Math.cos(heading), m * Math.sin(heading)];
          // One ring can have a subvortex on the left, so the sides of the wide tornado are averaged over an orbit.
          const times = vortex === wide ? [...range(0, 60, 1)] : [0];
          for (const z of [0, 2, 10, 50, 100, 300, 700]) {
            let difference = 0;
            for (const time of times) {
              const state = { ...mature, time, motion, tornado: vortex };
              const [right, left] = sides(windFrame(strongField, state), state, vortex, z);
              difference += (right - left) / times.length;
            }
            least = Math.min(least, difference / m);
          }
        }
      }
    }
    expect(least).toBeGreaterThan(1);
  });
});

describe('the axis of the tornado', () => {
  it('has exactly the motion of the storm as its horizontal wind, with everything else around it', () => {
    let checked = 0;
    let largest = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const field = createWindField(strongDay, seed);
      let step = 0;
      for (const state of play(strongDay, seed)) {
        if (!state.tornado || state.tornado.vm < 15 || step++ % 50 > 0) continue;
        const frame = windFrame(field, state);
        for (const share of [0, 0.01, 0.1, 0.5, 1]) {
          const [u, v] = wind(frame, axis(state.tornado, share * state.tornado.base, frame.bend));
          largest = Math.max(largest, Math.abs(u - state.motion[0]), Math.abs(v - state.motion[1]));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(largest).toBeLessThan(1e-9);
  });

  it('holds for every motion, also at rest, and for a wide tornado', () => {
    for (const motion of [[0, 0], [0, -8], [-20, 3], [0.1, 0]] as const) {
      const [u, v] = wind(windFrame(strongField, { ...mature, motion, tornado: wide }), axis(wide, 350));
      expect(Math.hypot(u - motion[0], v - motion[1])).toBeLessThan(1e-9);
    }
  });

  it('takes over from the wind of the storm in proportion while the tornado is weaker than 15 m/s', () => {
    const at = (vm: number) => wind(windFrame(strongSteady, { ...mature, tornado: { ...tornado, vm } }), axis(tornado, 10));
    const [before] = wind(windFrame(strongSteady, { ...mature, tornado: null }), axis(tornado, 10));
    expect(at(0)[0]).toBeCloseTo(before, 12);
    expect(at(7.5)[0]).toBeCloseTo((before + northeast[0]) / 2, 9);
    expect(at(15)[0]).toBeCloseTo(northeast[0], 9);
  });
});

describe('components', () => {
  it('has the wind of the sounding far from the storm, slowed near the ground', () => {
    const frame = windFrame(strongSteady, { ...empty, pos: [1e6, 1e6] });
    expect(wind(frame, [0, 0, 0])).toEqual([0, 0, 0]);
    const at50 = wind(frame, [0, 0, 50]);
    expectShare(at50[1], 8 + 12 * Math.sin(Math.PI / 80), 1e-3);
    expectShare(wind(frame, [0, 0, 10])[1] / at50[1], Math.log(201) / Math.log(1001), 1e-9);
    for (const z of [125, 2000, 6010, 15_000]) {
      const [u, v] = wind(frame, [0, 0, z]);
      const k = Math.min(Math.max((z - 2000) / 4000, 0), 1.5);
      const a = Math.min(z / 2000, 1) * Math.PI / 2;
      expect(u).toBeCloseTo(-3 + 12 * (1 - Math.cos(a)) + 18 * k, 1);
      expect(v).toBeCloseTo(8 + 12 * Math.sin(a), 1);
    }
    expect(wind(frame, [0, 0, 40_000])).toEqual(wind(frame, [0, 0, 15_000]));
  });

  it('follows a real sounding, which has uneven levels', () => {
    const sounding = parseSounding(readRaobFiles()['KDDC_2012-04-15_00'] ?? '');
    const frame = windFrame(steady(createWindField(sounding, 1)), { ...empty, pos: [1e6, 1e6] });
    for (const [i, z] of sounding.z.entries()) {
      const [u, v] = wind(frame, [0, 0, z]);
      if (z > 50) expect(Math.hypot(u - (sounding.u[i] ?? NaN), v - (sounding.v[i] ?? NaN))).toBeLessThan(0.15);
    }
  });

  it('has the inflow at 12 m/s at 5 km, only toward the center, and none from 1.5 km up', () => {
    const frame = windFrame(calm, { ...empty, mesoV: 20 });
    const inward = (r: number, z: number) => -around(frame, center, r, 1, z)[0];
    const [r, peak] = highest(range(0, 40_000, 100), (distance) => inward(distance, 50));
    expect(r).toBe(5000);
    expectShare(peak, 12, 0.005);
    expect(inward(0, 50)).toBeCloseTo(0, 12);
    expect(inward(5000, 750)).toBeCloseTo(6, 9);
    expect(inward(5000, 1500)).toBeCloseTo(0, 9);
    expect(-around(windFrame(calm, { ...empty, mesoV: 10 }), center, 5000, 1, 50)[0]).toBeCloseTo(peak / 2, 9);
    expect(-around(windFrame(calm, { ...empty, mesoV: 30 }), center, 5000, 1, 50)[0]).toBeCloseTo(peak, 9);
  });

  it('has the mesocyclone at its full speed up to 7 km and none from 10 km up', () => {
    const frame = windFrame(calm, { ...empty, mesoV: 25 });
    const turning = (r: number, z: number) => around(frame, center, r, 2, z)[1];
    const [r, peak] = highest(range(0, 20_000, 50), (distance) => turning(distance, 3000));
    expect(r).toBe(2500);
    for (const z of [50, 7000]) expect(turning(2500, z)).toBeCloseTo(peak, 9);
    expect(peak).toBeCloseTo(25, 9);
    expect(turning(2500, 8500)).toBeCloseTo(12.5, 9);
    for (const z of [10_000, 20_000]) expect(turning(2500, z)).toBeCloseTo(0, 12);
  });

  it('has the RFD at 15 to 35 m/s, 2 km from a point 2.5 km behind the center, and none from 1 km up', () => {
    const origin: Vec2 = [center[0] - 2000, center[1] - 1500];
    const peaks = Array.from({ length: 200 }, (_, cycle) => {
      const frame = windFrame(calm, { ...empty, cycle, rfd: 1 });
      const [r, peak] = highest(range(0, 10_000, 100), (distance) => around(frame, origin, distance, cycle, 50)[0]);
      expect(r).toBe(2000);
      expect(around(frame, origin, 2000, cycle, 1000)[0]).toBeCloseTo(0, 9);
      expect(around(windFrame(calm, { ...empty, cycle, rfd: 0.5 }), origin, 2000, cycle, 50)[0]).toBeCloseTo(peak / 2, 9);
      return peak / (1 - 0.0025 * 3 + 2 * 0.05 ** 3); // the height of 50 m in the depth of 1 km
    });
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(15 - 1e-9);
    expect(Math.min(...peaks)).toBeLessThan(16);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(35 + 1e-9);
    expect(Math.max(...peaks)).toBeGreaterThan(34);
  });

  it('spreads the RFD from the center of a storm at rest', () => {
    const frame = windFrame(calm, { ...empty, motion: [0, 0], rfd: 1 });
    expect(speed(frame, [...center, 50])).toBe(0);
    expect(speed(frame, [center[0] + 2000, center[1], 50])).toBeGreaterThan(14);
  });

  it('has the tangential, radial and vertical wind of a tornado', () => {
    const still: StormState = { ...empty, motion: [0, 0], tornado: { ...tornado, topOffset: [0, 0] } };
    const frame = windFrame(calm, still);
    const [r, peak] = highest(range(0, 1000, 1), (distance) => around(frame, center, distance, 3, 0)[1]);
    expect([r, peak]).toEqual([120, expect.closeTo(70, 9)]);
    expect(around(frame, center, 120, 3, 0)[0]).toBeCloseTo(-35, 9);
    expect(around(frame, center, 120, 3, 60)[0]).toBeCloseTo(-35 / Math.E, 9);
    const rising = [0, 50, 100, 700].map((z) => wind(frame, [...center, z])[2]);
    expect(rising).toEqual([0, 24.5, 49, 49].map((w) => expect.closeTo(w, 9)));
    expect(wind(frame, [center[0] + 120, center[1], 700])[2]).toBeCloseTo(49 / Math.E, 9);
  });

  it('ends the tornado smoothly within 1 km above the base', () => {
    const frame = windFrame(calm, { ...empty, tornado });
    const at = (z: number) => speed(frame, [center[0] + 90, center[1] + 40 + 1000, z]);
    expect(at(1200) / at(700)).toBeCloseTo(0.5, 1);
    expect(at(1700)).toBe(0);
    expect(at(5000)).toBe(0);
  });

  it('has gusts of 15 to 25% of the local speed that depend on the place and the time', () => {
    const ratios: number[] = [];
    let largest = 0;
    for (const [i, z] of [10, 100, 1000].entries()) {
      let sum = 0;
      let count = 0;
      for (const x of range(-9000, 9000, 173)) {
        for (const y of range(-9000, 9000, 191)) {
          const p: Vec3 = [center[0] + x, center[1] + y, z];
          const state: StormState = { ...mature, time: 1010 * i, tornado: null };
          const [u, v] = wind(windFrame(strongField, state), p);
          const [u0, v0] = wind(windFrame(strongSteady, state), p);
          const share = Math.hypot(u - u0, v - v0) / Math.hypot(u0, v0);
          sum += share ** 2;
          count++;
          largest = Math.max(largest, share);
        }
      }
      ratios.push(Math.sqrt(sum / count));
    }
    for (const ratio of ratios) {
      expect(ratio).toBeGreaterThan(0.15);
      expect(ratio).toBeLessThan(0.25);
    }
    expect(largest).toBeLessThan(0.55);

    // Moving along with the pattern horizontally, one still sees the gusts change.
    const far = (time: number, x: number) => wind(windFrame(strongField, { ...empty, time }), [x, 0, 100])[0];
    const [drift] = wind(windFrame(strongSteady, empty), [0, 0, 50]);
    expect(Math.abs(far(0, 0) - far(20, 20 * drift))).toBeGreaterThan(0.01);
  });
});

const subvorticesAt = (time: number, change: Partial<TornadoState> = {}, seed = 1, cycle = 0) => {
  const state: StormState = { ...empty, time, cycle, tornado: { ...wide, ...change } };
  return subvorticesOf({ seed }, state, { ...wide, ...change });
};

const fastestAt = (rm: number) => Math.max(...subvorticesAt(2000, { rm }).map(({ vm }) => vm));

describe('subvortices', () => {
  it('are two or three nearly always, in a tornado wider than 250 m only', () => {
    const [alive, strong] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
    let moments = 0;
    for (let seed = 0; seed < 20; seed++) {
      for (const time of range(1000, 1600, 1)) {
        expect(subvorticesAt(time, { rm: 250 }, seed)).toEqual([]);
        const all = subvorticesAt(time, {}, seed);
        expect(all.length).toBeLessThanOrEqual(mostSubvortices);
        const half = all.filter(({ strength }) => strength > 0.5).length;
        alive[all.length] = (alive[all.length] ?? NaN) + 1;
        strong[half] = (strong[half] ?? NaN) + 1;
        moments++;
      }
    }
    const share = (counts: number[], ...numbers: number[]) => numbers.reduce((sum, i) => sum + (counts[i] ?? NaN), 0) / moments;
    expect(share(alive, 2, 3, 4)).toBeGreaterThan(0.99);
    expect(share(strong, 2, 3)).toBeGreaterThan(0.8);
    expect(share(strong, 0)).toBeLessThan(0.01);
  });

  it('live 10 to 20 s, each with its own speed, size and way, and never jump', () => {
    const lives = new Map<number, Subvortex[]>();
    const step = 0.02;
    for (const time of range(1000, 1200, step)) {
      for (const one of subvorticesAt(time)) lives.set(one.number, [...lives.get(one.number) ?? [], one]);
    }
    const whole = [...lives.values()].filter((life) => (life[0]?.age ?? 1) < 0.01 && (life.at(-1)?.age ?? 0) > 0.99);
    expect(whole.length).toBeGreaterThan(30);
    const values = { lasts: new Set<number>(), vm: new Set<number>(), rm: new Set<number>(), turned: new Set<number>() };
    for (const life of whole) {
      const [first, last] = [life[0], life.at(-1)];
      if (!first || !last) throw new Error('There is no life.');
      expect(Math.abs(life.length * step - first.lasts)).toBeLessThan(0.1);
      expect(first.lasts).toBeGreaterThanOrEqual(10);
      expect(first.lasts).toBeLessThanOrEqual(20);
      expect(first.vm).toBeLessThan(0.1);
      expect(last.vm).toBeLessThan(0.1);
      const most = Math.max(...life.map(({ vm }) => vm)) / wide.vm;
      expect(most).toBeGreaterThan(0.39);
      expect(most).toBeLessThanOrEqual(0.7);
      const turned = last.angle - first.angle; // counterclockwise, slower than the air
      expect(turned).toBeGreaterThan(0);
      expect(turned / first.lasts).toBeLessThan(wide.vm / wide.rm * angularShare(0.5 ** 2));
      for (const [i, one] of life.entries()) {
        const before = life[i - 1];
        if (!before) continue;
        expect(Math.hypot(one.east - before.east, one.north - before.north) / step).toBeLessThan(70);
        expect(Math.abs(one.vm - before.vm) / step).toBeLessThan(0.7 * 70 * 1.5 / 0.25 / 10 * 1.01);
        expect(one.orbit).toBeGreaterThan(0.4);
        expect(one.orbit).toBeLessThan(1.06);
      }
      values.lasts.add(first.lasts); values.vm.add(most); values.rm.add(first.rm); values.turned.add(turned);
    }
    for (const set of Object.values(values)) expect(set.size).toBe(whole.length);
  });

  it('follow from the time and the seed alone', () => {
    expect(subvorticesAt(1234.5)).toEqual(subvorticesAt(1234.5));
    expect(subvorticesAt(1234.5, {}, 2)).not.toEqual(subvorticesAt(1234.5));
    expect(subvorticesAt(1234.5, {}, 1, 1)).not.toEqual(subvorticesAt(1234.5));
  });

  it('grow from nothing as the radius passes 250 m', () => {
    expect(fastestAt(250.1)).toBeLessThan(0.001);
    expect(fastestAt(300)).toBeCloseTo(fastestAt(350) / 2, 1);
    expect(fastestAt(350)).toBeCloseTo(fastestAt(450), 1);
  });

  it('leave a thinner tornado as it is', () => {
    const { vortices, subvortices } = windFrame(calm, { ...empty, tornado: { ...tornado, rm: 250 } });
    expect(vortices).toEqual([{ east: center[0], north: center[1], vm: 70, rm: 250 }]);
    expect(subvortices).toEqual([]);
  });

  it('take their rotation from the tornado: far away and on average at its ring the wind stays the same', () => {
    for (const time of range(2000, 2100, 7)) {
      const state: StormState = { ...empty, time, motion: [0, 0], tornado: { ...wide, topOffset: [0, 0] } };
      const frame = windFrame(calm, state);
      expect(frame.vortices[0]?.vm).toBeLessThan(70);
      const alone = { ...frame, vortices: [{ east: center[0], north: center[1], vm: 70, rm: 400 }] };
      for (const [x, z, share] of [[25, 600, 0.001], [1, 600, 0.12]] as const) {
        const angles = Array.from({ length: 180 }, (_, i) => i * Math.PI / 90);
        const mean = (one: WindFrame) => angles.reduce((sum, angle) => sum + around(one, center, x * 400, angle, z)[1], 0) / angles.length;
        expectShare(mean(frame), mean(alone), share);
      }
    }
  });

  it('raise the highest speed and lower the pressure', () => {
    const speeds: number[] = [];
    for (let cycle = 0; cycle < 40; cycle++) {
      const frame = windFrame(calm, { ...empty, cycle, motion: [0, 0], tornado: { ...wide, topOffset: [0, 0] } });
      let most = 0;
      for (const { east, north, rm, vm } of frame.subvortices) {
        for (const x of range(-1.5 * rm, 1.5 * rm, rm / 6)) {
          for (const y of range(-1.5 * rm, 1.5 * rm, rm / 6)) most = Math.max(most, speed(frame, [east + x, north + y, 0]));
        }
        const lower = pressureDeficitAt(frame, [east, north, 0]) - pressureDeficit(Math.hypot(east - center[0], north - center[1]), 70, 400);
        expect(lower).toBeGreaterThan(pressureDeficit(0, vm, rm) * 0.99);
      }
      speeds.push(most / 70);
    }
    // Before, with two to five equal ones that stayed, it was 1.59 to 1.74.
    speeds.sort((a, b) => a - b);
    expect(speeds[20]).toBeGreaterThan(1.5);
    expect(speeds[20]).toBeLessThan(1.8);
    expect(speeds.at(-1)).toBeLessThan(2.1);
  });
});

describe('mesocyclone around a wide tornado', () => {
  it('keeps its speed around others', () => {
    for (const rm of [30, 120, 250, 350]) expect(mesoSpeedAround({ vm: 100, rm }, 25, 2500)).toBe(25);
  });

  it('loses the circulation of the tornado, so that far away both together turn as it did alone', () => {
    for (const [vm, rm, mesoV, mesoR] of [[60, 600, 25, 2500], [45, 750, 30, 2000], [40, 700, 20, 2900]] as const) {
      const left = mesoSpeedAround({ vm, rm }, mesoV, mesoR);
      const r = 20_000;
      const together = vm * tangentialShare(r / rm) + left * tangentialShare(r / mesoR);
      expectShare(together, mesoV * tangentialShare(r / mesoR), 1e-6);
    }
    // It never turns the other way round.
    expect(mesoSpeedAround({ vm: 100, rm: 750 }, 20, 2000)).toBe(0);
  });
});

describe('pressureDeficitAt', () => {
  it('agrees with the funnel at every height, around the tilted axis', () => {
    const frame = windFrame(strongField, mature);
    for (const z of [0, 100, 400, 600]) {
      const r = funnelRadius(z, tornado.base, tornado.vm, tornado.rm);
      expect(r).toBeGreaterThan(0);
      for (const heading of headings) {
        const [x, y] = axis(tornado, z);
        const deficit = pressureDeficitAt(frame, [x + r * Math.cos(heading), y + r * Math.sin(heading), z]);
        expectShare(deficit, 1.1 * 9.81 * (tornado.base - z), 1e-9);
      }
    }
  });

  it('ends above the base and without a tornado', () => {
    expect(pressureDeficitAt(windFrame(calm, empty), [...center, 0])).toBe(0);
    const frame = windFrame(calm, mature);
    const at = (z: number) => pressureDeficitAt(frame, [center[0] + 90, center[1] + 40, z]);
    expect(at(700)).toBeCloseTo(pressureDeficit(0, 70, 120), 6);
    expect(at(1200)).toBeCloseTo(pressureDeficit(0, 35, 120), 6);
    expect(at(1700)).toBe(0);
  });
});

/** Upper limits of the change with distance, 1/s, from the formulas: across, and up from 50 m. And of the speed, m/s. */
function steepest({ tornado: core, vortices, mesoV, mesoR, inflowSpeed, rfdSpeed }: WindFrame): { across: number; up: number; speed: number } {
  // A vortex is steepest at its center, 1.757 vm / rm, and with the radial wind sqrt(1.25) times that.
  const cores = vortices.reduce((sum, { vm, rm }) => sum + (1.757 * Math.sqrt(1.25) + 0.7) * vm / rm, 0);
  const vm = vortices.reduce((sum, vortex) => sum + vortex.vm, 0);
  const storm = 50 + mesoV + inflowSpeed + rfdSpeed; // the background is below 50 m/s
  const fastest = storm + 1.5 * vm;
  const edge = core ? (storm + 15) / (3 * core.rm) : 0;
  const winds = cores + edge + 1.757 * mesoV / mesoR + 2 * inflowSpeed / 5000 + 1.65 * rfdSpeed / 2000;
  const slope = core ? Math.hypot(...core.topOffset) / core.base : 0;
  const upward = slope * (cores + edge) + vm * (0.5 / 60 + 0.7 / 100 + 1.5 * 1.7 / 1000)
    + 0.03 + mesoV / 3000 + 1.5 * inflowSpeed / 1500 + 1.5 * rfdSpeed / 1000 + (vm > 0 ? storm * 1.5 * 100 / 15 / 1000 : 0);
  // The gusts reach 0.54 of the speed, and change by at most 0.0163 of it per meter.
  return { across: 1.54 * winds + 0.0163 * fastest, up: 1.54 * upward + 0.0163 * fastest, speed: 1.54 * fastest };
}

function largestChange(frame: WindFrame, from: Vec3, to: Vec3, steps: number): number {
  const before = new Float64Array(3);
  const after = new Float64Array(3);
  windAt(frame, from, before);
  let largest = 0;
  for (let i = 1; i <= steps; i++) {
    const at = (axisIndex: 0 | 1 | 2) => from[axisIndex] + (to[axisIndex] - from[axisIndex]) * i / steps;
    windAt(frame, [at(0), at(1), at(2)], after);
    let squared = 0;
    for (let j = 0; j < 3; j++) squared += ((after[j] ?? NaN) - (before[j] ?? NaN)) ** 2;
    if (!(squared <= largest)) largest = squared; // also takes NaN
    before.set(after);
  }
  return Math.sqrt(largest);
}

const seeds = [156, 517]; // short runs with tornadoes of 500 m; together they have every change of phase

/** A small vortex passes in a second, so between 0.1 s the wind may bend as much as in a small jump. In a wide tornado there are ten moments in each step. */
function* closer(states: Iterable<StormState>): Generator<{ state: StormState; first: boolean }, void> {
  let last: StormState | null = null;
  let fineBefore = false;
  for (const state of states) {
    const fine = (last?.tornado?.rm ?? 0) > 240;
    // Moments at another distance than those before begin a new row.
    if (last && fine !== fineBefore) yield { state: last, first: true };
    if (last && fine) for (let i = 1; i < 10; i++) yield { state: stateBetween(last, state, i / 10), first: false };
    yield { state, first: last === null };
    last = state;
    fineBefore = fine;
  }
}

describe('continuity', () => {
  const rope: TornadoState = { ...tornado, topOffset: [1200, 700], vm: 20, rm: 10 };
  const frames = Object.entries({
    'no tornado': { ...mature, tornado: null }, tornado: mature, 'a wide tornado': { ...mature, tornado: wide }, 'a rope': { ...mature, tornado: rope },
  } satisfies Record<string, StormState>).map(([name, state]) => ({ name, frame: windFrame(strongField, state) }));

  it.each(frames)('has no jumps across the storm with $name', ({ frame }) => {
    const limit = steepest(frame).across;
    const [x, y] = center;
    for (const z of [0, 10, 700, 5000]) {
      // Through the center, where all vortices are steepest, and past it.
      for (const aside of [0, 400]) {
        expect(largestChange(frame, [x - 10_000, y + aside, z], [x + 10_000, y + aside, z], 100_000)).toBeLessThan(0.2 * limit);
      }
      expect(largestChange(frame, [x - 7000, y - 7000, z], [x + 7000, y + 7000, z], 100_000)).toBeLessThan(0.2 * limit);
    }
  });

  it.each(frames)('has no jumps from the ground to 20 km with $name', ({ frame }) => {
    const { up, speed: fastest } = steepest(frame);
    for (const [x, y] of [[0, 0], [100, 0], [90, 40], [1200, 700], [-2000, -1500], [5000, 0]] as const) {
      const [east, north] = [center[0] + x, center[1] + y];
      // The logarithm of the friction is steepest at the ground: 1 / (0.05 ln 1001) per meter.
      expect(largestChange(frame, [east, north, 0], [east, north, 50], 50_000)).toBeLessThan(0.001 * (up + 2.9 * fastest));
      expect(largestChange(frame, [east, north, 50], [east, north, 20_000], 100_000)).toBeLessThan(0.2 * up);
      for (const z of [50, 1000, 1500, 700, 1700, 7000, 10_000, 15_000]) {
        expect(largestChange(frame, [east, north, z - 1e-6], [east, north, z + 1e-6], 2)).toBeLessThan(1e-4);
      }
    }
  });

  it('has no jumps in time during whole runs, for someone who moves with the storm', () => {
    const places = [0, 10, 300, 900].flatMap((z) => (
      [[0, 0], [30, 0], [0, 300], [-1500, 500], [5000, -3000]].map(([x = 0, y = 0]) => [x, y, z] as const)));
    const changes = new Set<string>();
    let largest = 0;
    let largestDeficit = 0;
    for (const seed of seeds) {
      const field = createWindField(strongDay, seed);
      // The last three steps, 4 values for each place: the wind, and the pressure in hPa.
      let [older, old, now] = [0, 0, 0].map(() => new Float64Array(places.length * 4)) as [Float64Array, Float64Array, Float64Array];
      let last: StormState | null = null;
      let steps = 0;
      for (const { state, first } of closer(play(strongDay, seed))) {
        if (first) steps = 0;
        const frame = windFrame(field, state);
        [older, old, now] = [old, now, older];
        for (const [i, [x, y, z]] of places.entries()) {
          const p: Vec3 = [state.pos[0] + x, state.pos[1] + y, z];
          const values = now.subarray(i * 4, i * 4 + 4);
          windAt(frame, p, values);
          values[3] = pressureDeficitAt(frame, p) / 100;
        }
        if (++steps > 2) {
          // Between smooth steps the changes are nearly equal. A jump would stand out by its full height.
          for (let i = 0; i < now.length; i++) {
            const bend = Math.abs((now[i] ?? NaN) - 2 * (old[i] ?? NaN) + (older[i] ?? NaN));
            if (i % 4 === 3) largestDeficit = Math.max(largestDeficit, bend);
            else largest = Math.max(largest, bend);
          }
        }
        if (last && last.phase !== state.phase) changes.add(`${last.phase} ${state.phase}`);
        last = state;
      }
    }
    expect(changes.size).toBe(7);
    expect(largest).toBeLessThan(0.3);
    expect(largestDeficit).toBeLessThan(0.3);
  }, 20_000);
});

/** Checks the center of every flow and places far away, below the ground and above the sounding. */
function expectFinite(frame: WindFrame): void {
  const { pos, rfdPos, tornado: core, vortices } = frame;
  const points = [pos, rfdPos, [0, 0], [1e7, -1e7], ...vortices.map(({ east, north }) => [east, north])];
  if (core) points.push([core.pos[0] + core.topOffset[0], core.pos[1] + core.topOffset[1]]);
  for (const [east = NaN, north = NaN] of points) {
    for (const z of [-5, 0, 1, 50, 700, 1700, 10_000, 1e6]) {
      const values = [...wind(frame, [east, north, z]), pressureDeficitAt(frame, [east, north, z])];
      if (!values.every(Number.isFinite)) expect.unreachable(`${values} at ${[east, north, z]}`);
    }
  }
}

describe('every place and moment', () => {
  it('has a finite wind and pressure, also at the center of every flow and after the end of the storm', () => {
    for (const seed of seeds) {
      const field = createWindField(strongDay, seed);
      let step = 0;
      for (const state of play(strongDay, seed)) if (step++ % 100 === 0 || state.phaseProgress === 1) expectFinite(windFrame(field, state));
    }
    for (const state of [empty, mature]) expectFinite(windFrame(strongField, { ...state, motion: [0, 0], time: 0, pos: [0, 0] }));
    expectFinite(windFrame(strongField, { ...mature, tornado: { ...wide, vm: 0, topOffset: [0, 0], base: 0 } }));
  });

  it('depends only on the sounding, the seed, the state and the place, not on earlier calls', () => {
    const places = Array.from({ length: 500 }, (_, i): Vec3 => [center[0] + 37 * i - 9000, center[1] + 9000 - 41 * i, 3 * i]);
    const state = { ...mature, tornado: wide };
    const expected = places.map((p) => wind(windFrame(strongField, state), p));
    // Another field for the same run, another storm in between, and the places in reverse order.
    const frame = windFrame(createWindField(strongDay, 1), state);
    const other = windFrame(createWindField(calmDay, 2), { ...empty, time: 7, cycle: 3 });
    const again = places.toReversed().map((p) => {
      wind(other, p);
      return wind(frame, p);
    });
    expect(again.toReversed()).toEqual(expected);
    const otherSeed = windFrame(createWindField(strongDay, 2), state);
    expect(places.map((p) => wind(otherSeed, p))).not.toEqual(expected);
  });
});
