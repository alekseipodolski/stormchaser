import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { DayIndices } from '../src/atmosphere/types';
import { wallCloud } from '../src/config/cloud';
import { hodographs, startDay } from '../src/config/day';
import { mesocyclone, phaseMinutes, tornadoLife, tornadoStrength, weakStage, wideTornado } from '../src/config/storm';
import { createPhases, ropeSpeeds, tornadoProbability } from '../src/storm/phases';
import type { Phase, StormState, TornadoState } from '../src/storm/types';
import { expectShare } from './helpers/soundings';

const days = Object.entries(hodographs).map(([name, hodograph]) => (
  { name, indices: dayIndices(generateSounding({ qv0: 0.014, hodograph })) }));
const startIndices = dayIndices(generateSounding(startDay));
const noLfc = dayIndices(generateSounding({ qv0: 0.007, hodograph: hodographs.extreme }));
const seeds = Array.from({ length: 12 }, (_, i) => i);

/** The start day with another STP. Nothing else in the indices decides about the tornado. */
function withStp(stp: number): DayIndices {
  return { ...startIndices, stp };
}

/** The state after every step, from the start to the end of the last phase. */
function* play(indices: DayIndices, seed: number): Generator<StormState, void> {
  const storm = createPhases(indices, seed);
  let state = storm.state();
  yield state;
  while (state.phaseProgress < 1) {
    storm.step(0.1);
    state = storm.state();
    yield state;
  }
}

/** Every phase of a run with the times of its first state and of the first state after it, s. */
function phasesOf(indices: DayIndices, seed: number): { phase: Phase; start: number; end: number }[] {
  const phases: { phase: Phase; start: number; end: number }[] = [];
  for (const { phase, time } of play(indices, seed)) {
    let last = phases.at(-1);
    if (last?.phase !== phase) {
      last = { phase, start: time, end: time };
      phases.push(last);
    }
    last.end = time;
  }
  return phases.map((phase, i) => ({ ...phase, end: phases[i + 1]?.start ?? phase.end }));
}

/** The phase that follows the first `rfd`. It looks every 60 s, and `rfd` and both phases that can follow take longer. */
function firstOutcome(indices: DayIndices, seed: number): Phase {
  const storm = createPhases(indices, seed);
  for (let before: Phase = 'tower'; ;) {
    for (let i = 0; i < 600; i++) storm.step(0.1);
    const { phase } = storm.state();
    if (before === 'rfd' && phase !== 'rfd') return phase;
    before = phase;
  }
}

/** The highest `vm` and `rm`, and `rm` at the time of the highest `vm`. */
type Peak = Pick<TornadoState, 'vm' | 'rm'> & { seed: number; rmThen: number };

/** The first tornado of each run that has one. */
function peaks(indices: DayIndices, runs: number): Peak[] {
  const found: Peak[] = [];
  for (let seed = 0; seed < runs; seed++) {
    const peak = { seed, vm: 0, rm: 0, rmThen: 0 };
    for (const { tornado } of play(indices, seed)) {
      if (tornado) {
        if (tornado.vm > peak.vm) [peak.vm, peak.rmThen] = [tornado.vm, tornado.rm];
        peak.rm = Math.max(peak.rm, tornado.rm);
      } else if (peak.vm > 0) {
        found.push(peak);
        break;
      }
    }
  }
  return found;
}

/** `mesoV` at the start of the second `rfd`, its highest value in that cycle. null if the run has only one cycle. */
function secondMesoV(indices: DayIndices, seed: number): number | null {
  let cycles = 0;
  let before: Phase = 'tower';
  for (const { phase, mesoV } of play(indices, seed)) {
    if (phase === 'rfd' && before !== phase && ++cycles === 2) return mesoV;
    before = phase;
  }
  return null;
}

