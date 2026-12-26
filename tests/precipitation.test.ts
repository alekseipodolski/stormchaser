import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { interpolate } from '../src/atmosphere/numeric';
import { parseSounding } from '../src/atmosphere/raob';
import type { Sounding } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { precipitationMap } from '../src/config/precipitation';
import { advanceMap, createPrecipitationField, finishMap, mapParts, readMap, startMap } from '../src/storm/precipitation';
import type { PrecipitationField, PrecipitationMap } from '../src/storm/precipitation';
import { reflectivity } from '../src/storm/reflectivity';
import type { StormState } from '../src/storm/types';
import { createWindField } from '../src/storm/wind';
import { readRaobFiles } from './helpers/raob-files.mjs';
import { expectShare } from './helpers/soundings';

function fieldOf(sounding: Sounding, seed = 1): PrecipitationField {
  return createPrecipitationField(sounding, dayIndices(sounding), createWindField(sounding, seed), seed);
}

function stateOf({ motion }: PrecipitationField, change: Partial<StormState> = {}): StormState {
  return {
    time: 3000, phase: 'tornado', phaseProgress: 0.5, cycle: 0, pos: [30_000, 20_000], motion, mesoV: 25, mesoR: 2500, rfd: 1,
    tornado: null, ...change,
  };
}

function mapOf(field: PrecipitationField, change: Partial<StormState> = {}): PrecipitationMap {
  return finishMap(startMap(field, stateOf(field, change)));
}

const days = Object.entries(hodographs).map(([name, hodograph]) => {
  const sounding = generateSounding({ qv0: 0.014, hodograph });
  const field = fieldOf(sounding);
  return { name, sounding, field, without: mapOf(field, { rfd: 0 }), withHook: mapOf(field) };
});

const height = 500; // m, near the ground
const degree = Math.PI / 180;

function rainAt({ rain }: PrecipitationMap, x: number, y: number): number {
  return readMap(rain, [x, y, height]);
}

function echoAt({ rain, hail }: PrecipitationMap, x: number, y: number, z = height): number {
  return reflectivity(readMap(rain, [x, y, z]), readMap(hail, [x, y, z]));
}

/** Strongest echo from 2 to 7 km in a direction counterclockwise from the east. */
function strongest(map: PrecipitationMap, bearing: number): number {
  let most = -Infinity;
  for (let r = 2000; r <= 7000; r += 100) most = Math.max(most, echoAt(map, r * Math.cos(bearing * degree), r * Math.sin(bearing * degree)));
  return most;
}

/** Places on a square grid around the mesocyclone. */
function* places(reach: number, step: number): Generator<[number, number], void> {
  for (let x = -reach; x <= reach; x += step) for (let y = -reach; y <= reach; y += step) yield [x, y];
}

const peakRain = (map: PrecipitationMap) => Math.max(...map.rain.subarray(0, precipitationMap.cells ** 2));

// The limits of the next three blocks were chosen before the values in the config were tuned.
describe.each(days)('the forward flank on the $name day', ({ sounding, field, without }) => {
  let total = 0;
  let [meanX, meanY, xx, xy, yy] = [0, 0, 0, 0, 0];
  for (const [x, y] of places(50_000, 500)) {
    const rain = rainAt(without, x, y);
    total += rain;
    meanX += rain * x;
    meanY += rain * y;
    xx += rain * x * x;
    xy += rain * x * y;
    yy += rain * y * y;
  }
  meanX /= total;
  meanY /= total;
  xx = xx / total - meanX ** 2;
  xy = xy / total - meanX * meanY;
  yy = yy / total - meanY ** 2;
  // Relative to the storm, from 4 to 10 km: there the particles spend most of their time.
  let [windU, windV] = [0, 0];
  for (let z = 4000; z <= 10_000; z += 100) {
    windU += (interpolate(z, sounding.z, sounding.u) - field.motion[0]) / 61;
    windV += (interpolate(z, sounding.z, sounding.v) - field.motion[1]) / 61;
  }

  it('is elongated within 25° of the wind aloft relative to the storm', () => {
    const axis = 0.5 * Math.atan2(2 * xy, xx - yy);
    const off = Math.abs(Math.sin(axis - Math.atan2(windV, windU))); // an axis has two opposite directions
    const spread = Math.hypot((xx - yy) / 2, xy);
    const elongation = Math.sqrt(((xx + yy) / 2 + spread) / ((xx + yy) / 2 - spread));
    expect(Math.asin(off) / degree).toBeLessThan(25);
    expect(elongation).toBeGreaterThan(1.3);
  });

  it('lies downwind of the mesocyclone', () => {
    expect((meanX * windU + meanY * windV) / Math.hypot(windU, windV)).toBeGreaterThan(5000);
  });
});

