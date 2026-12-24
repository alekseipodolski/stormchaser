import { describe, expect, it } from 'vitest';
import { generateSounding } from '../src/atmosphere/hodograph';
import { hodographs } from '../src/config/day';
import { precipitationMap } from '../src/config/precipitation';
import { stateBetween } from '../src/storm/moment';
import type { MapPair, StormRun } from '../src/storm/moment';
import { createPhases } from '../src/storm/phases';
import { Playback, stepsPerPair } from '../src/storm/playback';
import type { StormAnswer } from '../src/storm/playback';
import { packedLevels, packMaps } from '../src/storm/precipitation';
import { createStorm } from '../src/storm/storm';
import type { StormSim, StormState } from '../src/storm/types';
import { createWindField } from '../src/storm/wind';

const day = { qv0: 0.014, hodograph: hodographs.strong };
const sounding = generateSounding(day);
const start = { seed: 3, day };

function createPlayback() {
  const answers: StormAnswer[] = [];
  return { answers, playback: new Playback((answer) => answers.push(answer)) };
}

const never = () => false;
const always = () => true;

function sorted(answers: readonly StormAnswer[]) {
  const runs: StormRun[] = [];
  const maps: MapPair[] = [];
  const states = new Map<number, StormState>();
  for (const answer of answers) {
    if ('run' in answer) runs.push(answer.run);
    else if ('maps' in answer) maps.push(answer.maps);
    else for (const [i, state] of answer.states.entries()) states.set(answer.first + i, state);
  }
  return { runs, maps, states };
}

function stormAt(step: number): StormSim {
  const storm = createStorm(sounding, start.seed);
  for (let i = 0; i < step; i++) storm.step(0.1);
  return storm;
}

function pack(storm: StormSim): Uint16Array {
  const { before, after } = storm.precipitation();
  return packMaps(before, after);
}