/** Steps in the shortest possible phase of this kind. */
function shortest(phase: Phase): number {
  return phaseMinutes[phase][0] * 600;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Of the tornadoes that are wider than this between the strongest winds, m, when their wind is strongest. */
function share(group: Peak[], width: number): number {
  return group.filter(({ rmThen }) => 2 * rmThen > width).length / group.length;
}

function median(values: number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
}

describe('chance of a tornado', () => {
  it('follows the formula of docs/SPEC.md section 5', () => {
    expect(tornadoProbability(0, 20)).toBe(0.08);
    expect(tornadoProbability(1, 20)).toBeCloseTo(0.3, 12);
    expect(tornadoProbability(3.2, 20)).toBeCloseTo(0.784, 12);
    expect(tornadoProbability(3.3, 20)).toBe(0.8);
    expect(tornadoProbability(10, 15)).toBe(0.8);
    expect(tornadoProbability(10, 14.99)).toBe(0);
  });

  // The standard error of a share over 10,000 seeds is at most 0.5 percentage points.
  it.each([0, 0.72, 1.72, 2.35, 5])('is the share of tornadoes after the first rfd over 10,000 seeds with STP %s', (stp) => {
    const indices = withStp(stp);
    let tornadoes = 0;
    for (let seed = 0; seed < 10_000; seed++) if (firstOutcome(indices, seed) === 'tornado') tornadoes++;
    expect(Math.abs(tornadoes / 10_000 - Math.min(0.8, 0.08 + 0.22 * stp))).toBeLessThanOrEqual(0.02);
  }, 20_000);
});

describe('course of events', () => {
  it('is the same for the same seed, no matter how often the state is read', () => {
    for (const seed of [0, 1, 4294967295]) {
      const silent = createPhases(startIndices, seed);
      let steps = 0;
      for (const state of play(startIndices, seed)) {
        if (steps++ > 0) silent.step(0.1);
        if (steps % 5000 === 0) expect(silent.state()).toEqual(state);
      }
      expect(silent.state().phaseProgress).toBe(1);
    }
  });

  it('differs between seeds', () => {
    const lengths = seeds.map((seed) => phasesOf(startIndices, seed)[0]?.end);
    expect(new Set(lengths).size).toBe(seeds.length);
  });

  it('keeps later cycles when the outcome of the first one changes', () => {
    const changed = seeds.filter((seed) => firstOutcome(withStp(0), seed) !== firstOutcome(withStp(5), seed));
    const speeds = changed.map((seed) => secondMesoV(withStp(0), seed));
    expect(speeds.some((speed) => speed !== null)).toBe(true);
    expect(changed.map((seed) => secondMesoV(withStp(5), seed))).toEqual(speeds);
  });

  it('has the phases in order and within their durations', () => {
    const following: Record<Phase, Phase[]> = {
      tower: ['organizing'], organizing: ['rfd'], rfd: ['tornado', 'decay'], tornado: ['rope'], rope: ['decay'], decay: ['organizing'],
    };
    const seen = new Set<string>();
    for (const { indices } of days) {
      for (const seed of seeds) {
        const phases = phasesOf(indices, seed);
        expect(phases[0]?.phase).toBe('tower');
        expect(phases.at(-1)?.phase).toBe('decay');
        for (const [i, { phase, start, end }] of phases.entries()) {
          const next = phases[i + 1]?.phase;
          if (next) expect(following[phase]).toContain(next);
          seen.add(`${phase} ${next ?? 'end'}`);
          expect(end - start).toBeGreaterThanOrEqual(phaseMinutes[phase][0] * 60 - 0.05);
          const weak = phase === 'tornado' ? weakStage.minutes[1] : 0; // the weak stage at the beginning comes on top
          expect(end - start).toBeLessThanOrEqual((phaseMinutes[phase][1] + weak) * 60 + 0.05);
        }
      }
    }
    // Every way from one phase to another has been taken, including both ends of `rfd` and `decay`.
    expect(seen.size).toBe(8);
  });

  it('has the rotation and the downdraft of docs/SPEC.md section 5 at the start of each phase, in every cycle', () => {
    let laterCycles = 0;
    for (const { indices } of days) {
      for (const seed of seeds) {
        let before: Phase = 'tower';
        let highest = NaN;
        let cycles = 0;
        for (const { phase, cycle, mesoV, rfd } of play(indices, seed)) {
          if (phase !== before) {
            if (phase === 'organizing') {
              expect([mesoV, rfd]).toEqual([10, 0]);
              if (before === 'decay') {
                laterCycles++;
                cycles++;
              }
            } else if (phase === 'rfd') {
              expect(mesoV).toBeGreaterThanOrEqual(20);
              expect(mesoV).toBeLessThanOrEqual(30);
              expect(rfd).toBe(0);
              highest = mesoV;
            } else {
              expect([mesoV, rfd]).toEqual([highest, 1]); // tornado, rope and decay
            }
            expect(cycle).toBe(cycles);
          }
          before = phase;
        }
      }
    }
    expect(laterCycles).toBeGreaterThan(20);
  });

  it('goes on after the end without a mesocyclone', () => {
    const storm = createPhases(startIndices, 1);
    while (storm.state().phaseProgress < 1) storm.step(0.1);
    const end = storm.state();
    for (let i = 0; i < 100_000; i++) storm.step(0.1);
    const later = storm.state();
    expect(later).toMatchObject({ phase: 'decay', phaseProgress: 1, motion: startIndices.motion, mesoV: 0, rfd: 0, tornado: null });
    expect(later.time - end.time).toBeCloseTo(10_000, 6);
    expect(later.pos[0] - end.pos[0]).toBeCloseTo(startIndices.motion[0] * 10_000, 6);
    expect(later.pos[1] - end.pos[1]).toBeCloseTo(startIndices.motion[1] * 10_000, 6);
  });

  it('ends after the tower on a day without a level of free convection', () => {
    expect(noLfc.lfc).toBeNull();
    for (const seed of seeds) {
      expect(phasesOf(noLfc, seed).map(({ phase }) => phase)).toEqual(['tower', 'decay']);
      for (const { mesoV, rfd, tornado } of play(noLfc, seed)) {
        if (mesoV !== 0 || rfd !== 0 || tornado) expect.unreachable('The storm has developed.');
      }
    }
  });

  it('accepts only steps of 0.1 s', () => {
    expect(() => createPhases(startIndices, 1).step(0.2)).toThrow(RangeError);
  });
});

describe.each([...days, { name: 'no LFC', indices: noLfc }])('state on the day "$name"', ({ indices }) => {
  it('has only finite numbers within their limits', () => {
    for (const seed of seeds) {
      for (const { time, phase, phaseProgress, pos, motion, mesoV, mesoR, rfd, tornado } of play(indices, seed)) {
        const numbers = [time, phaseProgress, ...pos, ...motion, mesoV, mesoR, rfd];
        let valid = phaseProgress >= 0 && phaseProgress <= 1 && rfd >= 0 && rfd <= 1
          && mesoV >= 0 && mesoV <= mesocyclone.peakSpeed[1]
          && mesoR >= mesocyclone.radius[0] && mesoR <= mesocyclone.radius[1]
          && (tornado !== null) === (phase === 'tornado' || phase === 'rope');
        if (tornado) {
          numbers.push(...tornado.pos, ...tornado.topOffset, tornado.vm, tornado.rm, tornado.base);
          valid &&= tornado.vm >= 0 && tornado.vm <= 100 && tornado.rm > 5 && tornado.rm <= 750
            && tornado.base === 0.55 * indices.lcl;
        }
        if (!valid || !numbers.every(Number.isFinite)) expect.unreachable(`Wrong state at ${time} s with the seed ${seed}.`);
      }
    }
  });

  it('has no jumps, and every position moves with `motion`', () => {
    // An eased change is at most 1.5 times as fast as a steady one. The limits are for the shortest phases, per step of 0.1 s.
    const { startRadius, tilt, ropeTilt, ropeThin, ropeLean, ropeFall, ropeStartSpeed, ropeStartRadius, ropeWidest, peakTime: [earliest] } = tornadoLife;
    const [fastest, widest] = [tornadoStrength.speed[1], wideTornado.radius[1]];
    const limits = {
      mesoV: 1.5 * mesocyclone.peakSpeed[1] / shortest('decay'),
      rfd: 1.5 / shortest('rfd'),
      motion: 6 * mesocyclone.newCycleDistance[1] / (shortest('decay') * 0.1) ** 2 * 0.1, // the largest second derivative
      // A tornado grows in a part of the phase `tornado`, and gets thin and dies in a part of `rope`.
      vm: 1.5 * fastest * Math.max(1 / (earliest * shortest('tornado')), ropeStartSpeed / ((1 - ropeFall) * shortest('rope'))),
      rm: 1.5 * Math.max(widest * (1 - startRadius) / (earliest * shortest('tornado')), ropeWidest * ropeStartRadius / (ropeThin * shortest('rope'))),
      tilt: 1.5 * (ropeTilt - tilt) * tornadoStrength.baseShare * indices.lcl / (ropeLean * shortest('rope')),
      pos: 1e-4, // m, from the position that the mean of the two motions gives
    };
    const largest = { mesoV: 0, rfd: 0, motion: 0, vm: 0, rm: 0, tilt: 0, pos: 0 };
    const note = (name: keyof typeof largest, change: number) => {
      largest[name] = Math.max(largest[name], Math.abs(change));
    };
    for (const seed of seeds) {
      let before: StormState | null = null;
      for (const state of play(indices, seed)) {
        if (before) {
          for (const i of [0, 1] as const) {
            note('motion', state.motion[i] - before.motion[i]);
            note('pos', state.pos[i] - before.pos[i] - 0.05 * (state.motion[i] + before.motion[i]));
            if (state.tornado) note('pos', state.tornado.pos[i] - state.pos[i]);
          }
          note('mesoV', state.mesoV - before.mesoV);
          note('rfd', state.rfd - before.rfd);
          note('vm', (state.tornado?.vm ?? 0) - (before.tornado?.vm ?? 0));
          if (state.tornado && before.tornado) {
            const [[east, north], [eastBefore, northBefore]] = [state.tornado.topOffset, before.tornado.topOffset];
            note('rm', state.tornado.rm - before.tornado.rm);
            note('tilt', Math.hypot(east - eastBefore, north - northBefore));
          }
        }
        before = state;
      }
    }
    for (const name of Object.keys(limits) as (keyof typeof limits)[]) {
      expect(largest[name], name).toBeLessThanOrEqual(limits[name] * (1 + 1e-6));
    }
  });
});

describe('tornado', () => {
  it('reaches a speed with the median 35 + 12 STP and a weakly related radius, if it is not a wide one', () => {
    // About 1300 tornadoes: the standard error of the median is 1.25 * 0.25 / sqrt(1300) = 0.9%.
    const found = peaks(withStp(2.35), 2600).filter(({ rm }) => rm < wideTornado.radius[0] * (1 - 1e-4));
    expect(found.length).toBeGreaterThan(1200);
    expectShare(median(found.map(({ vm }) => vm)), 35 + 12 * 2.35, 0.025);
    expectShare(median(found.map(({ rm }) => rm)), tornadoStrength.medianRadius, 0.06);

    const logs = found.map(({ vm, rm }) => [Math.log(vm), Math.log(rm)] as const);
    const [meanV, meanR] = [mean(logs.map(([v]) => v)), mean(logs.map(([, r]) => r))];
    const covariance = mean(logs.map(([v, r]) => (v - meanV) * (r - meanR)));
    const variances = mean(logs.map(([v]) => (v - meanV) ** 2)) * mean(logs.map(([, r]) => (r - meanR) ** 2));
    expect(Math.abs(covariance / Math.sqrt(variances) - tornadoStrength.correlation)).toBeLessThan(0.1);
  });

  it('is never weaker than 30 m/s, stronger than 100 m/s, narrower than 30 m or wider than 750 m at its peak', () => {
    const found = [...peaks(withStp(0), 1500), ...peaks(withStp(6), 500)];
    const [vm, rm] = [found.map((peak) => peak.vm), found.map((peak) => peak.rm)];
    // The highest value falls between two steps, so the largest one that is seen can be a little lower.
    expectShare(Math.min(...vm), 30, 1e-4);
    expectShare(Math.max(...vm), 100, 1e-4);
    expect(Math.min(...rm)).toBeGreaterThanOrEqual(30 * (1 - 1e-4));
    expect(Math.max(...rm)).toBeLessThanOrEqual(750);
  });

  // J. Wurman et al. (2021), https://doi.org/10.1073/pnas.2021535118: 10 to 15% of 120 tornadoes had more than 1 km between the strongest winds on both
  // sides, 2 `rm`, when their wind was strongest, and 95% less than 1268 m. R² between this and the speed was 0.016. The limits were set before the first run.
  it('is wider than 1 km in 10 to 15% of all cases when its wind is strongest, up to 1.5 km, whatever its speed', () => {
    const found = peaks(withStp(2.35), 6000); // the standard error of the share is 0.6 percentage points
    expect(found.length).toBeGreaterThan(3000);
    expect(share(found, 1000)).toBeGreaterThan(0.1);
    expect(share(found, 1000)).toBeLessThan(0.15);
    expect(share(found, 1268)).toBeGreaterThan(0.02);
    expect(share(found, 1268)).toBeLessThan(0.08);
    expect(Math.max(...found.map(({ rm }) => 2 * rm))).toBeGreaterThan(1490);

    const [meanV, meanR] = [mean(found.map(({ vm }) => vm)), mean(found.map(({ rmThen }) => rmThen))];
    const covariance = mean(found.map(({ vm, rmThen }) => (vm - meanV) * (rmThen - meanR)));
    const variances = mean(found.map(({ vm }) => (vm - meanV) ** 2)) * mean(found.map(({ rmThen }) => (rmThen - meanR) ** 2));
    expect(covariance ** 2 / variances).toBeLessThan(0.016);
    const middle = median(found.map(({ vm }) => vm));
    const [slow, fast] = [found.filter(({ vm }) => vm < middle), found.filter(({ vm }) => vm >= middle)];
    expect(Math.abs(share(slow, 1000) - share(fast, 1000))).toBeLessThan(0.04);
  }, 30_000);

  it('has the width that it had before there were wide ones, if it is not one', () => {
    // Highest `rm`, m, of the first tornado of the seeds 1 to 12, computed with the version before. Those of the seeds 4 and 11 are wide now.
    const before = [206.61771, 163.20613, 55.77851, null, 104.92189, 324.5377, 110.27767, 89.47638, 398.00415, 124.93278, null, 71.94284];
    const now = peaks(withStp(5), 13).filter(({ seed }) => seed > 0);
    expect(now.map(({ seed }) => seed)).toEqual(before.map((_, i) => i + 1));
    for (const [i, { rm }] of now.entries()) {
      const old = before[i] ?? null;
      if (old === null) expect(rm).toBeGreaterThan(500);
      else expect(rm).toBeCloseTo(old, 4);
    }
  });

  it('shrinks before the rope phase if it is wide, so that its rope is no thicker and not made faster than that of others', () => {
    let wide = 0;
    for (const { seed, rm } of peaks(withStp(5), 80)) {
      if (rm < 501) continue;
      wide++;
      for (const { phase, tornado } of play(withStp(5), seed)) {
        if (phase !== 'rope' || !tornado) continue;
        expect(tornado.rm).toBeCloseTo(350, 0);
        break;
      }
    }
    expect(wide).toBeGreaterThan(4);
  });

  it('tilts more and more in the rope phase, with the top over a point ahead of the bottom', () => {
    const [u, v] = startIndices.motion;
    let ropes = 0;
    for (const seed of seeds) {
      let before = 0;
      for (const { phase, tornado } of play(withStp(5), seed)) {
        if (phase !== 'rope' || !tornado) {
          before = 0;
          continue;
        }
        if (before === 0) ropes++;
        const [east, north] = tornado.topOffset;
        const tilt = Math.hypot(east, north);
        if (tilt < before || east * u + north * v <= 0) expect.unreachable(`The tilt goes from ${before} to ${tilt} m.`);
        before = tilt;
      }
    }
    expect(ropes).toBeGreaterThan(5);
  });

  // The rule for the wind is the decision of the author of 2026-12-25 after the research, in place of a rope as strong as before.
  it('gets thin and weaker in the rope phase, keeps the wind of a thin rope, and only then dies', () => {
    const { speed, of } = tornadoLife.ropeSpeed;
    let ropes = 0;
    for (let seed = 0; seed < 40; seed++) {
      let highest = 0;
      let before: TornadoState | null = null;
      for (const { phase, phaseProgress, mesoR, tornado } of play(withStp(5), seed)) {
        if (!tornado) {
          [highest, before] = [0, null];
          continue;
        }
        highest = Math.max(highest, tornado.vm);
        if (phase !== 'rope') continue;
        if (before) {
          if (tornado.vm > before.vm || tornado.rm > before.rm) expect.unreachable(`The rope of the seed ${seed} grows.`);
        } else ropes++;
        const thin = speed * Math.sqrt(highest / of);
        if (phaseProgress < 0.7) expect(tornado.vm).toBeGreaterThan(thin * (1 - 1e-4));
        if (phaseProgress > 0.5) expect(tornado.vm).toBeLessThan(thin * (1 + 1e-4));
        if (phaseProgress > 0.5) expect(tornado.rm).toBeLessThan(35);
        if (phaseProgress > 0.99) expect(tornado.vm).toBeLessThan(0.02 * highest);
        // The top stays under the wall cloud.
        expect(Math.hypot(...tornado.topOffset)).toBeLessThan(0.8 * wallCloud.radius * mesoR);
        before = tornado;
      }
    }
    expect(ropes).toBeGreaterThan(20);
  });

  it('gives the drawing of a rope its speed without the death, and the one with which it began', () => {
    for (const seed of seeds) {
      let first = 0;
      for (const { phase, phaseProgress, tornado } of play(withStp(5), seed)) {
        if (phase !== 'rope' || !tornado) {
          first = 0;
          continue;
        }
        first ||= tornado.vm;
        if (phaseProgress > 0.99) continue;
        const { held, before } = ropeSpeeds(tornado.vm, phaseProgress);
        if (Math.abs(before / first - 1) > 1e-6 || held < tornado.vm) expect.unreachable(`${before} m/s in place of ${first} at ${phaseProgress}`);
      }
    }
  });
});

/** `vm` in every step of the first phase `tornado` of a run, and its highest value. */
const firstTornado = (seed: number) => {
  const speeds: number[] = [];
  for (const { phase, tornado } of play(withStp(5), seed)) {
    if (phase === 'tornado' && tornado) speeds.push(tornado.vm);
    else if (speeds.length > 0) break;
  }
  return { speeds, highest: Math.max(...speeds) };
};

/** Steps with the turning points of `vm` until the first value over that of the weak stage. */
const turns = (speeds: number[]) => {
  const found: { step: number; vm: number }[] = [];
  for (let i = 1; i < speeds.length - 1 && (speeds[i] ?? 0) <= weakStage.high[1]; i++) {
    const [before = 0, now = 0, after = 0] = speeds.slice(i - 1, i + 2);
    if ((now - before) * (after - now) < 0) found.push({ step: i, vm: now });
  }
  return found;
};

describe('weak stage', () => {
  const tornadoes = Array.from({ length: 150 }, (_, seed) => firstTornado(seed)).filter(({ speeds }) => speeds.length > 0);
  const weak = tornadoes.filter(({ speeds }) => turns(speeds).length > 0);

  it('comes before about 40% of the tornadoes', () => {
    // The standard error over more than 100 tornadoes is less than 5 percentage points.
    expect(tornadoes.length).toBeGreaterThan(100);
    expect(Math.abs(weak.length / tornadoes.length - 0.4)).toBeLessThan(0.15);
  });

  it('lets the wind rise and fall several times between two weak speeds before the tornado grows', () => {
    for (const { speeds, highest } of weak) {
      expect(highest).toBeGreaterThan(weakStage.high[1]);
      const found = turns(speeds);
      expect(found.length).toBeGreaterThanOrEqual(3);
      for (const [i, { vm }] of found.entries()) {
        const scale = Math.min(weakStage.mostOfPeak * highest / weakStage.high[1], 1);
        const [least, most] = i % 2 ? weakStage.low : weakStage.high;
        expect(vm).toBeGreaterThan(scale * least * (1 - 1e-3));
        expect(vm).toBeLessThan(most * (1 + 1e-3));
      }
      const seconds = (found.at(-1)?.step ?? 0) / 10;
      expect(seconds).toBeGreaterThanOrEqual(weakStage.minutes[0] * 60 - 1);
      expect(seconds).toBeLessThanOrEqual(weakStage.minutes[1] * 60 + 1);
    }
  });
});
