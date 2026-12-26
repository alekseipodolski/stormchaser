import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { hodographs } from '../src/config/day';
import { drawnRadius, funnelDepthAt } from '../src/storm/funnel';
import type { FunnelFrame } from '../src/storm/funnel';
import { createPhases } from '../src/storm/phases';
import type { StormState } from '../src/storm/types';
import { axisAt } from '../src/storm/wind';
import { beside, frameOf, runOf } from './helpers/funnel';

/** The height of the lowest point of the axis inside the funnel, m, and whether all of it from there up to the base is. */
const hanging = (frame: FunnelFrame) => {
  const { base } = frame;
  let tip = base;
  let whole = true;
  for (let z = base - 1; z >= 0; z -= 5) {
    if (funnelDepthAt(frame, beside(frame, 0, z)) > 0) {
      if (z < tip - 6) whole = false;
      tip = z;
    }
  }
  return { tip, whole };
};

// The limits were set on 2026-12-25 before the first run.
describe('a rope', () => {
  const ropes = (['moderate', 'strong', 'extreme'] as const).flatMap((day) => Array.from({ length: 25 }, (_, seed) => {
    const phases = createPhases(dayIndices(generateSounding({ qv0: 0.014, hodograph: hodographs[day] })), seed);
    const states: StormState[] = [];
    let last = phases.state();
    while (last.phase !== 'rope' && last.time < 7200) {
      phases.step(0.1);
      last = phases.state();
    }
    for (let step = 0; last.phase === 'rope'; step++) {
      if (step % 10 === 0) states.push(last);
      phases.step(0.1);
      last = phases.state();
    }
    return { name: `${day}, seed ${seed}`, day, seed, states };
  })).filter(({ states }) => states.length > 0).map((rope) => ({ ...rope, run: runOf(rope.day, 0.014, rope.seed) }));

  it('stays on the ground while it gets thin if it was there, in one piece, and dissolves from the ground up', () => {
    expect(ropes.length).toBeGreaterThan(20);
    let grounded = 0;
    for (const { name, run, states } of ropes) {
      let [first, before] = [0, 0];
      let wasDown = false;
      for (const state of states) {
        const frame = frameOf(run, state);
        const where = `${name}, ${(state.phaseProgress * 100).toFixed(0)}%`;
        if (!frame) {
          expect(state.phaseProgress, where).toBeGreaterThan(0.7);
          continue;
        }
        const { tip, whole } = hanging(frame);
        const length = frame.base - tip;
        if (!first) {
          first = length;
          wasDown = tip < 5; // the step of `hanging`
          if (wasDown) grounded++;
        }
        expect(whole, where).toBe(true);
        expect(tip, where).toBeGreaterThanOrEqual(before - 5);
        before = tip;
        // One that never reached the ground gets shorter with its wind.
        if (state.phaseProgress < 0.7) expect(length, where).toBeGreaterThan((wasDown ? 0.9 : 0.5) * first - 5);
        if (state.phaseProgress > 0.5 && state.phaseProgress < 0.7) {
          const width = 2 * drawnRadius(frame.base - length / 2, frame);
          expect(width, where).toBeLessThan(100);
          if (length > 300) expect(width, where).toBeLessThan(length / 5);
        }
      }
    }
    expect(grounded).toBeGreaterThan(20);
  });

  it('has its top in the collar, and its foot where the wind at the ground turns', () => {
    for (const { name, run, states } of ropes) {
      for (const state of states) {
        const frame = frameOf(run, state);
        if (!frame) continue;
        const { collar, foot, base, top, bend } = frame;
        const end = [foot[0] + axisAt(base, base, top[0], bend[0]) - collar.x, foot[1] + axisAt(base, base, top[1], bend[1]) - collar.y];
        expect(Math.hypot(...end), name).toBeLessThan(0.1 * collar.radius);
        expect(axisAt(0, base, top[0], bend[0])).toBe(0);
        expect(foot).toEqual([0, 0]);
      }
    }
  });
});