describe.each(days)('the updraft on the $name day', ({ field: { inflow: [ax, ay] }, without, withHook }) => {
  it.each([['without', without], ['with', withHook]])('has at most a tenth of the peak rain on the inflow side, %s a hook', (_, map) => {
    let most = 0;
    for (const [x, y] of places(2500, 100)) {
      if (Math.hypot(x, y) <= 2500 && x * ax + y * ay >= 0) most = Math.max(most, rainAt(map, x, y));
    }
    expect(most / peakRain(map)).toBeLessThan(0.1);
  });
});

describe.each(days)('the hook on the $name day', ({ field: { inflow: [ax, ay] }, without, withHook }) => {
  it('is an echo of at least 35 dBZ on every side from west to south', () => {
    for (let bearing = 180; bearing <= 270; bearing += 15) expect(strongest(withHook, bearing)).toBeGreaterThan(35);
  });

  it('is at least 15 dB weaker from southwest to south without the RFD', () => {
    for (let bearing = 225; bearing <= 270; bearing += 15) {
      expect(strongest(without, bearing)).toBeLessThan(strongest(withHook, bearing) - 15);
    }
  });

  it('is open toward the inflow, with a weak echo inside', () => {
    const hook = strongest(withHook, 270);
    expect(echoAt(withHook, 0, 0)).toBeLessThan(hook - 15);
    for (let r = 0; r <= 10_000; r += 250) expect(echoAt(withHook, r * ax, r * ay)).toBeLessThan(hook - 15);
  });
});

describe('the reach of the hook', () => {
  it.each(days)('grows with the speed of the mesocyclone, from southwest at least, on the $name day', ({ field }) => {
    const reach = [20, 25, 30].map((mesoV) => {
      const map = mapOf(field, { mesoV });
      let bearing = 180;
      while (bearing < 360 && strongest(map, bearing) >= 35) bearing += 5;
      return bearing;
    });
    expect(reach[0]).toBeGreaterThan(225);
    expect(reach).toEqual(reach.toSorted((a, b) => a - b));
    expect(reach[2]).toBeGreaterThan(270);
  });
});

