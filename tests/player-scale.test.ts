import { describe, expect, it } from 'bun:test';
import { player as config } from '../src/config/player';
import { lifeOf } from '../src/game/storm-life';
import type { StormLife } from '../src/game/storm-life';
import { sunTimes } from '../src/game/clock';
import { catchPeak, dayRange, dayTicks, nearRange, nextTornado, placeTicks, shareOf, stormTicks, valueAt } from '../src/game/player/scale';
import type { Range } from '../src/game/player/scale';
import { place, startTime } from '../src/config/sky';
import { sunPosition, toJulianDay } from '../src/atmosphere/sun';
import { indicesOf } from './helpers/storm-day';

const life = lifeOf(indicesOf(1), 1);
const whole: Range = [0, life.end];
const quiet: StormLife = { ...life, tornadoes: [] };
const sun = sunTimes(startTime);

describe('time and place on a bar', () => {
  it('gives the same time back, on both bars and under the magnifier', () => {
    for (const range of [whole, nearRange(life, 1410), config.usefulDay, config.wholeDay]) {
      for (const share of [0, 0.25, 0.7, 1]) expect(shareOf(range, valueAt(range, share))).toBeCloseTo(share, 9);
      expect([valueAt(range, 0), valueAt(range, 1)]).toEqual([...range]);
    }
  });

  it('stays on the bar', () => {
    expect([shareOf([100, 200], 50), shareOf([100, 200], 900)]).toEqual([0, 1]);
    expect([valueAt([100, 200], -1), valueAt([100, 200], 3)]).toEqual([100, 200]);
  });

  it('shows the useful hours, and all of them on demand or when the time lies outside', () => {
    expect(dayRange(false, 20 * 60)).toEqual([720, 1290]);
    expect(dayRange(true, 20 * 60)).toEqual([0, 1439]);
    expect(dayRange(false, 6 * 60)).toEqual([0, 1439]);
  });
});

describe('magnifier', () => {
  it('shows the nearest tornado whole, and always the present time', () => {
    for (let now = 0; now <= life.end; now += 97) {
      const [from, to] = nearRange(life, now);
      expect(now).toBeGreaterThanOrEqual(from);
      expect(now).toBeLessThanOrEqual(to);
      const distances = life.tornadoes.map(({ strongest }) => Math.abs(strongest - now));
      const nearest = life.tornadoes[distances.indexOf(Math.min(...distances))];
      expect(from).toBeLessThanOrEqual(nearest?.start ?? NaN);
      expect(to).toBeGreaterThanOrEqual(nearest?.end ?? NaN);
    }
  });

  it('does not end at the present time while the storm plays', () => {
    const [, to] = nearRange(life, (life.tornadoes[0]?.end ?? NaN) + 400);
    expect(to - (life.tornadoes[0]?.end ?? NaN) - 400).toBeGreaterThan(60);
  });

  it('shows the time around the present one in a storm without a tornado', () => {
    expect(nearRange(quiet, 5000)).toEqual([4100, 5900]);
    expect(nearRange(quiet, 100)).toEqual([0, 1000]);
    expect(nearRange(quiet, life.end + 9000)).toEqual([life.end - 900, life.end]);
  });
});

describe('strongest moments', () => {
  const peaks = life.tornadoes.map(({ strongest }) => strongest);

  it('goes from one to the next and stops after the last', () => {
    expect(peaks).toHaveLength(5);
    let now = 0;
    const visited: number[] = [];
    for (let next = nextTornado(life, now); next !== null; next = nextTornado(life, now)) visited.push(now = next);
    expect(visited).toEqual(peaks);
    expect(nextTornado(quiet, 0)).toBeNull();
  });

  it('catches the pointer near one and leaves it alone elsewhere', () => {
    const [peak = NaN] = peaks;
    expect(catchPeak(life, peak + 40, 50)).toBe(peak);
    expect(catchPeak(life, peak + 60.4, 50)).toBe(peak + 60);
    expect(catchPeak(quiet, peak + 1, 50)).toBe(peak + 1);
  });
});

/** From where to where each tick reaches, px, from left to right. */
const spaces = (ticks: ReturnType<typeof placeTicks>) => ticks.map(({ x, text, side }) => {
  const width = text.length * 7.7 + 14;
  const left = side === 'first' ? x : side === 'last' ? x - width : x - width / 2;
  return [left, left + width] as const;
}).toSorted(([a], [b]) => a - b);
const keyTexts = (range: Range) => placeTicks(dayTicks(sun, range, 1034), range, 1034).filter(({ isKey }) => isKey).map(({ text }) => text);

describe('ticks', () => {
  it.each([1034, 358])('never lie over each other or outside of a bar of %i px', (width) => {
    const taken = life.tornadoes.map(({ start, end }): Range => [shareOf(whole, start) * width, shareOf(whole, end) * width]);
    for (const [ticks, range, used] of [
      [stormTicks(life, whole, width, false), whole, taken],
      [stormTicks(life, nearRange(life, 1410), width, true), nearRange(life, 1410), []],
      [dayTicks(sun, config.usefulDay, width), config.usefulDay, []],
      [dayTicks(sun, config.wholeDay, width), config.wholeDay, []],
    ] as const) {
      const placed = placeTicks(ticks, range, width, used);
      // On a phone the five tornadoes of this storm leave no room for an hour.
      if (width > 1000 || used.length === 0) expect(placed.length).toBeGreaterThan(1);
      const all = spaces(placed);
      for (const [i, [from, to]] of all.entries()) {
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeLessThanOrEqual(width);
        if (i > 0) expect(from).toBeGreaterThanOrEqual(all[i - 1]?.[1] ?? NaN);
        for (const [a, b] of used) expect(from >= b || to <= a).toBe(true);
      }
    }
  });

  it('mark the sunset at its calculated time, and the sunrise when it is on the bar', () => {
    expect(keyTexts(config.usefulDay)).toEqual(['Sunset 20:43']);
    expect(keyTexts(config.wholeDay)).toEqual(['Sunset 20:43', 'Sunrise 06:19']);
  });

  it('have the sun on the horizon at its times, on any date', () => {
    for (const date of [{ year: 2016, month: 12, day: 21 }, { year: 2016, month: 6, day: 21 }, startTime]) {
      const { rise, set } = sunTimes(date);
      const elevation = (minute: number) => sunPosition(toJulianDay({ ...date, hour: minute / 60 }), place).apparentElevation * 180 / Math.PI;
      for (const minute of [rise, set]) expect(Math.abs(elevation(minute))).toBeLessThan(0.02);
      expect([elevation(rise + 5) > 0, elevation(rise - 5) < 0, elevation(set - 5) > 0, elevation(set + 5) < 0]).toEqual([true, true, true, true]);
    }
  });

  it('name the strongest moment under the magnifier', () => {
    const range = nearRange(life, 1410);
    expect(placeTicks(stormTicks(life, range, 1034, true), range, 1034).map(({ text }) => text)).toEqual(expect.arrayContaining(['strongest', 'tornado begins', 'ends']));
  });
});