describe('the playback in the thread of the storm', () => {
  it('gives the states and maps of createStorm, one answer after another', () => {
    const { answers, playback } = createPlayback();
    playback.ask({ jump: 1, from: 5990, until: 6010, start });
    expect(playback.run(never)).toBe(true);
    const { runs, maps, states } = sorted(answers);
    const storm = stormAt(5990);
    expect(runs).toEqual([{ seed: 3, indices: storm.indices, wind: createWindField(sounding, 3) }]);
    expect(maps.map(({ minute }) => minute)).toEqual([9, 10]);
    expect(maps[0]?.data).toEqual(pack(storm));
    expect([...states.keys()]).toEqual(Array.from({ length: 21 }, (_, i) => 5990 + i));
    for (const [step, state] of states) {
      expect(state).toEqual(storm.state());
      if (step === stepsPerPair * 10) expect(maps[1]?.data).toEqual(pack(storm));
      storm.step(0.1);
    }
    // The run comes before its maps, and maps before the states of their minute.
    expect(answers.map((answer) => 'run' in answer ? 'run' : 'maps' in answer ? 'maps' : answer.first))
      .toEqual(['run', 'maps', 5990, 'maps', 6000]);
  });

  it('gives the same after going back, and does not send the run again', () => {
    const { answers, playback } = createPlayback();
    playback.ask({ jump: 1, from: 900, until: 910, start });
    playback.run(never);
    playback.ask({ jump: 2, from: 9000, until: 9000 });
    playback.run(never);
    const first = sorted(answers);
    answers.length = 0;
    playback.ask({ jump: 3, from: 900, until: 910 });
    playback.run(never);
    const again = sorted(answers);
    expect(answers.every(({ jump }) => jump === 3)).toBe(true);
    expect(again.runs).toEqual([]);
    expect(again.maps[0]).toEqual(first.maps[0]);
    for (const [step, state] of again.states) expect(state).toEqual(first.states.get(step));
  });

  it('gives up a jump as soon as there is another one', () => {
    const { answers, playback } = createPlayback();
    playback.ask({ jump: 1, from: 30_000, until: 30_010, start });
    expect(playback.run(always)).toBe(false);
    playback.ask({ jump: 2, from: 40, until: 41 });
    while (!playback.run(always)) { /* one slice after another */ }
    expect(answers.filter((answer) => !('run' in answer)).map(({ jump }) => jump)).toEqual([2, 2, 2]);
    expect([...sorted(answers).states.keys()]).toEqual([40, 41]);
  });

  it('goes on without gaps when it is asked for more', () => {
    const { answers, playback } = createPlayback();
    playback.ask({ jump: 1, from: 0, until: 5, start });
    playback.run(never);
    playback.ask({ jump: 1, from: 3, until: 9 });
    playback.run(never);
    expect([...sorted(answers).states.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(sorted(answers).maps).toHaveLength(1);
  });

  it('takes a sounding as well as a generated day', () => {
    const { answers, playback } = createPlayback();
    playback.ask({ jump: 1, from: 0, until: 0, start: { seed: 3, day: sounding } });
    playback.run(never);
    expect(sorted(answers).runs[0]?.wind).toEqual(createWindField(sounding, 3));
  });
});

it('packs two maps with an empty level on top and nothing at the edges', () => {
  const storm = stormAt(9000);
  const { before, after } = storm.precipitation();
  const { cells, levels } = precipitationMap;
  const packed = new Float16Array(packMaps(before, after).buffer);
  expect(packed.length).toBe(cells * cells * packedLevels * 4);
  let largest = 0;
  for (let i = 0; i < packed.length; i++) {
    const cell = i >> 2;
    const expected = cell < cells * cells * levels ? [before.rain, before.hail, after.rain, after.hail][i % 4]?.[cell] ?? NaN : 0;
    largest = Math.max(largest, Math.abs((packed[i] ?? NaN) - expected) / Math.max(expected, 1e-3));
    const [column, row] = [cell % cells, Math.floor(cell / cells) % cells];
    if (Math.min(column, row, cells - 1 - column, cells - 1 - row) === 0 && packed[i] !== 0) throw new Error('The edge is not empty.');
  }
  expect(largest).toBeLessThan(2 ** -11); // half of the last bit
});

describe('the state between two steps', () => {
  const storm = createPhases(createStorm(sounding, 3).indices, 3);
  /** All pairs of steps of a run in which something changes at once, and one ordinary pair. */
  const pairs: { last: StormState; next: StormState }[] = [];
  let last = storm.state();
  for (let i = 0; i < 100_000; i++) {
    storm.step(0.1);
    const next = storm.state();
    if (i === 100 || next.phase !== last.phase) pairs.push({ last, next });
    last = next;
  }

  it('has seen the birth and the end of a tornado and a new cycle', () => {
    expect(pairs.some((pair) => !pair.last.tornado && pair.next.tornado)).toBe(true);
    expect(pairs.some((pair) => pair.last.tornado && !pair.next.tornado)).toBe(true);
    expect(pairs.some((pair) => pair.last.cycle !== pair.next.cycle)).toBe(true);
  });

  it('is the state itself at a step', () => {
    for (const { last: a, next: b } of pairs) {
      expect(stateBetween(a, b, 0)).toBe(a);
      expect(stateBetween(a, b, 1)).toBe(b);
    }
  });

  it('keeps the phase, its progress, the cycle and the absence of a tornado until the next step', () => {
    for (const { last: a, next: b } of pairs.slice(1)) {
      const between = stateBetween(a, b, 0.75);
      expect([between.phase, between.phaseProgress, between.cycle]).toEqual([a.phase, a.phaseProgress, a.cycle]);
      expect(between.tornado === null).toBe(a.tornado === null);
    }
  });

  it('moves the storm on through every change, with the tornado under it', () => {
    for (const { last: a, next: b } of pairs) {
      const { time, pos, tornado } = stateBetween(a, b, 0.75);
      expect(time).toBeCloseTo(a.time + 0.075, 9);
      expect(pos[0]).toBeCloseTo(a.pos[0] + 0.75 * (b.pos[0] - a.pos[0]), 9);
      if (tornado) expect(tornado.pos).toEqual(pos);
    }
  });
});