describe('the map', () => {
  const strong = days[2] ?? days[0];
  if (!strong) throw new Error('There are no days.');
  const { sounding, field, withHook } = strong;

  it('has a peak rain that is plausible for a supercell and hail of a few centimeters', () => {
    for (const { without, withHook: map } of days) {
      for (const one of [without, map]) {
        expect(peakRain(one)).toBeGreaterThan(50);
        expect(peakRain(one)).toBeLessThan(150);
        expect(Math.max(...one.hail.subarray(0, precipitationMap.cells ** 2))).toBeGreaterThan(20);
      }
    }
  });

  it('depends on the state only through the mesocyclone, the RFD, the motion and the cycle', () => {
    expect(mapOf(field, { time: 77, pos: [1, 2], phase: 'rope', phaseProgress: 0.1, tornado: { pos: [1, 2], topOffset: [0, 0], vm: 60, rm: 300, base: 700 } }))
      .toEqual(withHook);
  });

  it('is the same when it is computed part by part, also with another map in between', () => {
    const job = startMap(field, stateOf(field));
    const other = startMap(field, stateOf(field, { rfd: 0.3 }));
    let parts = 0;
    for (let done = false; !done; parts++) {
      done = advanceMap(job);
      advanceMap(other);
    }
    expect(parts).toBe(mapParts);
    expect(mapParts).toBeLessThanOrEqual(precipitationMap.interval * 10); // one part per step has to be enough
    expect(finishMap(job)).toEqual(withHook);
  });

  it('is the same for the same seed and differs a little for another one', () => {
    expect(mapOf(fieldOf(sounding))).toEqual(withHook);
    const other = mapOf(fieldOf(sounding, 2));
    let difference = 0;
    let total = 0;
    for (const [i, rain] of withHook.rain.subarray(0, precipitationMap.cells ** 2).entries()) {
      difference += Math.abs(rain - (other.rain[i] ?? NaN));
      total += rain;
    }
    expect(difference).toBeGreaterThan(0);
    expect(difference / total).toBeLessThan(0.1);
  });

  it('grows and fades with the mesocyclone, and is empty without one', () => {
    const maps = [0, 2, 5, 8, 10].map((mesoV) => mapOf(field, { mesoV, rfd: 0 }));
    for (const peaks of [maps.map(peakRain), maps.map(({ hail }) => Math.max(...hail.subarray(0, precipitationMap.cells ** 2)))]) {
      expect(peaks[0]).toBe(0);
      expect(peaks).toEqual(peaks.toSorted((a, b) => a - b));
      expect(new Set(peaks).size).toBe(5);
    }
  });

  it('has nearly the same flank with and without a hook', () => {
    for (const { without, withHook: map } of days) expectShare(rainAt(map, 12_000, 18_000), rainAt(without, 12_000, 18_000), 0.1);
  });

  it('is continuous: 10 m farther the rain is nearly the same, and at the edges and the top it is 0', () => {
    const { rain, hail } = withHook;
    let largestRain = 0;
    let largestHail = 0;
    for (const [dx, dy, dz] of [[10, 0, 0], [0, 10, 0], [0, 0, 10]] as const) {
      for (let i = -3000; i < 6500; i++) {
        const p = [2000 + i * 10 * dx / 10, 6000 + i * 10 * dy / 10, 1000 + (dz ? i * 2 : 0)] as const;
        const next = [p[0] + dx, p[1] + dy, p[2] + dz] as const;
        largestRain = Math.max(largestRain, Math.abs(readMap(rain, next) - readMap(rain, p)));
        largestHail = Math.max(largestHail, Math.abs(readMap(hail, next) - readMap(hail, p)));
      }
    }
    expect(largestRain).toBeLessThan(1); // mm/h
    expect(largestHail).toBeLessThan(0.5); // mm
    const { west, south, spacing, cells, levels, levelSpacing } = precipitationMap;
    const [east, north] = [west + (cells - 1) * spacing, south + (cells - 1) * spacing];
    for (let along = 0; along < cells * spacing; along += 500) {
      for (const [x, y] of [[west, south + along], [east, south + along], [west + along, south], [west + along, north]] as const) {
        expect(rainAt(withHook, x, y)).toBe(0);
      }
    }
    for (const [x, y] of places(20_000, 1000)) expect(readMap(rain, [x, y, levels * levelSpacing])).toBe(0);
  });

  it('has only finite values for real soundings, without wind, and far away', () => {
    const calm: Sounding = { ...sounding, u: sounding.u.map(() => 0), v: sounding.v.map(() => 0) };
    const files = readRaobFiles();
    const real = ['KDDC_2012-04-15_00', 'KDDC_2014-05-15_00', 'KTOP_2015-05-15_00'].map((name) => parseSounding(files[name] ?? ''));
    for (const one of [calm, ...real]) {
      const map = mapOf(fieldOf(one));
      expect(peakRain(map)).toBeGreaterThan(20);
      expect([...map.rain, ...map.hail].every((value) => value >= 0 && value < 1000)).toBe(true);
    }
    for (const p of [[1e7, 0, 0], [0, -1e7, 0], [0, 0, 1e6], [30_000, 40_000, -5]] as const) {
      expect(readMap(withHook.rain, p)).toBeGreaterThanOrEqual(0);
    }
    expect(rainAt(withHook, 0, 1e6)).toBe(0);
  });
});

describe('reflectivity', () => {
  it('follows Z = 300 R^1.4 for rain up to 53 dBZ', () => {
    expect(reflectivity(1, 0)).toBeCloseTo(24.77, 2);
    expect(reflectivity(10, 0)).toBeCloseTo(38.77, 2);
    expect(reflectivity(103.8, 0)).toBeCloseTo(53, 1);
    expect(reflectivity(500, 0)).toBeCloseTo(53, 9);
  });

  it('is -32 dBZ without precipitation', () => {
    expect(reflectivity(0, 0)).toBe(-32);
  });

  // Carlin and Ryzhkov (2013) computed 56 dBZ for melting hail of 24 mm at the ground.
  it('grows with the hail up to a limit', () => {
    expect(Math.abs(reflectivity(0, 24) - 56)).toBeLessThan(5);
    const sizes = [0, 1, 5, 10, 20, 40].map((hail) => reflectivity(30, hail));
    expect(sizes).toEqual(sizes.toSorted((a, b) => a - b));
    expect(reflectivity(0, 200)).toBeCloseTo(70, 9);
  });
});
