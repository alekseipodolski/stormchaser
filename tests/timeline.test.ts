import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { hodographs } from '../src/config/day';
import { viewer as config } from '../src/config/viewer';
import {
  buildTimeline, formatTime, interestingStep, nextStart, nextTornadoSeed, previousStart, stepLength,
} from '../src/storm/timeline';
import { createPhases } from '../src/storm/phases';
import type { StormState } from '../src/storm/types';

const day = dayIndices(generateSounding({ qv0: 0.014, hodograph: hodographs.strong }));
const dry = { ...day, lfc: null, el: null, cape: 0, cin: 0 };

/** The states of a storm at some steps, in the given order. */
function statesAt(seed: number, steps: readonly number[]): StormState[] {
  return steps.map((step) => {
    const storm = createPhases(day, seed);
    for (let i = 0; i < step; i++) storm.step(stepLength);
    return storm.state();
  });
}

describe('timeline', () => {
  const seeds = Array.from({ length: 30 }, (_, seed) => seed);

  it('agrees with the storm at the borders of the phases', () => {
    for (const seed of seeds.slice(0, 5)) {
      for (const { phase, start, end } of buildTimeline(day, seed).phases) {
        const [first, last] = statesAt(seed, [start, end - 10]);
        expect([first?.phase, last?.phase]).toEqual([phase, phase]);
      }
    }
  });

  it('covers the run with phases without gaps', () => {
    for (const seed of seeds) {
      const { phases, end } = buildTimeline(day, seed);
      expect(phases[0]).toMatchObject({ phase: 'tower', start: 0 });
      expect(phases.at(-1)).toMatchObject({ phase: 'decay', end });
      for (const [i, { start }] of phases.entries()) if (i > 0) expect(start).toBe(phases[i - 1]?.end);
    }
  });

  it('finds every tornado, its strongest moment and its path', () => {
    let found = 0;
    for (const seed of seeds) {
      const { phases, tornadoes, track } = buildTimeline(day, seed);
      expect(tornadoes.map(({ start }) => start)).toEqual(phases.filter(({ phase }) => phase === 'tornado').map(({ start }) => start));
      expect(tornadoes.map(({ end }) => end)).toEqual(phases.filter(({ phase }) => phase === 'rope').map(({ end }) => end));
      for (const { start, end, strongest, vm, length } of tornadoes) {
        found++;
        expect(statesAt(seed, [strongest])[0]?.tornado?.vm).toBe(vm);
        expect(length).toBeCloseTo((end - start) * stepLength * Math.hypot(...day.motion), 0); // the last second is partly in `decay`, which may move the storm aside
        const steps = track.filter(({ tornado }) => tornado).map(({ step }) => step);
        expect(steps).toContain(start);
        expect(steps).not.toContain(end);
      }
    }
    expect(found).toBeGreaterThan(5);
  });

  it('has no mesocyclone on a day without an LFC', () => {
    expect(buildTimeline(dry, 1)).toMatchObject({ cycles: 0, tornadoes: [], cutOff: false });
  });

  it('opens at the strongest moment of a tornado, or else at the end of the first RFD phase', () => {
    for (const seed of seeds) {
      const timeline = buildTimeline(day, seed);
      const [state] = statesAt(seed, [interestingStep(timeline)]);
      if (timeline.tornadoes.length > 0) expect(state?.phase).toBe('tornado');
      else expect(state?.phase).toBe('decay');
    }
  });

  it('finds the next and the previous event', () => {
    const spans = [{ start: 10 }, { start: 20 }];
    expect([0, 10, 20].map((step) => nextStart(spans, step))).toEqual([10, 20, null]);
    expect([10, 15, 25].map((step) => previousStart(spans, step))).toEqual([null, 10, 20]);
  });
});

describe('next seed with a tornado', () => {
  it('skips exactly the seeds without one', () => {
    const next = nextTornadoSeed(() => day, 100) ?? NaN;
    expect(buildTimeline(day, next).tornadoes).not.toEqual([]);
    for (let seed = 101; seed < next; seed++) expect(buildTimeline(day, seed).tornadoes).toEqual([]);
  });

  it('gives up on a day without an LFC', () => {
    expect(nextTornadoSeed(() => dry, 1)).toBeNull();
  });

  it('goes on from 0 after the last seed', () => {
    expect(nextTornadoSeed(() => day, 2 ** 32 - 1)).toBeLessThan(config.seedsToSearch);
  });
});

it('writes the time as hours, minutes and seconds', () => {
  expect([0, 599, 36_619].map(formatTime)).toEqual(['0:00:00', '0:00:59', '1:01:01']);
});
