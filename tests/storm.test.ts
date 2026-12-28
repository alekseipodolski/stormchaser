import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { Vec3 } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { createPhases } from '../src/storm/phases';
import { createStorm } from '../src/storm/storm';
import type { StormSim } from '../src/storm/types';
import { createWindField, pressureDeficitAt, windAt, windFrame } from '../src/storm/wind';

const day = generateSounding({ qv0: 0.014, hodograph: hodographs.strong });

function steps(storm: StormSim, count: number): void {
  for (let i = 0; i < count; i++) storm.step(0.1);
}

/** Places around the mesocyclone, relative to the ground. */
function around({ pos: [east, north] }: { pos: readonly [number, number] }): Vec3[] {
  return ([[4000, 8000, 0], [6000, 9000, 1500], [-5000, -1000, 200], [-1000, -4000, 10], [13_000, 20_000, 3000], [500, 0, 0]] as const)
    .map(([x, y, z]) => [east + x, north + y, z]);
}

const ask = (storm: StormSim) => around(storm.state()).map((p) => storm.precipAt(p));

/** Mean rain near the ground over 40 by 40 km, mm/h. */
function meanRain(storm: StormSim): number {
  const [east, north] = storm.state().pos;
  let sum = 0;
  for (let x = -15; x < 25; x += 2) for (let y = -10; y < 30; y += 2) sum += storm.precipAt([east + x * 1000, north + y * 1000, 100]).rain;
  return sum / 400;
}

describe('the storm', () => {
  it('joins the phases and the wind', () => {
    const storm = createStorm(day, 5);
    const phases = createPhases(dayIndices(day), 5);
    const field = createWindField(day, 5);
    expect(storm.indices).toEqual(dayIndices(day));
    for (let minute = 0; minute < 30; minute++) {
      const state = phases.state();
      expect(storm.state()).toEqual(state);
      const frame = windFrame(field, state);
      for (const p of around(state)) {
        const [expected, actual] = [new Float64Array(3), new Float64Array(3)];
        windAt(frame, p, expected);
        storm.windAt(p, actual);
        expect(actual).toEqual(expected);
        expect(storm.pressureDeficitAt(p)).toBe(pressureDeficitAt(frame, p));
      }
      steps(storm, 600);
      for (let i = 0; i < 600; i++) phases.step(0.1);
    }
  });

  it('gives the same precipitation after a jump as after playing up to the same time', () => {
    const played = createStorm(day, 3);
    const seldom = createStorm(day, 3);
    for (let i = 0; i < 3_000; i++) {
      played.step(0.1);
      if (i % 7 === 0) ask(played);
      seldom.step(0.1);
      if (i % 877 === 0) ask(seldom);
    }
    const jumped = createStorm(day, 3);
    steps(jumped, 3_000);
    const expected = ask(jumped);
    expect(expected[0]?.rain).toBeGreaterThan(10);
    for (const storm of [played, seldom]) expect(ask(storm)).toEqual(expected);
    for (const storm of [played, jumped]) steps(storm, 317);
    expect(ask(played)).toEqual(ask(jumped));
  });

  it('gives the same precipitation after a jump also while the hook grows', () => {
    const played = createStorm(day, 3);
    const jumped = createStorm(day, 3);
    while (played.state().rfd < 0.3) for (const storm of [played, jumped]) storm.step(0.1);
    for (let i = 0; i < 1_300; i++) { // past two maps
      played.step(0.1);
      ask(played);
      jumped.step(0.1);
    }
    expect(played.state().rfd).toBeGreaterThan(0.5);
    const expected = ask(jumped);
    expect(expected[2]?.rain).toBeGreaterThan(1); // in the hook
    expect(ask(played)).toEqual(expected);
  });

  it('has no jumps in time at a place that moves with the storm or stands still', () => {
    const storm = createStorm(day, 3);
    steps(storm, 5_900);
    const [east, north] = storm.state().pos;
    const still: Vec3 = [east + 4000, north + 8000, 100];
    const core = () => storm.precipAt([storm.state().pos[0] + 4000, storm.state().pos[1] + 8000, 100]).rain;
    let before = [core(), storm.precipAt(still).rain, storm.precipAt(still).hail];
    let largest = 0;
    for (let i = 0; i < 1_000; i++) {
      storm.step(0.1);
      const now = [core(), storm.precipAt(still).rain, storm.precipAt(still).hail];
      for (const [j, value] of now.entries()) largest = Math.max(largest, Math.abs(value - (before[j] ?? NaN)));
      before = now;
    }
    expect(largest).toBeGreaterThan(0);
    expect(largest).toBeLessThan(0.5); // mm/h and mm in 0.1 s
  });

  it('has growing rain in the tower and none before it and after the end', () => {
    const storm = createStorm(day, 1);
    expect(meanRain(storm)).toBe(0);
    const rain: number[] = [];
    while (storm.state().phase === 'tower') {
      steps(storm, 600);
      rain.push(meanRain(storm));
    }
    expect(rain).toEqual(rain.toSorted((a, b) => a - b));
    expect(rain.at(-1)).toBeGreaterThan(3);
    while (storm.state().phaseProgress < 1) steps(storm, 600);
    steps(storm, 1200);
    expect(ask(storm).every(({ rain: mm, hail }) => mm === 0 && hail === 0)).toBe(true);
  });

  it('has no precipitation on a day without a level of free convection', () => {
    const storm = createStorm(generateSounding({ qv0: 0.007, hodograph: hodographs.extreme }), 1);
    expect(storm.indices.lfc).toBeNull();
    for (let i = 0; i < 20; i++) {
      steps(storm, 600);
      expect(ask(storm).every(({ rain, hail }) => rain === 0 && hail === 0)).toBe(true);
    }
  });
});
